package android.app.job

/** Nothing starts by itself here: the test says when a device syncs. */
@Suppress("FunctionOnlyReturningConstant", "UnusedParameter") // asked as Android's is
class JobScheduler {
  /** Gives one that waits. */
  fun getPendingJob(id: Int): JobInfo? = null

  /** Has one start by itself. */
  fun schedule(job: JobInfo): Int = 1

  /** Has it not. */
  fun cancel(id: Int) {
    // none ever waits
  }
}
