package android.app.job;

/** Nothing starts by itself here: the test says when a device syncs. */
public class JobScheduler {
    public JobInfo getPendingJob(int id) { return null; }
    public int schedule(JobInfo j) { return 1; }
    public void cancel(int id) { }
}
