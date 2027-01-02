package study.pane.sync

import java.io.IOException

/** What has to happen in one case after the other: your choices, and the wksht that's open. */
internal object Choices {
  private val WKSHT = Devices.wksht(1)
  private val A = Devices.NAMES[0]
  private val B = Devices.NAMES[1]
  private const val FIRST = "%PDF version 1"
  private const val MINE = "mine"
  private const val THEIRS = "theirs"
  private const val BOTH = "both"
  private const val OLDER = """{"n":1}"""
  private const val NEWER = """{"n":2}"""

  /** The first stroke that's written with Devices.write. */
  private const val STROKE = "s928ux1"

  /** Goes through all of them. */
  fun check() {
    for (pick in listOf(MINE, THEIRS, BOTH)) chosen(pick)
    openedFirst()
    openedAtRest()
    goneAgain()
    unseen()
    newer()
    asksWhenBoth()
    begunMeanwhile()
    closedMeanwhile()
    for (path in listOf(Devices.NOTES, WKSHT)) {
      savedAgain(path)
      for (isOpened in listOf(true, false)) savedLater(path, isOpened)
    }
    savedBesideNewer()
    notesGoUp(isFirst = true)
    notesGoUp(isFirst = false)
    notesGo()
    for (isOlder in listOf(true, false)) ownStays(isOlder)
  }

  /** Makes these devices, with two wkshts on each, and nothing happening by itself. */
  private fun devices(vararg names: String): Devices {
    val all = Devices("choices")
    for (n in 1..2) all.cloud.put(path = Devices.wksht(n), text = FIRST)
    for (who in names) {
      all.start(who)
      sync(all, who)
    }
    return all
  }

  /** Has one sync, with nothing in its way. */
  private fun sync(all: Devices, who: String) {
    val said = all.sync(who)
    expect(said.isEmpty()) { "$who says, with nothing in its way: $said" }
  }

  /** Syncs these one after the other. */
  private fun syncAll(all: Devices) {
    for (who in listOf(A, B)) sync(all, who)
  }

  private fun Device.has(path: String = WKSHT) = strokes(files()[path])

  private fun Devices.there(path: String = WKSHT) = strokes(cloud.text(path))

  private fun Device.keeps() = kept().values.map(::strokes)

  private fun Device.choose(pick: String) {
    expect(answer(WKSHT, pick, asks().getValue(WKSHT))) { "your choice should count" }
  }

  /** Writes a on the first one and b on the second one, so the second one has to ask. */
  private fun writtenOnBoth(): Devices {
    val all = devices(A, B)
    all[A].write(path = WKSHT, more = Devices.stamp("a"))
    all[B].write(path = WKSHT, more = Devices.stamp("b"))
    for (who in listOf(A, B)) all[who].busy(on = false)
    syncAll(all)
    val its = all[B]
    expect(its.asks().size == 1 && its.has() == setOf("b") && all.there() == setOf("a")) {
      "nothing may change until you choose"
    }
    return all
  }

  private fun nothingLeft(its: Device, what: String) {
    expect(its.waiting() == 0 && its.asks().isEmpty()) { "$what: something is still waiting" }
  }

  private fun chosen(pick: String) {
    val all = writtenOnBoth()
    val its = all[B]
    its.choose(pick)
    sync(all, B)
    val there = all.there()
    expect(there == setOf(if (pick == MINE) "b" else "a") && its.has() == there) {
      "$pick: what's in OneDrive is $there"
    }
    val kept =
      when (pick) {
        MINE -> setOf("a")
        THEIRS -> setOf("b")
        else -> emptySet()
      }
    expect(its.keeps().flatten().toSet() == kept) { "$pick: what's kept is ${its.keeps()}" }
    nothingLeft(its, pick)
    val names = all.cloud.files().keys
    expect(names.size == if (pick == BOTH) 3 else 2) { "$pick: $names" }
    all.clear()
  }

  /** Chooses theirs, and opens it just before theirs comes. */
  private fun openedWhileItComes(isBusy: Boolean): Devices {
    val all = writtenOnBoth()
    val its = all[B]
    its.choose(THEIRS)
    all.cloud.meanwhile = { who, what, _ ->
      if (who == B && what.endsWith(WKSHT) && its.current == null) {
        all.open(who = B, path = WKSHT)
        its.busy(isBusy)
      }
    }
    sync(all, B)
    expect(its.current == WKSHT) { "it was never opened meanwhile" }
    all.cloud.meanwhile = { _, _, _ -> }
    return all
  }

  /** Closes it again. Then your choice is done, without being asked again. */
  private fun closedAgain(all: Devices) {
    val its = all[B]
    its.open(null)
    its.busy(on = false)
    sync(all, B)
    expect(its.has() == setOf("a")) { "closed again: it has ${its.has()}" }
    nothingLeft(its, "closed again")
    all.clear()
  }

  /** With the pen at work on it, it stays as it is, and what's on it goes on counting. */
  private fun openedFirst() {
    val all = openedWhileItComes(isBusy = true)
    val its = all[B]
    expect(its.has() == setOf("b") && its.waiting() == 1) {
      "opened first: ${its.waiting()} waiting, and it has ${its.has()}"
    }
    closedAgain(all)
  }

  /** When nobody writes, your choice is done on the open wksht. */
  private fun openedAtRest() {
    val all = openedWhileItComes(isBusy = false)
    val its = all[B]
    expect(its.has() == setOf("a") && setOf("b") in its.keeps()) {
      "opened, and nobody writes: your choice is done there, and the other one is kept"
    }
    nothingLeft(its, "opened, and nobody writes")
    closedAgain(all)
  }

  /**
   * Asks about a wksht that was taken away, which is there again when you choose both.
   *
   * Taken away once more before the next sync, what you wrote still goes to OneDrive.
   */
  private fun goneAgain() {
    val all = devices(A)
    val its = all[A]
    its.write(path = WKSHT, more = Devices.stamp("a"))
    all.cloud.remove(WKSHT)
    sync(all, A)
    expect(its.asks().size == 1) { "it's asked about what's gone there" }
    its.choose(BOTH)
    sync(all, A)
    expect(all.there() == setOf("a")) { "both, with none there: yours goes up, not only kept" }
    nothingLeft(its, "both, with none there")
    all.clear()
  }

  /**
   * Writes on a class's notes before their pages from the computer are here.
   *
   * The network goes away just as OneDrive's are looked at: yours still count as waiting.
   */
  private fun unseen() {
    val all = devices(A)
    val its = all[A]
    all.write(who = A, path = Devices.NOTES)
    all.cloud.put(path = Devices.NOTES, text = Cloud.pages + Devices.stamp(THEIRS))
    var isGone = false
    all.cloud.meanwhile = { _, what, _ ->
      if (what == "download ${Devices.NOTES}") {
        isGone = true
        throw IOException("the network went away")
      }
    }
    val said = all.sync(A)
    expect(isGone && said.isNotEmpty()) { "the network should have gone away" }
    expect(its.waiting() == 1) {
      "what you wrote isn't in OneDrive, and ${its.waiting()} wait"
    }
    all.cloud.meanwhile = { _, _, _ -> }
    sync(all, A)
    expect(its.asks().size == 1 && its.waiting() == 1) { "and then you're asked" }
    all.clear()
  }

  // ---- the wksht that's open, and a newer copy of it

  /** Gives two devices with the same wksht, open on the second one, and a newer one there. */
  private fun newerThere(): Devices {
    val all = devices(A, B)
    all.open(who = B, path = WKSHT)
    all[A].write(path = WKSHT, more = Devices.stamp("a"))
    sync(all, A)
    return all
  }

  private fun newer() {
    val all = newerThere()
    val its = all[B]
    sync(all, B)
    expect(its.has() == setOf("a") && its.current == WKSHT) {
      "nobody writes on it: the newer copy is there at once, and it's still open"
    }
    nothingLeft(its, "nobody writes on it")

    all.write(
      who = B,
      path = WKSHT,
    ) // what you write goes up once you stop, and nothing comes meanwhile
    sync(all, B)
    expect(STROKE !in all.there() && its.waiting() == 1) {
      "it went up while the pen was at work"
    }
    its.busy(on = false)
    sync(all, B)
    expect(all.there() == setOf("a", STROKE) && its.waiting() == 0) {
      "it goes up once the pen rests"
    }
    sync(all, A)
    all[A].write(path = WKSHT, more = Devices.stamp("a2"))
    syncAll(all)
    expect(its.has() == setOf("a", STROKE, "a2") && setOf("a", STROKE) in its.keeps()) {
      "the one it replaced is kept"
    }
    all.clear()
  }

  /** It comes while you write: nothing is touched, and you're asked. */
  private fun asksWhenBoth() {
    val all = newerThere()
    val its = all[B]
    all.write(who = B, path = WKSHT)
    sync(all, B)
    its.busy(on = false)
    sync(all, B)
    expect(its.has() == setOf(STROKE) && all.there() == setOf("a") && its.asks().size == 1) {
      "written on both: it has to ask, and touch neither"
    }
    all.clear()
  }

  /** You begin to write just as it comes down, and may close it right after. */
  private fun begunMeanwhile() {
    for (isClosed in listOf(false, true)) {
      val all = newerThere()
      val its = all[B]
      var isBegun = false
      all.cloud.meanwhile = { who, what, _ ->
        if (!isBegun && who == B && what == "download $WKSHT") {
          isBegun = true
          all.write(who = B, path = WKSHT)
          if (isClosed) {
            all.open(who = B, path = null)
            its.busy(on = false)
          }
        }
      }
      sync(all, B)
      expect(isBegun && its.has() == setOf(STROKE)) {
        "what you began just then has to stay: ${its.has()}"
      }
      its.busy(on = false)
      sync(all, B)
      expect(its.has() == setOf(STROKE) && its.asks().size == 1) { "and then you're asked" }
      all.clear()
    }
  }

  /** You close it with nothing written: the newer one is simply there. */
  private fun closedMeanwhile() {
    val all = newerThere()
    val its = all[B]
    all.cloud.meanwhile = { who, what, _ ->
      if (who == B && what == "download $WKSHT") all.open(who = B, path = null)
    }
    repeat(2) { sync(all, B) }
    expect(its.has() == setOf("a")) { "closed meanwhile: it has ${its.has()}" }
    nothingLeft(its, "closed meanwhile")
    all.clear()
  }

  /** The first save fails, also of notes that have no file yet: the next one still goes up. */
  private fun savedAgain(path: String) {
    val all = devices(A)
    all.write(who = A, path = path, fails = true)
    sync(all, A)
    expect(all[A].has(path) == all.written && all.there(path) == all.written) {
      "saved at the second try: here is ${all[A].has(path)}, and there ${all.there(path)}"
    }
    nothingLeft(all[A], "saved at the second try")
    all.clear()
  }

  /** The save fails and the app is ended: it's there once it's opened again, or synced. */
  private fun savedLater(path: String, isOpened: Boolean) {
    val all = devices(B)
    all.writeAndEnd(who = B, path = path)
    val its = all[B] // as it's started again
    expect(its.has(path).isEmpty() && its.waiting() == 1) { "it isn't saved, and it waits" }
    if (isOpened) {
      all.open(who = B, path = path)
      expect(its.has(path) == setOf(STROKE) && its.waiting() == 1) {
        "it's there when it's opened: ${its.has(path)}"
      }
    }
    sync(all, B)
    expect(its.has(path) == setOf(STROKE) && all.there(path) == setOf(STROKE)) {
      "saved later: here is ${its.has(path)}, and there ${all.there(path)}"
    }
    expect(its.unsaved().isEmpty()) { "it's kept no longer" }
    nothingLeft(its, "saved later")
    all.clear()
  }

  /** The same, but there's a newer one in OneDrive by then: you're asked, and both can stay. */
  private fun savedBesideNewer() {
    val all = devices(A, B)
    all.writeAndEnd(who = B, path = WKSHT)
    val its = all[B]
    all[A].write(path = WKSHT, more = Devices.stamp("a"))
    syncAll(all)
    expect(its.has() == setOf(STROKE) && all.there() == setOf("a") && its.asks().size == 1) {
      "written on both: it has to ask, and touch neither"
    }
    its.choose(BOTH)
    syncAll(all)
    val there = all.cloud.files().values.map(::strokes)
    expect(there.filterTo(mutableSetOf()) { it.isNotEmpty() } == setOf(setOf("a"), setOf(STROKE))) {
      "both are in OneDrive: $there"
    }
    nothingLeft(its, "saved beside a newer one")
    all.clear()
  }

  // ---- what only this device writes

  /** Its own progress is an older one again in OneDrive, or gone: the one here goes up. */
  private fun ownStays(isOlder: Boolean) {
    val all = devices(A, B)
    val path = Devices.progress(A)
    for (text in listOf(OLDER, NEWER)) {
      all[A].progress(course = Devices.COURSE, text = text)
      syncAll(all)
    }
    if (isOlder) all.cloud.put(path = path, text = OLDER) else all.cloud.remove(path)
    sync(all, B)
    expect(all[B].files()[path] == OLDER.takeIf { isOlder }) { "the other one follows OneDrive" }
    syncAll(all)
    for (files in listOf(all[A].files(), all.cloud.files(), all[B].files())) {
      expect(files[path] == NEWER) { "a device's own stays: ${files[path]}" }
    }
    all.clear()
  }

  // ---- the pages for a class's notes, which the computer makes ahead of time

  /** You begin before they come, or on the ones that came. */
  private fun notesGoUp(isFirst: Boolean) {
    val all = devices(A, B)
    val its = all[B]
    if (isFirst) {
      its.write(path = Devices.NOTES, more = Devices.stamp("b"))
      all.cloud.put(path = Devices.NOTES, text = Cloud.pages)
    } else {
      all.cloud.put(path = Devices.NOTES, text = Cloud.pages)
      sync(all, B)
      its.write(path = Devices.NOTES, more = Devices.stamp("b"))
    }
    its.busy(on = false)
    sync(all, B)
    expect(its.asks().isEmpty() && all.there(Devices.NOTES) == setOf("b")) {
      "what you write on them goes up, without a question"
    }
    all.clear()
  }

  /** The class moved: they go from every device, but not with something on them. */
  private fun notesGo() {
    val all = devices(A, B)
    val its = all[B]
    all.cloud.put(path = Devices.NOTES, text = Cloud.pages)
    syncAll(all)
    its.write(path = Devices.NOTES, more = Devices.stamp("b"))
    its.busy(on = false)
    all.cloud.remove(Devices.NOTES)
    syncAll(all)
    expect(Devices.NOTES !in all[A].files()) {
      "empty ones that are gone in OneDrive go here too"
    }
    expect(its.has(Devices.NOTES) == setOf("b") && its.asks().size == 1) {
      "written on meanwhile: you're asked, and they stay"
    }
    all.clear()
  }
}
