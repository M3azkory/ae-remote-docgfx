/**
 * AE Remote — Google Drive relay  (v1.0)
 * -------------------------------------------------------------
 * A private web app in YOUR Google account. It keeps an "AE Remote" folder in your Drive:
 *   AE Remote/Inbox   ← drop script PDFs here (from the phone app, the Drive app, or a producer)
 *   AE Remote/Jobs    ← one folder per script: the PDF, status.json and thumbnails
 * The AE Remote panel on the Mac and the phone app both talk to this web app over HTTPS.
 *
 * SETUP: see SETUP.md (run setup() once, then Deploy → Web app → Execute as Me, access Anyone).
 */

var VERSION = "1.0";

// ---------------------------------------------------------------- storage helpers
function P() { return PropertiesService.getScriptProperties(); }
function getJ(key, dflt) { var v = P().getProperty(key); if (!v) return dflt; try { return JSON.parse(v); } catch (e) { return dflt; } }
function setJ(key, val) { P().setProperty(key, JSON.stringify(val)); }

function rootFolder() {
  var id = P().getProperty("ROOT_ID");
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  var root = DriveApp.createFolder("AE Remote");
  P().setProperty("ROOT_ID", root.getId());
  return root;
}
function subFolder(name) {
  var key = "SUB_" + name, id = P().getProperty(key);
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  var root = rootFolder(), it = root.getFoldersByName(name);
  var folder = it.hasNext() ? it.next() : root.createFolder(name);
  P().setProperty(key, folder.getId());
  return folder;
}
function writeFile(folder, name, content, mime) {
  var it = folder.getFilesByName(name);
  if (it.hasNext()) { it.next().setContent(content); return; }
  folder.createFile(name, content, mime || "text/plain");
}
function readFile(folder, name) {
  var it = folder.getFilesByName(name);
  return it.hasNext() ? it.next().getBlob().getDataAsString("UTF-8") : null;
}
function jobFolder(id) {
  var fid = P().getProperty("JOBDIR_" + id);
  return fid ? DriveApp.getFolderById(fid) : null;
}
function withLock(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}
function stamp() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyyMMdd-HHmmss"); }

// Short job summaries are kept in script properties so the list loads fast.
function saveSummary(id, s) {
  withLock(function () {
    setJ("SUM_" + id, s);
    var list = getJ("JOBLIST", []);
    if (list.indexOf(id) < 0) { list.unshift(id); }
    while (list.length > 40) { var old = list.pop(); P().deleteProperty("SUM_" + old); }
    setJ("JOBLIST", list);
  });
}
function summaryOf(job) {
  return { id: job.id, name: job.name, status: job.status, message: String(job.message || "").slice(0, 300),
    createdAt: job.createdAt || 0, sectionCount: job.sectionCount || 0, readyCount: job.readyCount || 0 };
}

// ---------------------------------------------------------------- setup (run once from the editor)
function setup() {
  var key = P().getProperty("KEY");
  if (!key) { key = Utilities.getUuid().replace(/-/g, "").slice(0, 20); P().setProperty("KEY", key); }
  subFolder("Inbox"); subFolder("Jobs");
  Logger.log("AE Remote folder: " + rootFolder().getUrl());
  Logger.log("YOUR KEY (paste it in the Mac panel and the phone app):  " + key);
  return key;
}

// ---------------------------------------------------------------- web app
function doGet(e) { return handle(e, e && e.parameter ? e.parameter : {}); }
function doPost(e) {
  var body = {};
  try { body = JSON.parse(e.postData.contents || "{}"); } catch (err) { return out({ ok: false, error: "Bad JSON" }); }
  for (var k in (e.parameter || {})) if (!(k in body)) body[k] = e.parameter[k];
  return handle(e, body);
}
function out(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }

function handle(e, q) {
  try {
    var key = P().getProperty("KEY");
    if (!key) return out({ ok: false, error: "Run setup() once in the Apps Script editor first." });
    if (String(q.key || "") !== key) return out({ ok: false, error: "Wrong key" });
    var fn = ACTIONS[q.action];
    if (!fn) return out({ ok: false, error: "Unknown action: " + q.action });
    var r = fn(q) || {};
    if (r.ok === undefined) r.ok = true;
    return out(r);
  } catch (err) {
    return out({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

var ACTIONS = {
  ping: function () { return { app: "AE Remote Drive relay", version: VERSION, folder: rootFolder().getUrl() }; },

  // ---- phone ----
  // Upload a script PDF (base64). Its Drive file id becomes the job id.
  upload: function (q) {
    if (!q.data) throw new Error("No file data");
    var name = String(q.name || "script.pdf").replace(/[\/\\]/g, "_");
    if (!/\.pdf$/i.test(name)) name += ".pdf";
    var bytes = Utilities.base64Decode(q.data);
    var file = subFolder("Inbox").createFile(Utilities.newBlob(bytes, "application/pdf", name));
    return { job: { id: file.getId(), name: name.replace(/\.pdf$/i, ""), status: "waiting", message: "Waiting for the Mac to pick it up…", createdAt: Date.now() } };
  },

  // Mac heartbeat + what it last said about After Effects.
  macstatus: function () {
    var mac = getJ("MAC", null);
    if (!mac) return { mac: null, lastSeenSec: -1 };
    return { mac: mac.info, lastSeenSec: Math.round((Date.now() - mac.at) / 1000) };
  },

  jobs: function () {
    var list = getJ("JOBLIST", []), jobs = [];
    // PDFs still sitting in the Inbox (not picked up by the Mac yet)
    var files = subFolder("Inbox").getFiles();
    while (files.hasNext()) {
      var f = files.next();
      if (f.getMimeType() !== "application/pdf") continue;
      jobs.push({ id: f.getId(), name: f.getName().replace(/\.pdf$/i, ""), status: "waiting", message: "Waiting for the Mac to pick it up…", createdAt: f.getDateCreated().getTime() });
    }
    for (var i = 0; i < list.length; i++) { var s = getJ("SUM_" + list[i], null); if (s) jobs.push(s); }
    jobs.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    return { jobs: jobs.slice(0, 40) };
  },

  job: function (q) {
    var folder = jobFolder(q.id);
    if (!folder) {
      try {   // still in the Inbox?
        var f = DriveApp.getFileById(q.id);
        return { job: { id: q.id, name: f.getName().replace(/\.pdf$/i, ""), status: "waiting", message: "Waiting for the Mac to pick it up…", sections: [] } };
      } catch (e) { throw new Error("Job not found"); }
    }
    var txt = readFile(folder, "status.json");
    var job = txt ? JSON.parse(txt) : { id: q.id, status: "new", message: "Picked up by the Mac", sections: [] };
    var pending = getJ("CMDS", []).some(function (c) { return c.id === q.id; });
    if (pending) { job.status = "queued"; job.message = "Waiting for the Mac to start building…"; }
    return { job: job };
  },

  thumb: function (q) {
    var folder = jobFolder(q.id);
    if (!folder) throw new Error("Job not found");
    var it = folder.getFilesByName("thumb_" + q.sec + ".jpg");
    if (!it.hasNext()) throw new Error("No thumbnail yet");
    return { data: Utilities.base64Encode(it.next().getBlob().getBytes()) };
  },

  build: function (q) {
    if (!jobFolder(q.id)) throw new Error("Job not found");
    var cmd = { id: q.id, ids: q.ids || null, template: q.template || "", render: q.render !== false, at: Date.now() };
    withLock(function () {
      var cmds = getJ("CMDS", []).filter(function (c) { return c.id !== q.id; });
      cmds.push(cmd); setJ("CMDS", cmds);
    });
    var s = getJ("SUM_" + q.id, null);
    if (s) { s.status = "queued"; s.message = "Waiting for the Mac to start building…"; saveSummary(q.id, s); }
    return { job: s || { id: q.id, status: "queued" } };
  },

  // ---- Mac ----
  // Heartbeat. Returns new PDFs from the Inbox (moved into their own job folders) and pending build commands.
  sync: function (q) {
    setJ("MAC", { at: Date.now(), info: q.mac || {} });
    var inbox = subFolder("Inbox"), jobsDir = subFolder("Jobs"), newJobs = [];
    var files = inbox.getFiles();
    while (files.hasNext() && newJobs.length < 5) {
      var f = files.next();
      if (f.getMimeType() !== "application/pdf") continue;
      var id = f.getId(), name = f.getName().replace(/\.pdf$/i, "");
      var folder = jobsDir.createFolder(stamp() + "_" + name);
      f.moveTo(folder);
      P().setProperty("JOBDIR_" + id, folder.getId());
      var job = { id: id, name: folder.getName(), status: "new", message: "Picked up by the Mac", createdAt: Date.now(), sections: [] };
      writeFile(folder, "status.json", JSON.stringify(job), "application/json");
      saveSummary(id, summaryOf(job));
      newJobs.push({ id: id, name: name, folder: folder.getName() });
    }
    var cmds = withLock(function () { var c = getJ("CMDS", []); setJ("CMDS", []); return c; });
    return { newJobs: newJobs, commands: cmds };
  },

  download: function (q) {
    var f = DriveApp.getFileById(q.id);
    return { name: f.getName(), data: Utilities.base64Encode(f.getBlob().getBytes()) };
  },

  status: function (q) {
    var folder = jobFolder(q.id);
    if (!folder || !q.job) throw new Error("Job not found");
    var job = q.job; job.id = q.id;
    writeFile(folder, "status.json", JSON.stringify(job), "application/json");
    saveSummary(q.id, summaryOf(job));
    return {};
  },

  thumbput: function (q) {
    var folder = jobFolder(q.id);
    if (!folder) throw new Error("Job not found");
    var name = "thumb_" + q.sec + ".jpg", it = folder.getFilesByName(name);
    while (it.hasNext()) it.next().setTrashed(true);
    folder.createFile(Utilities.newBlob(Utilities.base64Decode(q.data), "image/jpeg", name));
    return {};
  }
};
