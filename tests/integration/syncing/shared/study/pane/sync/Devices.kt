package study.pane.sync

import java.io.File
import java.net.URL
import java.net.URLClassLoader
import java.nio.file.Files
import java.nio.file.Path
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/** What a device's disk keeps besides files: each name's own settings. */
internal typealias Disk = MutableMap<String, MutableMap<String, Any>>

/**
 * Three devices and OneDrive, with what you do on them. The checks are made with these.
 *
 * isStepped: whether each step of the app is told (Cloud.stepped).
 */
internal open class Devices(private val name: String, private val isStepped: Boolean = false) {
  /** OneDrive. */
  val cloud: Cloud = Cloud()

  /** Everything that happened, for when something goes wrong. */
  val story: MutableList<String> = Collections.synchronizedList(mutableListOf())

  /** Every stroke. */
  val written: MutableSet<String> = Collections.synchronizedSet(sortedSetOf())

  /** Where their files are. */
  val folder: Path = Files.createTempDirectory("sync.$name.")

  /**
   * Counts the newer copies that took the place of an open wksht.
   *
   * With no lock: the device that says so has one of its own then, which a write may wait for.
   */
  private val swaps = AtomicInteger()

  /** How many there were. */
  val taken: Int
    get() = swaps.get()

  /**
   * What's in the wksht that's open on each.
   *
   * Only its own writing may change that, and a newer copy that takes its place.
   */
  protected val opened: MutableMap<String, String> = ConcurrentHashMap()

  /** Those that sync now. */
  protected val busy: MutableSet<String> = ConcurrentHashMap.newKeySet()

  /** Found on one of the app's own threads, which keeps it to itself. */
  @Volatile protected var fault: Throwable? = null

  private val disks = mutableMapOf<String, Disk>()
  private val on = sortedMapOf<String, Device>()
  private var strokes = 0

  init {
    cloud.took = { who, text ->
      opened[who] = text
      swaps.incrementAndGet()
    }
  }

  /** Gives a device. */
  operator fun get(who: String): Device = synchronized(on) { on.getValue(who) }

  /** Starts the app on one. */
  fun start(who: String) {
    cloud.start(who)
    synchronized(on) {
      val disk = disks.getOrPut(who, ::mutableMapOf)
      on[who] = device(who, folder.resolve(who).toFile(), disk)
    }
  }

  private fun device(who: String, at: File, disk: Disk): Device {
    at.mkdirs()
    val urls = app.toTypedArray()
    val above = Devices::class.java.classLoader
    @Suppress("MissingUseCall") // its classes are used as long as the device is
    val loader = if (isStepped) Stepped(urls, above) else URLClassLoader(urls, above)
    val types = arrayOf(String::class.java, File::class.java, Map::class.java, Cloud::class.java)
    val phone = loader.loadClass("study.pane.sync.Phone").getConstructor(*types)
    return phone.newInstance(who, at.canonicalFile, disk, cloud) as Device
  }

  /** Has one sync, sees that nothing went wrong, and gives what it said. */
  fun sync(who: String): String {
    val device = this[who]
    busy += who
    val said =
      try {
        device.sync()
      } finally {
        busy -= who
      }
    fault?.let { throw AssertionError(it.message, it) }
    story += if (said.isEmpty()) "$who synced" else "$who synced: $said"
    if (cloud.isDead(who)) {
      opened -= who
      start(who)
    } else {
      whole(who, device)
    }
    return said
  }

  /** Sees that what a device says and has is so. */
  private fun whole(who: String, device: Device) {
    val has = device.files()
    val current = device.current
    expect(current == null || opened[who] == has[current]) {
      "$who: the open wksht was changed under the pen"
    }
    if (device.waiting() > 0) return
    expect(device.unsaved().isEmpty()) {
      "$who says nothing waits, and ${device.unsaved().keys} still can't be saved"
    }
    val never = has.filterKeys { device.isYours(it) }.values.flatMap(::strokes) - cloud.ever
    expect(never.isEmpty()) { "$who says all of it is in OneDrive, and $never never was" }
  }

  /** Writes a new stroke on a wksht. Fails: its first save doesn't work, and the next one does. */
  @Synchronized
  fun write(who: String, path: String, fails: Boolean = false) {
    val stroke = "${who.substringAfter('.')}x${++strokes}"
    written += stroke
    val device = this[who]
    val more = stamp(stroke)
    device.undisturbed {
      device.write(path, more, fails)
      if (path == device.current) opened[who] = opened[who].orEmpty() + more
    }
    story += "$who writes $stroke on $path${if (fails) ", saved at the second try" else ""}"
  }

  /** Writes a new stroke on a wksht, whose save fails. Then the app is ended, and started again. */
  @Synchronized
  fun writeAndEnd(who: String, path: String) {
    val stroke = "${who.substringAfter('.')}x${++strokes}"
    written += stroke
    this[who].writeUnsaved(path, stamp(stroke))
    opened -= who
    start(who)
    story += "$who writes $stroke on $path, which can't be saved, and is ended"
  }

  /**
   * Opens a wksht, or closes the one that's open.
   *
   * What's in it is noted before a sync can put a newer copy in its place, which notes that itself.
   */
  @Synchronized
  fun open(who: String, path: String?) {
    val device = this[who]
    device.undisturbed {
      device.open(path)
      if (path != null) {
        val has = device.files()[path]
        if (has == null) device.open(null) else opened[who] = has
      }
    }
    story += "$who has open: ${device.current ?: "nothing"}"
  }

  /** Takes their files away. */
  fun clear() {
    folder.toFile().deleteRecursively().also { expect(it) { "$name: its files are still there" } }
  }

  companion object {
    /** A class's notes. */
    const val NOTES: String =
      "test.999/product/notes/lec/2027.01.19/test.999.lec.2027.01.19.notes.pdf"

    /** A course. */
    const val COURSE: String = "test.999"

    /** Their names. */
    val NAMES: List<String> = listOf("sm.x910", "sm.s928u", "sm.x200")

    /** The app's classes. */
    @Volatile var app: List<URL> = emptyList()

    /** Gives what a stroke is in a file. */
    fun stamp(stroke: String): String = "\n/Stamp $stroke"

    /** Gives the place of one of the wkshts. */
    fun wksht(n: Int): String = "test.999/product/wkshts/lec/ch.0$n/a.wksht.pdf"

    /** Gives the place of what one of them did in that course. */
    fun progress(who: String): String = "study.pane/cloud.sync/progress/devices/$who/$COURSE.json"

    /** Says whether you write it. */
    fun Device.isYours(path: String): Boolean = kind(path) == "up"
  }
}
