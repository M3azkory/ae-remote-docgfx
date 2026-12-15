/* AE Remote — panel UI glue */
(function () {
  "use strict";
  var nodeRequire = (typeof require !== "undefined") ? require : (window.cep_node && window.cep_node.require);
  var $ = function (id) { return document.getElementById(id); };

  function log(msg) {
    var d = new Date(), p = function (n) { return ("0" + n).slice(-2); };
    $("log").textContent = p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds()) + "  " + msg + "\n" + $("log").textContent.slice(0, 8000);
  }
  function setState(text, cls) { $("state").textContent = text; $("dot").className = "dot " + (cls || ""); }

  if (!nodeRequire || !window.__adobe_cep__) { setState("Node.js isn't available in this panel", "err"); return; }

  function extensionDir() { return decodeURI(window.__adobe_cep__.getSystemPath("extension")).replace(/^file:\/\//, ""); }
  function evalScript(code) {
    return new Promise(function (resolve) { window.__adobe_cep__.evalScript(code, function (r) { resolve(r); }); });
  }

  var path = nodeRequire("path");
  var serverMod = nodeRequire(path.join(extensionDir(), "js", "server.js"));
  var bridge = null;

  function render() {
    var c = bridge.config, addrs = bridge.addresses();
    $("addr").textContent = addrs.length ? addrs.join("\n") : "No network";
    $("port").textContent = c.port;
    $("token").textContent = c.token;
    $("tpl").value = c.template;
    $("exp").value = c.exportDir;
    $("om").value = c.omTemplate;
    $("portIn").value = c.port;
    $("driveUrl").value = c.driveUrl || "";
    $("driveKey").value = c.driveKey || "";
    var tool = bridge.captureTool();
    $("tool").innerHTML = tool ? '<span class="ok">✓ Found</span>' : '<span class="bad">Not installed — run Install.command in your DocGFX_WebScroll folder</span>';
  }

  function start() {
    bridge = serverMod.createBridge({ evalScript: evalScript, log: log, config: serverMod.loadConfig() });
    render();
    bridge.start().then(function () { setState("Running — phone can connect", "on"); })
      .catch(function (e) {
        setState("Server error: " + e.message, "err");
        log("Could not start: " + e.message + (e.code === "EADDRINUSE" ? " (port busy — change the port below)" : ""));
      });
  }
  function restart() { setState("Restarting…"); (bridge ? bridge.stop() : Promise.resolve()).then(start); }

  $("regen").onclick = function () { bridge.regenerateToken(); render(); log("New token — update it in the phone app"); };
  $("restart").onclick = restart;
  $("pick").onclick = function () {
    try {
      var r = window.cep.fs.showOpenDialog(false, true, "Choose the export folder", $("exp").value);
      if (r && r.data && r.data.length) $("exp").value = r.data[0];
    } catch (e) { log("Folder picker not available — type the path"); }
  };
  $("saveCfg").onclick = function () {
    var c = bridge.config;
    c.template = $("tpl").value.trim() || c.template;
    c.exportDir = $("exp").value.trim() || c.exportDir;
    c.omTemplate = $("om").value.trim();
    var np = parseInt($("portIn").value, 10), portChanged = np && np !== c.port;
    if (portChanged) c.port = np;
    bridge.save(); log("Settings saved");
    if (portChanged) restart(); else render();
  };

  $("saveDrive").onclick = function () {
    var c = bridge.config;
    c.driveUrl = $("driveUrl").value.trim();
    c.driveKey = $("driveKey").value.trim();
    bridge.save();
    if (!c.driveUrl) { log("Google Drive turned off"); return; }
    $("driveState").textContent = "Testing…";
    bridge.driveTest().then(function (r) { log("Google Drive connected ✓ (relay v" + r.version + ")"); })
      .catch(function (e) { log("Google Drive: " + e.message); $("driveState").innerHTML = '<span class="bad">' + e.message + "</span>"; });
  };
  function showDrive() {
    if (!bridge) return;
    var d = bridge.driveState(), el = $("driveState");
    if (!d.on) { el.textContent = "Off — paste the web app URL and key"; return; }
    if (d.lastError) el.innerHTML = '<span class="bad">⚠ ' + d.lastError + "</span>";
    else if (d.lastOk) el.innerHTML = '<span class="ok">✓ Connected</span> · last check ' + new Date(d.lastOk).toLocaleTimeString();
    else el.textContent = "Connecting…";
  }
  setInterval(showDrive, 3000);

  setInterval(function () { if (bridge) $("addr").textContent = bridge.addresses().join("\n") || "No network"; }, 15000);
  start();
})();
