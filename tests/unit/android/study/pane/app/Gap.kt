package study.pane.app

import java.util.concurrent.Callable
import java.util.concurrent.FutureTask
import kotlin.concurrent.thread

/**
 * Does this on a thread of its own, up to where it needs Store.lock, and only then what comes
 * between: `between` has the lock for itself, and what was made ready before it is there already.
 *
 * It comes again each time that one has to wait for the lock.
 */
internal fun <T> held(what: () -> T, between: () -> Unit): T {
  val job = FutureTask(Callable(what))
  val its = synchronized(Store.lock) { thread { job.run() }.apply { waits(between) } }
  while (its.isAlive) {
    its.join(1) // now it's that one's turn
    synchronized(Store.lock) { its.waits(between) }
  }
  return job.get()
}

private fun Thread.waits(between: () -> Unit) {
  while (isAlive && state != Thread.State.BLOCKED) join(1)
  if (isAlive) between()
}
