package study.pane.app

import java.io.IOException
import java.util.concurrent.ExecutionException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Future

/** Asking OneDrive many things, and waiting when it says to. */
internal object Patience {
  /** How often something is tried. */
  const val TRIES: Int = 3

  /** The longest it waits when OneDrive says so, in seconds. */
  const val LONGEST: Int = 60

  /** Says that you stopped it, or Android did. */
  fun stopped(cause: Throwable? = null): IOException =
    IOException("Syncing was stopped, and carries on the next time.", cause)

  /** Asks, and waits when it says to: as long as it says, or longer each time. */
  fun <T> patient(ask: () -> T): T {
    for (n in 1 until TRIES) {
      if (Sync.isStopped) throw stopped()
      try {
        return ask()
      } catch (e: Drive.Trouble) {
        if (e.wait !in 0..LONGEST) throw e
        rest(if (e.wait > 0) e.wait else 2 shl n)
      }
    }
    return ask()
  }

  private fun rest(seconds: Int) {
    try {
      repeat(seconds * 4) { if (!Sync.isStopped) Thread.sleep(250) }
    } catch (e: InterruptedException) {
      throw stopped(e)
    }
    if (Sync.isStopped) throw stopped()
  }

  /** Does them all, a few at once. The first real trouble ends it. */
  fun <T> each(pool: ExecutorService, jobs: List<() -> T>): List<T> {
    val all = jobs.map { job ->
      pool.submit<T> {
        if (Sync.isStopped) throw stopped()
        job()
      }
    }
    val wrong =
      try {
        return all.map(Future<T>::get)
      } catch (e: ExecutionException) {
        pool.shutdownNow()
        val why = e.cause ?: e
        why as? IOException ?: IOException("$why", why)
      } catch (e: InterruptedException) {
        stopped(e)
      }
    throw wrong
  }
}
