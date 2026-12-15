package com.korydorfx.aeremote

import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

// ---------------------------------------------------------------- shared

@Composable
private fun Card(content: @Composable () -> Unit) {
    Surface(color = MaterialTheme.colorScheme.surfaceVariant, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { content() }
    }
}

@Composable
private fun Dot(color: Color) = Box(Modifier.size(9.dp).background(color, CircleShape))

private fun statusLabel(s: String) = when (s) {
    "new", "capturing" -> "Grabbing web scrolls"
    "review" -> "Ready to review"
    "building" -> "Building in AE"
    "rendering" -> "Rendering"
    "done" -> "Done"
    else -> "Problem"
}

private fun statusColor(s: String) = when (s) {
    "review" -> Accent
    "done" -> Ok
    "failed" -> Bad
    else -> Warn
}

private fun jobTitle(name: String) = name.substringAfter("_", name)

/** Polls while this screen is visible. */
@Composable
private fun Poll(key: Any, everyMs: Long, block: suspend () -> Unit) {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(key) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) { block(); delay(everyMs) }
        }
    }
}

// ---------------------------------------------------------------- HOME

@Composable
fun HomeScreen(api: Api, uploading: Boolean, onPick: () -> Unit, onOpen: (String) -> Unit) {
    var status by remember { mutableStateOf<JSONObject?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var jobs by remember { mutableStateOf(JSONArray()) }

    Poll(api, 3000) {
        try {
            status = api.get("/status"); error = null
            jobs = api.get("/jobs").getJSONArray("jobs")
        } catch (e: Exception) { error = e.message; status = null }
    }

    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Card {
                val st = status
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Dot(if (st != null) Ok else Bad)
                    Spacer(Modifier.width(10.dp))
                    Text(if (st != null) "Connected · " + st.optString("project") else "Not connected", fontWeight = FontWeight.SemiBold,
                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                if (st == null) Text(error ?: "Connecting…", fontSize = 13.sp, color = Color.Gray)
                else {
                    val tplOk = st.optBoolean("templateFound")
                    Text((if (tplOk) "✓ " else "⚠ ") + "Template comp \"" + st.optString("template") + "\"" + (if (tplOk) " found" else " not in the open project"),
                        fontSize = 13.sp, color = if (tplOk) Color.LightGray else Warn)
                    if (!st.optBoolean("captureTool")) Text("⚠ Doc GFX capture tool not installed on the Mac", fontSize = 13.sp, color = Warn)
                }
            }
        }
        item {
            Button(onClick = onPick, enabled = !uploading, modifier = Modifier.fillMaxWidth().height(60.dp), shape = RoundedCornerShape(14.dp)) {
                if (uploading) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp)
                else Text("Upload script PDF", fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
            }
            Text("Tip: in WhatsApp, Gmail or Files, tap Share on the PDF → AE Remote.", fontSize = 12.sp, color = Color.Gray,
                modifier = Modifier.padding(top = 6.dp, start = 4.dp))
        }
        if (jobs.length() > 0) item { Text("RECENT SCRIPTS", fontSize = 11.sp, color = Color.Gray, letterSpacing = 1.sp, modifier = Modifier.padding(top = 8.dp)) }
        items((0 until jobs.length()).map { jobs.getJSONObject(it) }, key = { it.optString("id") }) { j ->
            Surface(color = MaterialTheme.colorScheme.surfaceVariant, shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth().clickable { onOpen(j.optString("id")) }) {
                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(jobTitle(j.optString("name")), fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        val s = j.optString("status")
                        Dot(statusColor(s)); Spacer(Modifier.width(6.dp))
                        Text(statusLabel(s), fontSize = 12.sp, color = statusColor(s))
                        Spacer(Modifier.width(10.dp))
                        Text(j.optString("message"), fontSize = 12.sp, color = Color.Gray, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------- JOB

@Composable
fun JobScreen(api: Api, prefs: Prefs, jobId: String, notify: (String) -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var job by remember { mutableStateOf<JSONObject?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val selected = remember { mutableStateListOf<String>() }
    var initialised by remember { mutableStateOf(false) }
    var template by remember { mutableStateOf(prefs.template) }
    var starting by remember { mutableStateOf(false) }

    Poll(jobId, 2000) {
        try {
            val j = api.get("/jobs/$jobId").getJSONObject("job")
            job = j; error = null
            val secs = j.optJSONArray("sections") ?: JSONArray()
            if (!initialised && secs.length() > 0) {
                for (i in 0 until secs.length()) { val s = secs.getJSONObject(i); if (s.optString("status") == "ok") selected.add(s.optString("id")) }
                initialised = true
            }
        } catch (e: Exception) { error = e.message }
    }

    val j = job
    if (j == null) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            if (error != null) Text(error!!, color = Color.Gray, modifier = Modifier.padding(24.dp)) else CircularProgressIndicator()
        }
        return
    }
    val status = j.optString("status")
    val secs = j.optJSONArray("sections") ?: JSONArray()
    val sections = (0 until secs.length()).map { secs.getJSONObject(it) }
    val working = status in listOf("new", "capturing", "building", "rendering")

    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Card {
                Text(jobTitle(j.optString("name")), fontWeight = FontWeight.Bold, fontSize = 17.sp)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Dot(statusColor(status)); Spacer(Modifier.width(8.dp))
                    Text(statusLabel(status), color = statusColor(status), fontWeight = FontWeight.SemiBold)
                }
                Text(j.optString("message"), fontSize = 13.sp, color = Color.LightGray)
                if (working) {
                    val r = j.optJSONObject("render")
                    if (status == "rendering" && r != null && r.optInt("total") > 0)
                        LinearProgressIndicator(progress = { r.optInt("done").toFloat() / r.optInt("total") }, modifier = Modifier.fillMaxWidth())
                    else LinearProgressIndicator(Modifier.fillMaxWidth())
                }
                if (error != null) Text("⚠ " + error, fontSize = 12.sp, color = Warn)
            }
        }

        // Result of the last build / render
        val build = j.optJSONObject("build")
        val render = j.optJSONObject("render")
        if (build != null || render != null) item {
            Card {
                Text("RESULT", fontSize = 11.sp, color = Color.Gray, letterSpacing = 1.sp)
                val made = build?.optJSONArray("made")
                if (build != null && made != null) Text("Built ${made.length()} comp(s) in \"${build.optString("folder")}\"", fontSize = 13.sp)
                listOf("noHighlight" to "Highlight — check by hand", "skipped" to "Skipped", "noLogo" to "Logo left as is").forEach { (key, title) ->
                    val arr = build?.optJSONArray(key)
                    if (arr != null && arr.length() > 0) Text("⚠ $title: " + (0 until arr.length()).joinToString("; ") { arr.getString(it) }, fontSize = 12.sp, color = Warn)
                }
                if (render != null) {
                    val files = render.optJSONArray("files")
                    if (files != null && files.length() > 0 && status == "done") {
                        Text("Exported to: " + j.optString("exportDir"), fontSize = 12.sp, color = Color.Gray)
                        for (i in 0 until files.length()) Text("🎬 " + files.getString(i), fontSize = 12.sp)
                    }
                    val failed = render.optJSONArray("failed")
                    if (failed != null && failed.length() > 0) Text("✗ Not rendered: " + (0 until failed.length()).joinToString(", ") { failed.getString(it) }, fontSize = 12.sp, color = Bad)
                    val notes = render.optJSONArray("notes")
                    if (notes != null && notes.length() > 0) Text((0 until notes.length()).joinToString("\n") { notes.getString(it) }, fontSize = 12.sp, color = Warn)
                }
            }
        }

        if (sections.isNotEmpty()) {
            item { Text("WEB SCROLLS · tap to include / skip", fontSize = 11.sp, color = Color.Gray, letterSpacing = 1.sp) }
            items(sections, key = { it.optString("id") }) { s ->
                SectionCard(api, jobId, s, selected.contains(s.optString("id"))) { on ->
                    val id = s.optString("id")
                    if (on) { if (!selected.contains(id)) selected.add(id) } else selected.remove(id)
                }
            }
            item {
                Card {
                    OutlinedTextField(template, { template = it; prefs.template = it },
                        label = { Text("Template comp (blank = panel setting)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Button(
                        onClick = {
                            if (starting) return@Button
                            starting = true
                            scope.launch {
                                try {
                                    val body = JSONObject().put("ids", JSONArray(selected.toList())).put("render", true)
                                    if (template.isNotBlank()) body.put("template", template.trim())
                                    api.post("/jobs/$jobId/build", body)
                                    JobWatchService.watch(ctx, jobId, "building")
                                    notify("Building in After Effects…")
                                } catch (e: Exception) { notify(e.message ?: "Error") }
                                starting = false
                            }
                        },
                        enabled = !working && !starting && selected.isNotEmpty(),
                        modifier = Modifier.fillMaxWidth().height(56.dp), shape = RoundedCornerShape(12.dp)
                    ) { Text(if (status == "done") "Build & render again (${selected.size})" else "Build & render (${selected.size})", fontWeight = FontWeight.SemiBold) }
                    Text("Builds one Doc GFX comp per web scroll in the open project (not saved), renders them, and exports them to the panel's export folder.",
                        fontSize = 12.sp, color = Color.Gray)
                }
            }
        }
    }
}

@Composable
private fun SectionCard(api: Api, jobId: String, s: JSONObject, checked: Boolean, onToggle: (Boolean) -> Unit) {
    val ok = s.optString("status") == "ok"
    val id = s.optString("id")
    val thumb by produceState<Bitmap?>(null, jobId, id) {
        value = if (s.optBoolean("hasShot")) api.image("/jobs/${android.net.Uri.encode(jobId)}/thumb/${android.net.Uri.encode(id)}?w=360") else null
    }
    Surface(
        color = MaterialTheme.colorScheme.surfaceVariant, shape = RoundedCornerShape(12.dp),
        modifier = Modifier.fillMaxWidth().clickable(enabled = ok) { onToggle(!checked) }
    ) {
        Row(Modifier.padding(10.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.width(84.dp).height(150.dp).clip(RoundedCornerShape(8.dp)).background(Color.Black), contentAlignment = Alignment.Center) {
                val b = thumb
                if (b != null) Image(b.asImageBitmap(), contentDescription = null, contentScale = ContentScale.Crop, alignment = Alignment.TopCenter, modifier = Modifier.fillMaxSize())
                else Text(if (ok) "…" else "✗", color = Color.Gray)
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("$id · row ${s.optString("row", "?")}", fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                    if (ok) Checkbox(checked = checked, onCheckedChange = onToggle)
                }
                Text(s.optString("domain"), color = Accent, fontSize = 13.sp)
                if (!ok) Text("BLOCKED — " + s.optString("reason"), color = Bad, fontSize = 12.sp)
                else {
                    val hl = s.optString("highlightText")
                    if (s.optBoolean("highlightFound"))
                        Text("✓ Highlight, ${s.optInt("highlightLines")} line(s): “${hl.take(90)}”", fontSize = 12.sp, color = Color.LightGray)
                    else Text("⚠ Highlight not found" + (if (hl.isNotBlank()) ": “${hl.take(60)}”" else ""), fontSize = 12.sp, color = Warn)
                    Text(if (s.optBoolean("hasLogo")) "✓ Logo found" else "Logo: template logo kept", fontSize = 12.sp, color = Color.Gray)
                }
            }
        }
    }
}

// ---------------------------------------------------------------- SETTINGS

@Composable
fun SettingsScreen(current: Settings, notify: (String) -> Unit, onSave: (Settings) -> Unit) {
    val scope = rememberCoroutineScope()
    var host by remember { mutableStateOf(current.host) }
    var port by remember { mutableStateOf(current.port.toString()) }
    var token by remember { mutableStateOf(current.token) }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Card {
            Text("Copy these from the AE Remote panel in After Effects (Window › Extensions › AE Remote).", fontSize = 13.sp, color = Color.Gray)
            OutlinedTextField(host, { host = it.trim() }, label = { Text("Mac address, e.g. 100.101.102.103") }, singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri), modifier = Modifier.fillMaxWidth())
            OutlinedTextField(port, { port = it.filter(Char::isDigit) }, label = { Text("Port") }, singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
            OutlinedTextField(token, { token = it.trim() }, label = { Text("Token") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Button(onClick = {
                val s = Settings(host, port.toIntOrNull() ?: 7777, token)
                onSave(s)
                scope.launch {
                    try { Api(s).get("/ping"); notify("✓ Connected to After Effects") } catch (e: Exception) { notify(e.message ?: "Error") }
                }
            }, modifier = Modifier.fillMaxWidth().height(52.dp)) { Text("Save & test") }
        }
        Card {
            Text("From anywhere", fontWeight = FontWeight.SemiBold)
            Text("Install Tailscale on the Mac and this phone (same account) and use the Mac's 100.x address. " +
                "On the same Wi-Fi the normal 192.168… address also works.", fontSize = 13.sp, color = Color.LightGray)
        }
        OutlinedButton(onClick = { host = current.host; port = current.port.toString(); token = current.token }, modifier = Modifier.fillMaxWidth()) {
            Text("Undo changes")
        }
    }
}
