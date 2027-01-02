package study.pane.sync

import java.io.File
import java.util.concurrent.atomic.AtomicInteger
import java.util.stream.IntStream

/**
 * The app's syncing, ended at every step and started again.
 *
 * A sync is ended at each moment in turn, and then the next ones finish. Nothing may be lost, cut
 * off, there twice, or taken for the same when it isn't, and no question may be gone. No list says
 * which steps there are: Stepped finds them in the app's own classes.
 *
 * It shows an app that Android ends, and no crash of the tablet: what the disk was waited for is
 * tried with the app's own tests (StoreTest).
 */
internal object EveryStep {
  private const val CHOSEN = "changed on both sides, and you chose this device's"
  private const val AGAIN = "a wksht is written on once more while it goes up"
  private val A = Devices.wksht(1)
  private val B = Devices.wksht(2) // nobody touches it
  private val NEW = Devices.wksht(3)
  private const val ANSWERS = "test.999/product/wksht.answers/lec/ch.03/a.wksht.answers.pdf"
  private const val COPY = "test.999/product/wkshts/lec/ch.01/a.<copy>.wksht.pdf"
  private const val COURSE = "test.999"
  private val WHO = Devices.NAMES[0]
  private val PROGRESS = "study.pane/cloud.sync/progress/devices/$WHO/$COURSE.json"
  private const val FIRST = "%PDF version 1\n/Stamp first"
  private const val MINE = "$FIRST\n/Stamp mine"
  private const val THEIRS = "%PDF version 2\n/Stamp theirs"
  private const val LATER = "$MINE\n/Stamp later"
  private const val UNSAVED = "$FIRST\n/Stamp x910x1" // the first stroke of Devices.write
  private const val MADE = "%PDF answers"
  private const val DONE = "{done}"

  /** How many syncs there are after the one that's ended, at most. */
  private const val SYNCS = 4
  private const val TWO_HOURS = 2 * 3_600_000L

  /** What someone did before the sync that's ended, and what comes of it. */
  private data class State(
    val name: String,
    /** Every file here in the end, but for the one that stays. */
    val here: Map<String, String>,
    /** And in OneDrive. */
    val there: Map<String, String> = here,
    /** What's in the ones that are kept. */
    val kept: Set<String> = emptySet(),
    /** The one that you're asked about. */
    val asks: String? = null,
    /** What it goes on saying, and which file that's about. */
    val trouble: Pair<String, String>? = null,
    /** Whether it has synced before. */
    val isReady: Boolean = true,
    val does: Try.() -> Unit,
  )

  /** What can be wrong in the end, in a word. */
  private enum class Kind(val words: String) {
    LOST("lost"),
    CUT("cut off"),
    TWICE("there twice"),
    OTHER("not the right one"),
    SAME("taken for the same"),
    GONE("a question is gone"),
    ASKED("asked for nothing, or once more"),
    LEFT("left behind"),
    NEVER("never done"),
  }

  private data class Found(val kind: Kind, val words: String)

  /** What's known, and not corrected yet: it's said, and doesn't fail. */
  private class Known(val kind: Kind, at: String, val why: String) {
    private val at = Regex(at)
    @Volatile var isSeen: Boolean = false

    fun isIt(its: Found, line: String) = its.kind == kind && at.containsMatchIn(line)
  }

  private val KNOWN =
    listOf(
      Known(
        Kind.LEFT,
        at = """: cache/onedrive\.[\da-f]{8}\.\w+\.part never goes$""",
        why = "the copy that goes up is only cleared when the same file goes up again",
      ),
      Known(
        Kind.ASKED,
        at = """^$CHOSEN: .* Pass\.send .*you're asked about $A$""",
        why = "your choice is forgotten before it's done",
      ),
      Known(
        Kind.ASKED,
        at = """^$AGAIN: .* Pass\.send .*you're asked about $A$""",
        why = "OneDrive has the version before the last one, and nobody wrote that down",
      ),
    )

  /** One device and OneDrive, and the moments of its sync. */
  private class Try(val state: State) : Devices("step", isStepped = true) {
    /** The moments so far. */
    val moments = mutableListOf<String>()

    /** All that was ever in a file, on either side. */
    val ever = mutableSetOf(FIRST, B)

    private val tester = Thread.currentThread()

    /** The moment it's ended at, counted from 1. 0: it isn't. */
    private var last = 0
    private var before = emptyMap<String, String>()

    val its: Device
      get() = this[WHO]

    init {
      cloud.put(path = A, text = FIRST)
      cloud.put(path = B, text = B)
      start(WHO)
      if (state.isReady) expect(sync(WHO).isEmpty()) { "the first sync didn't work" }
      state.does(this)
      cloud.stepped = ::step
    }

    /** Has one sync, which is ended at this moment, and says whether that came. */
    fun sync(moment: Int): Boolean {
      last = moment
      cloud.stepped = ::step
      val isEnded = sync(WHO) == "it was ended"
      cloud.stepped = { _, _, _ -> }
      return isEnded
    }

    fun put(path: String, text: String) {
      ever += text
      cloud.put(path = path, text = text)
    }

    /** Writes on one, as with the pen, and then the pen is put away. */
    fun write(path: String, stroke: String, all: String) {
      ever += all
      its.write(path = path, more = stamp(stroke))
      its.busy(on = false)
    }

    /** Does this once, just as OneDrive is asked that. It's no part of the sync. */
    fun asSoonAs(asked: String, does: () -> Unit) {
      var isDone = false
      cloud.meanwhile = { _, what, isAfter ->
        if (what == asked && !isAfter && !isDone) {
          isDone = true
          val told = cloud.stepped
          cloud.stepped = { _, _, _ -> }
          does()
          before = all() // what's cut off is only what the sync writes
          cloud.stepped = told
        }
      }
    }

    fun file(path: String): File = folder.resolve(WHO).resolve(path).toFile()

    fun synced(path: String): File = file("files/onedrive/$path")

    fun all(): Map<String, String> {
      val top = folder.resolve(WHO).toFile()
      return top.walk().filter(File::isFile).associate {
        it.relativeTo(top).invariantSeparatorsPath to it.readText(Charsets.ISO_8859_1)
      }
    }

    @Synchronized
    private fun step(who: String, call: String, isAfter: Boolean) {
      if (Thread.currentThread() == tester) return // it only looks at what's there
      val isWrite = Stepped.isWrite(call)
      val what =
        when {
          !isAfter -> "before"
          isWrite -> "halfway through"
          Stepped.isAsked(call) -> "answered, and not read:"
          else -> return
        }
      moments += "$what ${where()}: $call"
      if (isWrite && !isAfter && moments.size == last - 1) before = all()
      if (moments.size != last) return
      if (isWrite && isAfter) cut()
      cloud.end(who)
    }

    /** Leaves only half of what was just written. */
    private fun cut() {
      for ((path, text) in all()) {
        if (before[path] != text) {
          file(path).writeText(text.take(text.length / 2), Charsets.ISO_8859_1)
        }
      }
    }

    /** Says which of the app's functions are at it, and the line of the last one. */
    private fun where(): String {
      val its = Throwable("here").stackTrace.filter { it.className.startsWith("study.pane.app.") }
      val names = its.map { "${it.className.substringAfterLast('.')}.${it.methodName}" }
      val ours = names.map { it.replace(Regex("""[$].*\.|[$].*"""), ".").trim('.') }.distinct()
      return "${ours.take(DEEP).reversed().joinToString(" > ")} (line ${its.first().lineNumber})"
    }
  }

  /** How many of the app's functions are said, from the last one up. */
  private const val DEEP = 6

  /** What the app keeps for itself: what both sides had, and what's only in OneDrive (Lent). */
  private val OWN = setOf("files/onedrive.json", "files/onedrive.far.json")

  private val STATES =
    listOf(
      State("a wksht was written on here", here = mapOf(A to MINE)) {
        write(path = A, stroke = "mine", all = MINE)
      },
      State("a wksht was changed there", here = mapOf(A to THEIRS), kept = setOf(FIRST)) {
        put(path = A, text = THEIRS)
      },
      State(
        name = "a wksht that's open was changed there",
        here = mapOf(A to THEIRS),
        kept = setOf(FIRST),
      ) {
        open(who = WHO, path = A)
        put(path = A, text = THEIRS)
      },
      State(
        name = "a wksht was changed on both sides",
        here = mapOf(A to MINE),
        there = mapOf(A to THEIRS),
        asks = A,
        does = ::both,
      ),
      State(
        name = CHOSEN,
        here = mapOf(A to MINE),
        kept = setOf(THEIRS),
        does = chose("mine"),
      ),
      State(
        name = "changed on both sides, and you chose OneDrive's",
        here = mapOf(A to THEIRS),
        kept = setOf(MINE),
        does = chose("theirs"),
      ),
      State(
        name = "changed on both sides, and you chose both",
        here = mapOf(A to THEIRS, COPY to MINE),
        does = chose("both"),
      ),
      State("a wksht is gone here", here = mapOf(A to FIRST)) { expect(synced(A).delete()) { A } },
      State("a wksht was removed there", here = emptyMap(), kept = setOf(FIRST)) {
        cloud.remove(A)
      },
      State(
        name = "notes were begun here, in a new folder",
        here = mapOf(A to FIRST, Devices.NOTES to "notes\n/Stamp new"),
      ) {
        write(path = Devices.NOTES, stroke = "new", all = "notes\n/Stamp new")
      },
      State(
        name = "two new folders with a file came there",
        here = mapOf(A to FIRST, NEW to THEIRS, ANSWERS to MADE),
      ) {
        put(path = NEW, text = THEIRS)
        put(path = ANSWERS, text = MADE)
      },
      State(
        name = "a file of 0 bytes is new here",
        here = mapOf(A to FIRST, NEW to ""),
        there = mapOf(A to FIRST),
        trouble = NEW to "(it's empty)",
      ) {
        ever += ""
        synced(NEW).parentFile?.mkdirs()
        synced(NEW).writeText("")
      },
      State("a file of 0 bytes is new there", here = mapOf(A to FIRST, ANSWERS to "")) {
        put(path = ANSWERS, text = "")
      },
      State(AGAIN, here = mapOf(A to LATER)) {
        write(path = A, stroke = "mine", all = MINE)
        asSoonAs("upload $A") { write(path = A, stroke = "later", all = LATER) }
      },
      State(
        name = "a wksht is changed there while it goes up",
        here = mapOf(A to MINE),
        there = mapOf(A to THEIRS),
        asks = A,
      ) {
        write(path = A, stroke = "mine", all = MINE)
        asSoonAs("upload $A") { put(path = A, text = THEIRS) }
      },
      State(
        name = "a wksht is written on here while a newer one comes",
        here = mapOf(A to MINE),
        there = mapOf(A to THEIRS),
        asks = A,
      ) {
        put(path = A, text = THEIRS)
        asSoonAs("download $A") { write(path = A, stroke = "mine", all = MINE) }
      },
      State("something was marked done here", here = mapOf(A to FIRST, PROGRESS to DONE)) {
        ever += DONE
        its.progress(course = COURSE, text = DONE)
      },
      State(
        name = "what was written couldn't be saved",
        here = mapOf(A to UNSAVED),
      ) {
        ever += UNSAVED
        writeAndEnd(who = WHO, path = A)
      },
      State("the device has nothing yet", here = mapOf(A to FIRST), isReady = false) {},
    )

  private fun both(its: Try) {
    its.write(path = A, stroke = "mine", all = MINE)
    its.put(path = A, text = THEIRS)
  }

  private fun chose(pick: String): Try.() -> Unit = {
    both(this)
    sync(WHO)
    expect(its.answer(A, pick, its.asks().getValue(A))) { "your choice should count" }
  }

  /** Syncs until nothing is left to do, and gives what's wrong with the end of it. */
  private fun finished(its: Try): List<Found> {
    val state = its.state
    val found = mutableListOf<Found>()
    var said = ""
    repeat(SYNCS) { n ->
      if (n == 2) { // what an end left is cleared after an hour
        for (path in its.all().keys.filter { it.endsWith(".tmp") || it.endsWith(".part") }) {
          val file = its.file(path)
          file.setLastModified(file.lastModified() - TWO_HOURS)
        }
      }
      said = its.sync(WHO)
    }
    val isSaid = state.trouble?.let { (path, why) -> path in said && why in said } ?: said.isEmpty()
    if (!isSaid) found += Found(Kind.NEVER, "it still says: $said")
    val here = its.its.files().mapKeys { (path, _) -> named(path) }
    val there = its.cloud.files().mapKeys { (path, _) -> named(path) }
    found += sides(its, here, there)
    val kept = its.its.kept().values
    val all = here.values + there.values + kept
    for (text in state.here.values + state.there.values + state.kept + B) {
      if (text !in all) found += Found(Kind.LOST, "${said(text)} is nowhere anymore")
    }
    for (text in kept) {
      if (text !in its.ever) found += Found(Kind.CUT, "one that's kept has ${said(text)}")
    }
    found += questions(its, here, there)
    for (path in its.all().keys) {
      val isOurs = path in OWN || path.startsWith("files/onedrive/")
      if (!isOurs && !path.matches(Regex("""files/kept/\d+\.[ot]\..+"""))) {
        found += Found(Kind.LEFT, "$path never goes")
      }
    }
    return found
  }

  private fun sides(its: Try, here: Map<String, String>, there: Map<String, String>): List<Found> =
    buildList {
      val state = its.state
      for ((side, has, wants) in
        listOf(
          Triple(first = "here", second = here, third = state.here + (B to B)),
          Triple(first = "in OneDrive", second = there, third = state.there + (B to B)),
        )) {
        for ((path, text) in has) {
          when {
            text !in its.ever -> add(Found(Kind.CUT, "$path $side has ${said(text)}"))
            path !in wants -> add(Found(Kind.TWICE, "$path is $side too, with ${said(text)}"))
            wants[path] != text && path !in its.its.asks() ->
              add(Found(Kind.OTHER, "$path $side has ${said(text)}"))
          }
        }
        for (path in wants.keys - has.keys) add(Found(Kind.LOST, "$path isn't $side"))
      }
    }

  private fun questions(
    its: Try,
    here: Map<String, String>,
    there: Map<String, String>,
  ): List<Found> = buildList {
    val state = its.state
    val asks = its.its.asks().keys
    for (path in here.keys + there.keys) {
      val isSaid = path in asks || path == state.trouble?.first
      if (here[path] != there[path] && !isSaid) {
        add(Found(Kind.SAME, "$path isn't the same on both sides"))
      }
    }
    if (state.asks != null && state.asks !in asks) {
      add(Found(Kind.GONE, "nobody is asked about ${state.asks}"))
    }
    for (path in asks) {
      if (path != state.asks) add(Found(Kind.ASKED, "you're asked about $path"))
    }
    val waits = its.its.waiting() - asks.size - listOfNotNull(state.trouble).size
    if (waits > 0) add(Found(Kind.NEVER, "$waits still wait to go up"))
  }

  /** A copy beside another has the device's name and the time. */
  private fun named(path: String) =
    path.replace(Regex("""\.$WHO\.\d{4}\.\d\d\.\d\d\.\d\d\.\d\d(\.\d\d)?"""), ".<copy>")

  private fun said(text: String) = "[${text.replace(oldValue = "\n", newValue = " ")}]"

  /** Tries each moment of a state: how many there are, and what's wrong after which. */
  private fun every(state: State): Pair<Int, List<Pair<String, Found>>> {
    val whole = Try(state)
    expect(!whole.sync(0)) { "${state.name}: it was ended by itself" }
    val count = whole.moments.size
    val wrong = finished(whole)
    expect(wrong.isEmpty()) { "${state.name}, when it isn't ended: $wrong" }
    whole.clear()
    val found = mutableListOf<Pair<String, Found>>()
    IntStream.rangeClosed(1, count).parallel().forEach { n ->
      val its = Try(state)
      expect(its.sync(n)) { "${state.name}: moment $n of $count never came" }
      val moment = "$n of $count, ${its.moments.last()}"
      val end = finished(its)
      synchronized(found) { found += end.map { moment to it } }
      its.clear()
    }
    return count to found
  }

  /** A call that's new in the app is found by itself, and one that only looks isn't a step. */
  private fun finds() {
    val its = Try(STATES.first())
    val calls = mutableListOf<String>()
    its.cloud.stepped = { _, call, isAfter -> if (!isAfter) calls += call }
    its.its.sample(its.file("sample"))
    expect(calls == listOf("FilesKt.writeText", "File.setReadOnly")) { "the steps are $calls" }
    its.file("sample").setWritable(true)
    its.clear()
  }

  /** Tries all of them, and says how it went: whether all is well. */
  fun check(say: (String) -> Unit): Boolean {
    Cloud.pages = "notes"
    finds()
    val wrong = AtomicInteger()
    var moments = 0
    for (state in STATES) {
      val (count, found) = every(state)
      moments += count
      say("${state.name}: $count moments")
      val known = mutableMapOf<Known, MutableList<String>>()
      for ((moment, its) in found) {
        val line = "${its.kind.words}, when it's ended at moment $moment: ${its.words}"
        val old = KNOWN.find { it.isIt(its, "${state.name}: $line") }
        if (old == null) {
          say("  WRONG: $line")
          wrong.incrementAndGet()
        } else {
          known.getOrPut(old, ::mutableListOf) += line
        }
      }
      for ((its, lines) in known) {
        its.isSeen = true
        say("  known, and not corrected yet: ${its.why}. ${lines.size} times, such as ${lines[0]}")
      }
    }
    for (its in KNOWN.filterNot(Known::isSeen)) {
      say("WRONG: corrected, so take it out of KNOWN: ${its.why}")
      wrong.incrementAndGet()
    }
    say(
      "${STATES.size} states, $moments moments: ${if (wrong.get() == 0) "all there" else "$wrong went wrong"}",
    )
    return wrong.get() == 0
  }
}
