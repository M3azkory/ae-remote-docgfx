package com.korydorfx.aeremote

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Watches jobs in the background (app can be closed) and notifies when
 * the web scrolls are ready to review, and when rendering is done or failed.
 */
class JobWatchService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var loop: Job? = null
    private val watching = mutableMapOf<String, String>() // job id -> last status
    private val modes = mutableMapOf<String, String>()    // job id -> wifi / drive

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        createChannels(this)
        intent?.getStringExtra(EXTRA_JOB_ID)?.let { id ->
            synchronized(watching) {
                watching[id] = intent.getStringExtra(EXTRA_STATUS) ?: ""
                modes[id] = intent.getStringExtra(EXTRA_MODE) ?: MODE_WIFI
            }
        }
        ServiceCompat.startForeground(
            this, NOTIF_ONGOING, ongoing("Working on your script…"),
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
        )
        if (loop?.isActive != true) loop = scope.launch { watch() }
        return START_NOT_STICKY
    }

    private suspend fun watch() {
        val prefs = Prefs(this)
        var failures = 0
        while (true) {
            val ids = synchronized(watching) { watching.keys.toList() }
            if (ids.isEmpty()) break
            for (id in ids) {
                try {
                    val mode = synchronized(watching) { modes[id] ?: MODE_WIFI }
                    val job = prefs.backend(mode).job(id)
                    failures = 0
                    val status = job.optString("status")
                    val name = job.optString("name").substringAfter("_")
                    val msg = job.optString("message")
                    val before = synchronized(watching) { watching[id] }
                    if (status != before) {
                        when (status) {
                            "review" -> notifyJob(id, "Ready to review: $name", msg, mode)
                            "done" -> notifyJob(id, "Rendered ✓ $name", msg, mode)
                            "failed" -> notifyJob(id, "Problem ✗ $name", msg, mode)
                        }
                    }
                    if (status in listOf("capturing", "building", "rendering", "new", "waiting", "queued")) {
                        synchronized(watching) { watching[id] = status }
                        notify(NOTIF_ONGOING, ongoing("$name — $msg"))
                    } else {
                        synchronized(watching) { watching.remove(id); modes.remove(id) }
                    }
                } catch (e: Exception) {
                    failures++
                    notify(NOTIF_ONGOING, ongoing("Waiting for the connection…"))
                }
            }
            if (failures > 60) {
                notifyJob("lost", "Lost connection", "Open AE Remote to check your job.", MODE_WIFI)
                break
            }
            delay(4000)
        }
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun notify(id: Int, n: Notification) {
        try { NotificationManagerCompat.from(this).notify(id, n) } catch (e: SecurityException) { /* notifications off */ }
    }

    private fun openApp(jobId: String?, mode: String = MODE_WIFI): PendingIntent {
        val i = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        if (jobId != null) i.putExtra(EXTRA_JOB_ID, jobId).putExtra(EXTRA_MODE, mode)
        return PendingIntent.getActivity(this, jobId.hashCode(), i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun ongoing(text: String) = NotificationCompat.Builder(this, CH_ONGOING)
        .setSmallIcon(android.R.drawable.stat_sys_upload)
        .setContentTitle("AE Remote")
        .setContentText(text)
        .setOnlyAlertOnce(true)
        .setOngoing(true)
        .setProgress(0, 0, true)
        .setContentIntent(openApp(null))
        .build()

    private fun notifyJob(id: String, title: String, text: String, mode: String) = notify(
        2000 + (id.hashCode() and 0xfff),
        NotificationCompat.Builder(this, CH_DONE)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(openApp(if (id == "lost") null else id, mode))
            .build()
    )

    override fun onDestroy() { scope.cancel(); super.onDestroy() }

    companion object {
        const val EXTRA_JOB_ID = "jobId"
        const val EXTRA_STATUS = "status"
        const val EXTRA_MODE = "mode"
        private const val CH_ONGOING = "job_progress"
        private const val CH_DONE = "job_done"
        private const val NOTIF_ONGOING = 1

        fun createChannels(ctx: Context) {
            val nm = ctx.getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(NotificationChannel(CH_ONGOING, "Job progress", NotificationManager.IMPORTANCE_LOW))
            nm.createNotificationChannel(NotificationChannel(CH_DONE, "Job ready / finished", NotificationManager.IMPORTANCE_HIGH))
        }

        fun watch(ctx: Context, jobId: String, currentStatus: String, mode: String) {
            val i = Intent(ctx, JobWatchService::class.java)
                .putExtra(EXTRA_JOB_ID, jobId)
                .putExtra(EXTRA_STATUS, currentStatus)
                .putExtra(EXTRA_MODE, mode)
            ContextCompat.startForegroundService(ctx, i)
        }
    }
}
