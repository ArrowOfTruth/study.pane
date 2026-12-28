package study.pane.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.job.JobParameters;
import android.app.job.JobService;
import android.os.Build;

/** Android starts this when there's a connection to sync over, so what you wrote gets to OneDrive with the app closed too, and so does a long download you asked for. */
public final class SyncJob extends JobService {
    @Override public boolean onStartJob(JobParameters p) {
        if (Build.VERSION.SDK_INT >= 34 && p.isUserInitiatedJob()) { // these have to say what they do
            getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel("sync", "Downloads", NotificationManager.IMPORTANCE_LOW));
            setNotification(p, 1, new Notification.Builder(this, "sync").setSmallIcon(android.R.drawable.stat_sys_download_done).setContentTitle("Study Pane").setContentText("Downloading from your OneDrive").build(),
                JOB_END_NOTIFICATION_POLICY_REMOVE);
        }
        Sync.job(getApplicationContext(), () -> jobFinished(p, Sync.more(this, p.getJobId())));
        return true;
    }
    @Override public boolean onStopJob(JobParameters p) { Sync.stop(); return Sync.more(this, p.getJobId()); }
}
