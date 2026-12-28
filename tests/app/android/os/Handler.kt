package android.os

import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

/** Has the main thread do something, now or later. */
@Suppress("UnusedParameter") // it has to be made just as Android's is
class Handler(looper: Looper) {
  private val waits = ConcurrentHashMap<Runnable, Future<*>>()

  /** Has it done as soon as it can. */
  fun post(what: Runnable): Boolean = postDelayed(what, 0)

  /** Has it done after a while, in ms. */
  fun postDelayed(what: Runnable, time: Long): Boolean {
    waits[what] =
      main.schedule(
        {
          waits.remove(what)
          what.run()
        },
        time,
        TimeUnit.MILLISECONDS,
      )
    return true
  }

  /** Has it not done after all. */
  fun removeCallbacks(what: Runnable) {
    waits.remove(what)?.cancel(false)
  }

  /** Says whether it still waits. */
  fun hasCallbacks(what: Runnable): Boolean = waits.containsKey(what)

  private companion object {
    val main: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor {
      Thread(it, "main").apply { isDaemon = true }
    }
  }
}
