package android.app.job

import java.util.concurrent.ConcurrentHashMap

/** Nothing starts by itself here: the test says when a device syncs. It's only kept what waits. */
class JobScheduler {
  /** Gives one that waits. */
  fun getPendingJob(id: Int): JobInfo? = waiting[id]

  /** Has one start by itself. */
  fun schedule(job: JobInfo): Int {
    waiting[job.id] = job
    return 1
  }

  /** Has it not. */
  fun cancel(id: Int) {
    waiting.remove(id)
  }

  /** What waits. */
  companion object {
    /** Every one that does, by its number. */
    val waiting: MutableMap<Int, JobInfo> = ConcurrentHashMap()
  }
}
