package study.pane.app

import android.R.drawable.stat_sys_download_done
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.job.JobParameters
import android.app.job.JobService
import android.os.Build
import androidx.annotation.RequiresApi

/**
 * Syncs while the app is closed.
 *
 * Android starts this when there's a connection to sync over, so what you wrote gets to OneDrive
 * then too, and so does a long download that you asked for.
 */
internal class SyncJob : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    val hasTo = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE
    if (hasTo && params.isUserInitiatedJob) announce(params)
    Sync.job(applicationContext) { jobFinished(params, Sync.more(this, params.jobId)) }
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean {
    Sync.stop()
    return Sync.more(this, params.jobId)
  }

  /** Says what it does, which Android asks of a download that you started. */
  @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
  private fun announce(params: JobParameters) {
    val quiet = NotificationManager.IMPORTANCE_LOW
    getSystemService(NotificationManager::class.java)
      .createNotificationChannel(NotificationChannel(CHANNEL, "Downloads", quiet))
    val notification =
      Notification.Builder(this, CHANNEL)
        .setSmallIcon(stat_sys_download_done)
        .setContentTitle("Study Pane")
        .setContentText("Downloading from your OneDrive")
        .build()
    setNotification(params, 1, notification, JOB_END_NOTIFICATION_POLICY_REMOVE)
  }

  private companion object {
    const val CHANNEL = "sync"
  }
}
