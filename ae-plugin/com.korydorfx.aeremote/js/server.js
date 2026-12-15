// AE Remote — Doc GFX bridge server (Node.js inside the CEP panel). No npm packages.
// Flow: phone uploads script PDF → capture tool (your Doc GFX v1.7 capture.mjs) runs in the
// background → phone reviews the sections → AE builds the comps → AE renders them to the export folder.
"use strict";

const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { spawn, execFile } = require("child_process");

const HOME = os.homedir();
const CONFIG_DIR = path.join(HOME, "Library", "Application Support", "AERemoteBridge");
const CONFIG_FILE = path.join(CONFIG_DIR, "config.json");
const DOCGFX_CFG = path.join(HOME, ".docgfx_webscroll.json");

const DEFAULTS = {
  port: 7777,
  token: "",
  template: "Doc GFX",
  omTemplate: "H.264 - Match Render Settings - 15 Mbps",
  jobsDir: path.join(HOME, "Documents", "AE Remote", "Jobs"),
  exportDir: path.join(HOME, "Documents", "AE Remote", "Exports"),
  driveUrl: "",   // Google Drive relay (Apps Script web app URL)
  driveKey: ""
};

function loadConfig(file = CONFIG_FILE) {
  let cfg = Object.assign({}, DEFAULTS);
  try { cfg = Object.assign(cfg, JSON.parse(fs.readFileSync(file, "utf8"))); } catch (e) { /* first run */ }
  if (!cfg.token) { cfg.token = crypto.randomBytes(6).toString("hex"); saveConfig(cfg, file); }
  return cfg;
}
function saveConfig(cfg, file = CONFIG_FILE) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
}

function captureTool() {
  try {
    const c = JSON.parse(fs.readFileSync(DOCGFX_CFG, "utf8"));
    if (c.node && c.capture && fs.existsSync(c.capture)) return c;
  } catch (e) { /* not installed */ }
  return null;
}

function addresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if ((a.family === "IPv4" || a.family === 4) && !a.internal) out.push(a.address + (a.address.startsWith("100.") ? "  (Tailscale)" : ""));
    }
  }
  return out;
}

const enc = (s) => encodeURIComponent(String(s == null ? "" : s));
const domainOf = (u) => { const m = String(u || "").match(/^https?:\/\/(?:www\.)?([^\/?#]+)/i); return m ? m[1] : ""; };
function stamp() {
  const d = new Date(), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(body), "Cache-Control": "no-store" });
  res.end(body);
}
function readJsonBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on("data", (c) => { size += c.length; if (size > limit) { reject(new Error("Body too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { const t = Buffer.concat(chunks).toString("utf8"); if (!t) return resolve({}); try { resolve(JSON.parse(t)); } catch (e) { reject(new Error("Invalid JSON")); } });
    req.on("error", reject);
  });
}

// POST/GET JSON to the Apps Script relay. Apps Script answers with a redirect; follow it with GET.
function relayCall(url, body, redirects = 5) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    const req = https.request(u, { method: data ? "POST" : "GET", timeout: 90000,
      headers: data ? { "Content-Type": "text/plain;charset=utf-8", "Content-Length": data.length } : {} }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(relayCall(new URL(res.headers.location, u).toString(), null, redirects - 1));
      }
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const t = Buffer.concat(chunks).toString("utf8");
        try { resolve(JSON.parse(t)); }
        catch (e) { reject(new Error(res.statusCode === 200 ? "Drive relay sent a non-JSON reply (check the web app URL and that it's deployed for 'Anyone')" : "Drive relay HTTP " + res.statusCode)); }
      });
    });
    req.on("timeout", () => req.destroy(new Error("Drive relay timed out")));
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

function saveUpload(req, file, limit = 100 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(file); let size = 0, failed = false;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit && !failed) { failed = true; out.destroy(); req.destroy(); reject(new Error("File too large (100 MB max)")); }
    });
    req.pipe(out);
    out.on("finish", () => { if (!failed) resolve(size); });
    out.on("error", reject);
    req.on("error", reject);
  });
}

function createBridge({ evalScript, log = () => {}, config }) {
  const cfg = config || loadConfig();
  const jobs = new Map();
  let busy = null; // id of the job AE is building/rendering

  async function ae(call) {
    const raw = await evalScript(call);
    try { return JSON.parse(raw); } catch (e) { return { ok: false, error: "After Effects returned: " + String(raw).slice(0, 300) }; }
  }

  // ---- job storage --------------------------------------------------------
  function saveJob(j) {
    const { proc, ...rest } = j;
    try { fs.writeFileSync(path.join(j.dir, "job.json"), JSON.stringify(rest, null, 2)); } catch (e) { /* ignore */ }
  }
  function loadJobs() {
    try {
      for (const d of fs.readdirSync(cfg.jobsDir)) {
        const f = path.join(cfg.jobsDir, d, "job.json");
        if (!fs.existsSync(f)) continue;
        const j = JSON.parse(fs.readFileSync(f, "utf8"));
        if (["capturing", "building", "rendering"].includes(j.status)) { j.status = "failed"; j.message = "Interrupted (After Effects or the panel was closed)"; }
        jobs.set(j.id, j);
      }
    } catch (e) { /* no jobs yet */ }
  }
  loadJobs();

  function readManifest(j) {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(j.captureDir, "manifest.json"), "utf8"));
      j.sections = (m.sections || []).map((s) => ({
        id: s.id, row: s.row || null, url: s.url || "", domain: domainOf(s.url), status: s.status, reason: s.reason || "",
        screenshot: s.screenshot || null, logo: s.logo || null,
        highlightFound: !!(s.highlight && s.highlight.found), highlightLines: s.highlight && s.highlight.lines ? s.highlight.lines.length : 0,
        highlightText: String(s.highlightText || (s.highlight && s.highlight.text) || s.quote || "").slice(0, 300)
      }));
      return true;
    } catch (e) { return false; }
  }

  function publicJob(j, full = false) {
    const o = { id: j.id, name: j.name, status: j.status, message: j.message || "", createdAt: j.createdAt,
      sectionCount: (j.sections || []).length, readyCount: (j.sections || []).filter((s) => s.status === "ok").length,
      build: j.build || null, render: j.render || null, exportDir: j.exportDir || null };
    if (full) o.sections = (j.sections || []).map(({ screenshot, logo, ...s }) => Object.assign(s, { hasShot: !!screenshot, hasLogo: !!logo }));
    return o;
  }


  function newJob(id, title, source) {
    const jobName = `${stamp()}_${title}`;
    const dir = path.join(cfg.jobsDir, jobName);
    fs.mkdirSync(dir, { recursive: true });
    return { id, name: jobName, title, dir, pdfPath: path.join(dir, title + ".pdf"), captureDir: path.join(dir, title + "_WebScrolls"),
      createdAt: Date.now(), status: "new", sections: [], source };
  }
  function isPdf(file) {
    try { const b = Buffer.alloc(5), fd = fs.openSync(file, "r"); fs.readSync(fd, b, 0, 5, 0); fs.closeSync(fd); return b.toString() === "%PDF-"; }
    catch (e) { return false; }
  }

  // ---- capture ------------------------------------------------------------
  function startCapture(j) {
    const tool = captureTool();
    if (!tool) { j.status = "failed"; j.message = "Doc GFX capture tool not found. Run Install.command from the DocGFX_WebScroll folder."; saveJob(j); return; }
    fs.mkdirSync(j.captureDir, { recursive: true });
    j.status = "capturing"; j.message = "Reading the script…"; saveJob(j);
    log(`Job ${j.id}: capturing web scrolls`);
    const env = Object.assign({}, process.env, { PATH: path.dirname(tool.node) + ":/opt/homebrew/bin:/usr/local/bin:" + (process.env.PATH || "") });
    const proc = spawn(tool.node, [tool.capture, j.pdfPath, j.captureDir], { cwd: path.dirname(tool.capture), env });
    const logFile = fs.createWriteStream(path.join(j.dir, "capture-output.txt"));
    let tail = "";
    const onData = (b) => {
      logFile.write(b);
      tail = (tail + b.toString()).slice(-3000);
      const last = tail.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop();
      if (last) j.message = last.slice(0, 160);
    };
    proc.stdout.on("data", onData); proc.stderr.on("data", onData);
    proc.on("error", (e) => { j.status = "failed"; j.message = "Couldn't start the capture tool: " + e.message; saveJob(j); });
    proc.on("close", (code) => {
      logFile.end();
      if (j.status === "failed") return;
      if (readManifest(j)) {
        j.status = "review";
        const ready = j.sections.filter((s) => s.status === "ok").length;
        j.message = j.sections.length ? `${ready} of ${j.sections.length} web scrolls ready` : "No WEB SCROLL tags found in this script";
        log(`Job ${j.id}: ${j.message}`);
      } else {
        j.status = "failed";
        j.message = `Capture failed (code ${code}): ` + (tail.split(/\r?\n/).filter(Boolean).pop() || "no output");
      }
      saveJob(j);
    });
  }

  // ---- build + render -----------------------------------------------------
  async function buildAndRender(j, ids, template, render) {
    busy = j.id;
    try {
      j.status = "building"; j.message = "Building comps in After Effects…"; j.build = null; j.render = null; saveJob(j);
      log(`Job ${j.id}: building ${ids.length ? ids.length : "all"} section(s)`);
      const b = await ae(`DocGFX_remoteBuild("${enc(j.captureDir)}","${enc(template)}","${enc(ids.join(","))}")`);
      j.build = b;
      if (!b.ok || !b.made || !b.made.length) {
        j.status = "failed"; j.message = b.error || "Nothing was built"; saveJob(j); return;
      }
      if (!render) { j.status = "done"; j.message = `Built ${b.made.length} comp(s) — not rendered`; saveJob(j); return; }

      const outDir = path.join(cfg.exportDir, j.name);
      fs.mkdirSync(outDir, { recursive: true });
      j.exportDir = outDir;
      j.status = "rendering"; j.render = { total: b.made.length, done: 0, files: [] };
      j.message = `Rendering ${b.made.length} graphic(s)…`; saveJob(j);
      log(`Job ${j.id}: rendering to ${outDir}`);

      const before = new Set(fs.readdirSync(outDir));
      const watch = setInterval(() => {   // AE is busy while rendering, so count finished files instead
        try {
          const now = fs.readdirSync(outDir).filter((f) => !before.has(f) && !f.startsWith("."));
          j.render.done = Math.max(0, Math.min(j.render.total, now.length - 1));
          j.message = `Rendering ${Math.min(j.render.done + 1, j.render.total)} of ${j.render.total}…`;
        } catch (e) { /* ignore */ }
      }, 1500);
      const r = await ae(`DocGFX_remoteRender("${enc(b.made.map((m) => m.compId).join(","))}","${enc(outDir)}","${enc(cfg.omTemplate)}","")`);
      clearInterval(watch);
      j.render = { total: r.total || b.made.length, done: r.done || 0, files: (r.files || []).map((f) => path.basename(f)), failed: (r.failed || []).map((f) => path.basename(f)), notes: r.notes || [] };
      if (r.ok) { j.status = "done"; j.message = `Rendered ${r.done} of ${r.total} → ${outDir}`; }
      else { j.status = "failed"; j.message = r.error || "Render failed"; }
      log(`Job ${j.id}: ${j.message}`);
      saveJob(j);
    } catch (e) {
      j.status = "failed"; j.message = e.message; saveJob(j);
    } finally {
      busy = null;
    }
  }

  // ---- thumbnails (macOS sips) --------------------------------------------
  function thumb(j, sec, kind, width) {
    const src = path.join(j.captureDir, kind === "logo" ? sec.logo : sec.screenshot);
    const dir = path.join(j.captureDir, "_thumbs"); fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, `${sec.id}_${kind}_${width}.jpg`);
    if (fs.existsSync(out)) return Promise.resolve({ file: out, type: "image/jpeg" });
    return new Promise((resolve) => {
      execFile("/usr/bin/sips", ["--resampleWidth", String(width), "-s", "format", "jpeg", "-s", "formatOptions", "75", src, "--out", out],
        { timeout: 20000 }, (err) => resolve(err ? { file: src, type: "image/png" } : { file: out, type: "image/jpeg" }));
    });
  }

  // ---- HTTP ---------------------------------------------------------------
  async function handle(req, res) {
    const url = new URL(req.url, "http://x");
    const token = req.headers["x-token"] || url.searchParams.get("token");
    if (!token || token !== cfg.token) return sendJson(res, 401, { ok: false, error: "Wrong or missing token" });
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent); // e.g. ["jobs","<id>","build"]
    try {
      if (req.method === "GET" && url.pathname === "/ping") return sendJson(res, 200, { ok: true, app: "AE Remote Doc GFX", version: "1.0.0" });

      if (req.method === "GET" && url.pathname === "/status") {
        const s = await ae(`DocGFX_check("${enc(cfg.template)}")`);
        s.captureTool = !!captureTool(); s.busy = busy; s.template = cfg.template; s.exportDir = cfg.exportDir;
        return sendJson(res, 200, s);
      }

      if (parts[0] === "jobs" && parts.length === 1 && req.method === "GET") {
        const list = [...jobs.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 30).map((j) => publicJob(j));
        return sendJson(res, 200, { ok: true, jobs: list });
      }

      if (parts[0] === "jobs" && parts.length === 1 && req.method === "POST") {   // upload a script PDF (raw body)
        let name = decodeURIComponent(String(req.headers["x-filename"] || "script.pdf"));
        name = path.basename(name).replace(/\.pdf$/i, "").replace(/[\/\\:*?"<>|]+/g, "_").slice(0, 80) || "script";
        const id = stamp() + "-" + crypto.randomBytes(2).toString("hex");
        const j = newJob(id, name, "wifi");
        const size = await saveUpload(req, j.pdfPath);
        if (!isPdf(j.pdfPath)) return sendJson(res, 400, { ok: false, error: "That file isn't a PDF" });
        jobs.set(id, j);
        log(`Job ${id}: received ${name}.pdf (${Math.round(size / 1024)} KB)`);
        startCapture(j);
        return sendJson(res, 200, { ok: true, job: publicJob(j) });
      }

      if (parts[0] === "jobs" && parts[1]) {
        const j = jobs.get(parts[1]);
        if (!j) return sendJson(res, 404, { ok: false, error: "Job not found" });

        if (parts.length === 2 && req.method === "GET") return sendJson(res, 200, { ok: true, job: publicJob(j, true) });

        if (parts[2] === "build" && req.method === "POST") {
          if (busy) return sendJson(res, 409, { ok: false, error: "After Effects is busy with another job" });
          if (!["review", "done", "failed"].includes(j.status) || !(j.sections || []).length) return sendJson(res, 409, { ok: false, error: "This job isn't ready to build" });
          const b = await readJsonBody(req);
          const ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
          if (Array.isArray(b.ids) && !ids.length) return sendJson(res, 400, { ok: false, error: "Pick at least one web scroll" });
          const template = (b.template || cfg.template).trim();
          buildAndRender(j, ids, template, b.render !== false);
          return sendJson(res, 200, { ok: true, job: publicJob(j) });
        }

        if (parts[2] === "thumb" && parts[3] && req.method === "GET") {
          const sec = (j.sections || []).find((s) => s.id === parts[3]);
          const kind = url.searchParams.get("kind") === "logo" ? "logo" : "shot";
          if (!sec || !(kind === "logo" ? sec.logo : sec.screenshot)) return sendJson(res, 404, { ok: false, error: "No image" });
          const w = Math.max(120, Math.min(1170, parseInt(url.searchParams.get("w") || "480", 10) || 480));
          const t = await thumb(j, sec, kind, w);
          const data = fs.readFileSync(t.file);
          res.writeHead(200, { "Content-Type": t.type, "Content-Length": data.length, "Cache-Control": "max-age=3600" });
          return res.end(data);
        }
      }
      return sendJson(res, 404, { ok: false, error: `Unknown endpoint ${req.method} ${url.pathname}` });
    } catch (e) {
      log("Error: " + e.message);
      return sendJson(res, 500, { ok: false, error: e.message });
    }
  }


  // ---- Google Drive relay -------------------------------------------------
  const drive = { lastOk: 0, lastError: "", pushed: new Map(), thumbsDone: new Set(), queue: [], macInfo: {}, macInfoAt: 0, running: false };
  const driveOn = () => !!(cfg.driveUrl && cfg.driveKey);
  const rcall = (action, extra = {}) => relayCall(cfg.driveUrl, Object.assign({ key: cfg.driveKey, action }, extra)).then((r) => {
    if (!r.ok) throw new Error(r.error || "Drive relay error"); return r;
  });

  async function driveTick() {
    if (!driveOn() || drive.running) return;
    drive.running = true;
    try {
      if (!busy && Date.now() - drive.macInfoAt > 30000) {   // don't ask AE while it's rendering
        const s = await ae(`DocGFX_check("${enc(cfg.template)}")`);
        drive.macInfo = { project: s.project || "", templateFound: !!s.templateFound, template: cfg.template, captureTool: !!captureTool(), busy: !!busy };
        drive.macInfoAt = Date.now();
      }
      drive.macInfo.busy = !!busy;
      const r = await rcall("sync", { mac: drive.macInfo });
      drive.lastOk = Date.now(); drive.lastError = "";

      for (const nj of r.newJobs || []) {
        if (jobs.has(nj.id)) continue;
        const title = String(nj.name || "script").replace(/[\/\\:*?"<>|]+/g, "_").slice(0, 80) || "script";
        const j = newJob(nj.id, title, "drive");
        jobs.set(j.id, j);
        try {
          const d = await rcall("download", { id: nj.id });
          fs.writeFileSync(j.pdfPath, Buffer.from(d.data, "base64"));
          if (!isPdf(j.pdfPath)) throw new Error("That file isn't a PDF");
          log(`Drive job ${j.id}: ${title}.pdf`);
          startCapture(j);
        } catch (e) { j.status = "failed"; j.message = "Couldn't get the PDF from Drive: " + e.message; saveJob(j); }
      }
      for (const c of r.commands || []) drive.queue.push(c);

      if (!busy && drive.queue.length) {
        const c = drive.queue.shift(), j = jobs.get(c.id);
        if (j && j.sections && j.sections.length) {
          log(`Drive job ${j.id}: build requested from the phone`);
          buildAndRender(j, Array.isArray(c.ids) ? c.ids.map(String) : [], (c.template || cfg.template).trim(), c.render !== false);
        }
      }
      await drivePush();
    } catch (e) {
      drive.lastError = e.message;
    } finally {
      drive.running = false;
    }
  }

  // Send changed job statuses (and thumbnails once) to Drive.
  async function drivePush() {
    for (const j of jobs.values()) {
      if (j.source !== "drive") continue;
      const pj = publicJob(j, true), txt = JSON.stringify(pj);
      if (drive.pushed.get(j.id) !== txt) { await rcall("status", { id: j.id, job: pj }); drive.pushed.set(j.id, txt); }
      if (j.status === "review" && !drive.thumbsDone.has(j.id)) {
        for (const sec of j.sections || []) {
          if (sec.status !== "ok" || !sec.screenshot) continue;
          const t = await thumb(j, sec, "shot", 360);
          await rcall("thumbput", { id: j.id, sec: sec.id, data: fs.readFileSync(t.file).toString("base64") });
        }
        drive.thumbsDone.add(j.id);
      }
    }
  }

  let driveTimer = null;
  function startDrive() {
    if (driveTimer) clearInterval(driveTimer);
    driveTimer = setInterval(driveTick, 6000);
    driveTick();
  }

  let server = null;
  return {
    config: cfg,
    start() {
      return new Promise((resolve, reject) => {
        server = http.createServer((req, res) => { handle(req, res); });
        server.on("error", reject);
        server.listen(cfg.port, "0.0.0.0", () => { log(`Listening on port ${cfg.port}`); startDrive(); resolve(); });
      });
    },
    stop() { if (driveTimer) clearInterval(driveTimer); driveTimer = null; return new Promise((r) => (server ? server.close(() => r()) : r())); },
    driveState() { return { on: driveOn(), lastOk: drive.lastOk, lastError: drive.lastError }; },
    driveTest() { return rcall("ping"); },
    regenerateToken() { cfg.token = crypto.randomBytes(6).toString("hex"); saveConfig(cfg); return cfg.token; },
    save() { saveConfig(cfg); },
    captureTool,
    addresses
  };
}

module.exports = { createBridge, loadConfig, saveConfig, relayCall };
