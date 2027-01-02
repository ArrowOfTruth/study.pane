package study.pane.sync

import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.stream.LongStream
import kotlin.concurrent.thread
import kotlin.system.exitProcess
import kotlin.time.Duration.Companion.minutes
import kotlin.time.TimeMark
import kotlin.time.TimeSource

/** How many rounds are told about in full when they go wrong. */
private const val TOLD = 3

/** How long one round, or the rules, can take. With the processor full it's well under one. */
private val LONGEST = 5.minutes

/** How often that's looked at, in ms. */
private const val LOOK = 1000L

/** What's going on now, and since when. */
private val going = ConcurrentHashMap<String, TimeMark>()

private val wrong = AtomicInteger()
private val strokes = AtomicInteger()
private val taken = AtomicInteger()

@Suppress("ForbiddenMethodCall") // how it went is for whoever started it
private fun say(words: String) = println(words)

/** Gives what a fault says, with where it's from when it isn't one of the checks' own. */
private fun said(fault: Throwable): String {
  val from = fault.cause ?: fault
  return if (from is AssertionError) "$from" else from.stackTraceToString()
}

/** Does this, and gives what went wrong. It has an end, also when it hangs (see [watched]). */
private fun ends(name: String, what: () -> Unit): Throwable? {
  going[name] = TimeSource.Monotonic.markNow()
  return runCatching(what).exceptionOrNull().also { going.remove(name) }
}

/**
 * Waits for all of it: false once something takes too long, with what it is and where it stands.
 */
private fun watched(all: Thread): Boolean {
  while (all.isAlive) {
    all.join(LOOK)
    val stuck = going.filterValues { it.elapsedNow() > LONGEST }.keys
    if (stuck.isEmpty()) continue
    say("${stuck.joinToString()}: no end after $LONGEST. Where each thread stands:")
    for ((thread, its) in Thread.getAllStackTraces()) {
      if (its.any { "study.pane" in it.className } && thread != Thread.currentThread()) {
        say("${thread.name}\n    ${its.joinToString(separator = "\n    ")}")
      }
    }
    return false
  }
  return true
}

private fun round(number: Long) {
  val round = Round(number)
  val fault = ends("Round $number", round::run)
  strokes.addAndGet(round.written.size)
  taken.addAndGet(round.taken)
  if (fault == null || wrong.incrementAndGet() > TOLD) return
  val story = round.story.joinToString(separator = "\n    ")
  say("Round $number: ${said(fault)}\n    $story\n    ${round.folder}")
}

/** Goes through the rules, your choices, and then these rounds: whether all is well. */
private fun went(first: Long, count: Long): Boolean {
  val fault =
    ends("The rules") {
      Basics.check()
      Choices.check()
    }
  if (fault != null) {
    say("The rules: ${said(fault)}")
    return false
  }
  LongStream.range(first, first + count).parallel().forEach(::round)
  val end = if (wrong.get() == 0) "all there" else "$wrong went wrong"
  say("$count rounds, $strokes strokes, $taken newer copies of an open wksht: $end")
  return wrong.get() == 0
}

/** Ends the app at every step: whether all is well. */
private fun everyStep(): Boolean {
  val fault = ends("Every step") { expect(EveryStep.check(::say)) { "see above" } }
  if (fault != null) say("Every step: ${said(fault)}")
  return fault == null
}

/**
 * Tries how several devices sync.
 *
 * It's given the first round, how many, and where the app's classes are, or "every", "step", and
 * those. Ending it is needed: the app's own threads would keep it going.
 */
fun main(vararg args: String) {
  Devices.app = args.drop(2).map { File(it).toURI().toURL() }
  Thread.setDefaultUncaughtExceptionHandler { _, e ->
    if (e !is Cloud.Ended) say(e.stackTraceToString()) // that one is meant
  }
  val isGood = AtomicBoolean()
  val all =
    thread(isDaemon = true) {
      isGood.set(
        if (args[0] == "every") {
          everyStep()
        } else {
          went(first = args[0].toLong(), count = args[1].toLong())
        },
      )
    }
  exitProcess(if (watched(all) && isGood.get()) 0 else 1)
}
