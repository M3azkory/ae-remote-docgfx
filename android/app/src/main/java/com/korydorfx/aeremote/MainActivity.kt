package com.korydorfx.aeremote

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

val Accent = Color(0xFF9D8CFF)
val Ok = Color(0xFF3DDC84)
val Bad = Color(0xFFFF6B6B)
val Warn = Color(0xFFFFC857)

class MainActivity : ComponentActivity() {
    private val sharedPdf: MutableState<Uri?> = mutableStateOf(null)
    private val openJob: MutableState<String?> = mutableStateOf(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        JobWatchService.createChannels(this)
        handleIntent(intent)
        setContent {
            MaterialTheme(
                colorScheme = darkColorScheme(
                    primary = Accent,
                    onPrimary = Color(0xFF14102A),
                    background = Color(0xFF121218),
                    surface = Color(0xFF121218),
                    surfaceVariant = Color(0xFF1E1E28)
                )
            ) { App(sharedPdf, openJob) }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
    }

    private fun handleIntent(i: Intent?) {
        if (i == null) return
        i.getStringExtra(JobWatchService.EXTRA_JOB_ID)?.let { openJob.value = it }
        val uri: Uri? = when (i.action) {
            Intent.ACTION_SEND -> streamUri(i)
            Intent.ACTION_VIEW -> i.data
            else -> null
        }
        if (uri != null) sharedPdf.value = uri
    }

    @Suppress("DEPRECATION")
    private fun streamUri(i: Intent): Uri? =
        if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else i.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
}

private sealed class Screen {
    data object Home : Screen()
    data object Settings : Screen()
    data class Job(val id: String) : Screen()
}

fun displayName(ctx: android.content.Context, uri: Uri): String {
    var name: String? = null
    try {
        ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) name = c.getString(0)
        }
    } catch (e: Exception) { /* ignore */ }
    return name ?: uri.lastPathSegment?.substringAfterLast('/') ?: "script.pdf"
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun App(sharedPdf: MutableState<Uri?>, openJob: MutableState<String?>) {
    val ctx = LocalContext.current
    val prefs = remember { Prefs(ctx) }
    var settings by remember { mutableStateOf(prefs.settings()) }
    val api = remember(settings) { Api(settings) }
    var screen by remember { mutableStateOf<Screen>(if (settings.host.isBlank()) Screen.Settings else Screen.Home) }
    var uploading by remember { mutableStateOf(false) }
    val snack = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val notify: (String) -> Unit = { msg -> scope.launch { snack.currentSnackbarData?.dismiss(); snack.showSnackbar(msg) } }

    val permLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    LaunchedEffect(Unit) { if (Build.VERSION.SDK_INT >= 33) permLauncher.launch(Manifest.permission.POST_NOTIFICATIONS) }

    // Notification tapped → open that job
    LaunchedEffect(openJob.value) { openJob.value?.let { screen = Screen.Job(it); openJob.value = null } }

    fun upload(uri: Uri) {
        if (uploading) return
        uploading = true
        scope.launch {
            try {
                val name = displayName(ctx, uri)
                val bytes = withContext(Dispatchers.IO) {
                    ctx.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: throw ApiException("Couldn't read that file")
                }
                val job = api.uploadPdf(name, bytes)
                val id = job.getString("id")
                JobWatchService.watch(ctx, id, job.optString("status"))
                screen = Screen.Job(id)
                notify("Uploaded — grabbing the web scrolls")
            } catch (e: Exception) { notify(e.message ?: "Upload failed") }
            uploading = false
        }
    }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> if (uri != null) upload(uri) }

    BackHandler(enabled = screen != Screen.Home) { screen = Screen.Home }

    Scaffold(
        snackbarHost = { SnackbarHost(snack) },
        topBar = {
            TopAppBar(
                title = { Text(when (screen) { is Screen.Settings -> "Settings"; is Screen.Job -> "Script"; else -> "AE Remote · Doc GFX" }) },
                navigationIcon = {
                    if (screen != Screen.Home) IconButton(onClick = { screen = Screen.Home }) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    if (screen == Screen.Home) IconButton(onClick = { screen = Screen.Settings }) {
                        Icon(Icons.Filled.Settings, contentDescription = "Settings")
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)
            )
        }
    ) { pad ->
        Box(Modifier.fillMaxSize().padding(pad)) {
            when (val s = screen) {
                is Screen.Home -> HomeScreen(api, uploading, onPick = { picker.launch(arrayOf("application/pdf")) }, onOpen = { screen = Screen.Job(it) })
                is Screen.Job -> JobScreen(api, prefs, s.id, notify)
                is Screen.Settings -> SettingsScreen(settings, notify) { newS -> prefs.saveSettings(newS); settings = newS }
            }
        }
    }

    // A PDF shared from another app → confirm upload
    sharedPdf.value?.let { uri ->
        AlertDialog(
            onDismissRequest = { sharedPdf.value = null },
            title = { Text("Send to After Effects?") },
            text = { Text("Upload \"${displayName(ctx, uri)}\" and grab its web scrolls.") },
            confirmButton = { TextButton(onClick = { sharedPdf.value = null; upload(uri) }) { Text("Upload") } },
            dismissButton = { TextButton(onClick = { sharedPdf.value = null }) { Text("Cancel") } }
        )
    }
}
