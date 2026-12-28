package study.pane.sync

import java.io.File
import java.util.concurrent.atomic.AtomicInteger
import java.util.stream.LongStream
import kotlin.system.exitProcess

/** How many rounds are told about in full when they go wrong. */
private const val TOLD = 3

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

private fun round(number: Long) {
  val round = Round(number)
  val fault = runCatching(round::run).exceptionOrNull()
  strokes.addAndGet(round.written.size)
  taken.addAndGet(round.taken)
  if (fault == null || wrong.incrementAndGet() > TOLD) return
  val story = round.story.joinToString(separator = "\n    ")
  say("Round $number: ${said(fault)}\n    $story\n    ${round.folder}")
}

/**
 * Goes through the rules, your choices, and then the rounds.
 *
 * It's given the first round, how many, and where the app's classes are. Ending it is needed: the
 * app's own threads would keep it going.
 */
fun main(vararg args: String) {
  val first = args[0].toLong()
  val count = args[1].toLong()
  Devices.app = args.drop(2).map { File(it).toURI().toURL() }
  Thread.setDefaultUncaughtExceptionHandler { _, e ->
    if (e !is Cloud.Ended) say(e.stackTraceToString()) // that one is meant
  }
  val fault = runCatching {
    Basics.check()
    Choices.check()
  }
    .exceptionOrNull()
  if (fault != null) {
    say("The rules: ${said(fault)}")
    exitProcess(1)
  }
  LongStream.range(first, first + count).parallel().forEach(::round)
  val end = if (wrong.get() == 0) "all there" else "$wrong went wrong"
  say("$count rounds, $strokes strokes, $taken newer copies of an open wksht: $end")
  exitProcess(if (wrong.get() == 0) 0 else 1)
}
