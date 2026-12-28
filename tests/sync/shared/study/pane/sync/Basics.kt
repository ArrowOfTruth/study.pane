package study.pane.sync

import java.nio.file.Path
import kotlin.io.path.writeBytes
import kotlin.random.Random

/** The rules by themselves: every way the three versions of a file can be the same or not. */
internal object Basics {
  private const val COURSE = "test.999"
  private const val PROGRESS = "study.pane/cloud.sync/progress/devices"
  private const val NEVER = "never"
  private val SURE = setOf("DOWN", "DROP", "FORGET", "SAME")

  // The first is the same as in tests/unit/notes.js: the computer's pages and the app's have to be
  // the same, to the letter
  private const val HEAD = "Tue, January 19, 2027      TEST 999 LEC"
  private const val PAGES = "v6dtvnZCtViFJs+SgO4r45UQiVQ="

  private val KINDS =
    mapOf(
      "$COURSE/product/wkshts/lec/ch.01/a.wksht.pdf" to "up",
      "$COURSE/product/notes/lec/2027.01.19/a.notes.pdf" to "up",
      "$COURSE/product/notes/lec/2027.01.19/a.notes.md" to NEVER, // the computer's
      "$COURSE/product/wksht.answers/lec/ch.01/a.wksht.answers.pdf" to "",
      "$COURSE/product/maps/lec/ch.01/a.html" to "",
      "$COURSE/source/reading/hale/chapters/ch.01.a.pdf" to "books",
      "$COURSE/source/reading/hale/original.pdf" to NEVER,
      "$COURSE/_untracked/source/vids/lec/ch.01/a.mkv" to "vids",
      "$COURSE/agent/lec/ch.01/readme.md" to NEVER,
      "$PROGRESS/${Devices.NAMES[0]}/$COURSE.json" to "up",
      "$PROGRESS/this.pc/$COURSE.json" to "",
      "study.pane/readme.md" to NEVER,
    )

  /** The three versions of a file, and whose it is. */
  private data class Case(
    val here: String?,
    val base: String?,
    val there: String?,
    val isYours: Boolean,
    val isOwn: Boolean,
  ) {
    val isNewHere = here != null && here != base && here != there
    val isNewThere = there != null && there != base && there != here
  }

  /** Goes through all of them. */
  fun check() {
    val all = Devices("rules")
    val who = Devices.NAMES[0]
    all.start(who)
    val device = all[who]
    decisions(device)
    pages(device, all.folder.resolve("blank"))
    for ((path, kind) in KINDS) {
      expect(device.kind(path) == kind) { "$path: ${device.kind(path)}, and not $kind" }
    }
    hashes(device, all.folder.resolve("hash"))
    all.clear()
  }

  private fun decisions(device: Device) {
    val versions = listOf(null, "A", "B", "C")
    for (here in versions) {
      for (there in versions) {
        for (base in versions + "?") {
          for ((isYours, isOwn) in listOf(false to false, true to false, true to true)) {
            decision(
              device,
              Case(here = here, base = base, there = there, isYours = isYours, isOwn = isOwn),
            )
          }
        }
      }
    }
  }

  private fun decision(device: Device, its: Case) {
    val act =
      device.decide(
        here = its.here,
        base = its.base,
        there = its.there,
        yours = its.isYours,
        own = its.isOwn,
      )
    val isAsked = its.isYours && !its.isOwn
    val isSame = its.here != null && its.here == its.there
    val isOnlyHere = its.isNewHere && its.there != null && its.there == its.base
    val wrong =
      when {
        its.isYours && its.isNewHere && act in SURE -> "your writing would be lost"
        !its.isOwn && its.isNewThere && its.here != null && act == "UP" ->
          "the other one would be lost"
        isAsked && its.isNewHere && its.isNewThere && act != "ASK" -> "it has to ask"
        isAsked && isOnlyHere && act != "UP" -> "the tablet's newer one wins"
        !its.isYours && act in setOf("UP", "ASK") -> "that never goes up"
        isSame && act != "SAME" -> "they are the same"
        its.here == null && its.there != null && act != "DOWN" -> "it has to come"
        else -> null
      }
    expect(wrong == null) { "${wrong.orEmpty()}: $act for $its" }
  }

  private fun pages(device: Device, file: Path) {
    val blank = device.blank(HEAD)
    val hash = Cloud.hash(blank)
    expect(hash == PAGES) { "the notes' pages aren't the same as the computer's: $hash" }
    file.writeBytes(blank)
    expect(device.empty(file.toFile())) { "nothing is written on empty pages" }
    file.writeBytes(blank + Devices.stamp("a").toByteArray())
    expect(!device.empty(file.toFile())) { "and one stroke more is something" }
    file.writeBytes(device.blank("""a (b) \ c"""))
    expect(device.empty(file.toFile())) { "whatever the course is called" }
    Cloud.pages = blank.toString(Charsets.ISO_8859_1)
  }

  private fun hashes(device: Device, file: Path) {
    val random = Random(1)
    for (size in listOf(0, 1, 19, 20, 159, 160, 161, 4096, 65_536, 200_001)) {
      val content = random.nextBytes(size)
      file.writeBytes(content)
      expect(device.hash(file.toFile()) == Cloud.hash(content)) {
        "the check value of $size bytes"
      }
    }
  }
}
