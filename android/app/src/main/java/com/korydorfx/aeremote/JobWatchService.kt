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

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        createChannels(this)
        intent?.getStringExtra(EXTRA_JOB_ID)?.let { id -> synchronized(watching) { watching[id] = intent.getStringExtra(EXTRA_STATUS) ?: "" } }
        ServiceCompat.startForeground(
            this, NOTIF_ONGOING, ongoing("Working on your script…"),
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
        )
        if (loop?.isActive != true) loop = scope.launch { watch() }
        return START_NOT_STICKY
    }

    private suspend fun watch() {
        val api = Api(Prefs(this).settings())
        var failures = 0
        while (true) {
            val ids = synchronized(watching) { watching.keys.toList() }
            if (ids.isEmpty()) break
            for (id in ids) {
                try {
                    val job = api.get("/jobs/$id").getJSONObject("job")
                    failures = 0
                    val status = job.optString("status")
                    val name = job.optString("name").substringAfter("_")
                    val msg = job.optString("message")
                    val before = synchronized(watching) { watching[id] }
                    if (status != before) {
                        when (status) {
                            "review" -> notifyJob(id, "Ready to review: $name", msg)
                            "done" -> notifyJob(id, "Rendered ✓ $name", msg)
                            "failed" -> notifyJob(id, "Problem ✗ $name", msg)
                        }
                    }
                    if (status in listOf("capturing", "building", "rendering", "new")) {
                        synchronized(watching) { watching[id] = status }
                        notify(NOTIF_ONGOING, ongoing("$name — $msg"))
                    } else {
                        synchronized(watching) { watching.remove(id) }
                    }
                } catch (e: Exception) {
                    failures++
                    notify(NOTIF_ONGOING, ongoing("Waiting for the Mac…"))
                }
            }
            if (failures > 60) {
                notifyJob("lost", "Lost connection to the Mac", "Open AE Remote to check your job.")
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

    private fun openApp(jobId: String?): PendingIntent {
        val i = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        if (jobId != null) i.putExtra(EXTRA_JOB_ID, jobId)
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

    private fun notifyJob(id: String, title: String, text: String) = notify(
        2000 + (id.hashCode() and 0xfff),
        NotificationCompat.Builder(this, CH_DONE)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(openApp(if (id == "lost") null else id))
            .build()
    )

    override fun onDestroy() { scope.cancel(); super.onDestroy() }

    companion object {
        const val EXTRA_JOB_ID = "jobId"
        const val EXTRA_STATUS = "status"
        private const val CH_ONGOING = "job_progress"
        private const val CH_DONE = "job_done"
        private const val NOTIF_ONGOING = 1

        fun createChannels(ctx: Context) {
            val nm = ctx.getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(NotificationChannel(CH_ONGOING, "Job progress", NotificationManager.IMPORTANCE_LOW))
            nm.createNotificationChannel(NotificationChannel(CH_DONE, "Job ready / finished", NotificationManager.IMPORTANCE_HIGH))
        }

        fun watch(ctx: Context, jobId: String, currentStatus: String) {
            val i = Intent(ctx, JobWatchService::class.java)
                .putExtra(EXTRA_JOB_ID, jobId)
                .putExtra(EXTRA_STATUS, currentStatus)
            ContextCompat.startForegroundService(ctx, i)
        }
    }
}
