package study.pane.sync

import android.content.Context
import android.os.Build
import android.util.Log
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.nio.file.NoSuchFileException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import study.pane.app.Asks
import study.pane.app.Drive
import study.pane.app.Hash
import study.pane.app.Kept
import study.pane.app.Note
import study.pane.app.Paper
import study.pane.app.Rules
import study.pane.app.Sample
import study.pane.app.Store
import study.pane.app.Sync
import study.pane.app.Unsaved
import study.pane.app.WkshtActivity
import study.pane.app.makeFolder

/** The app on one device, as the test reaches it. */
internal class Phone(name: String, folder: File, disk: Disk, cloud: Cloud) : Device {
  private val context = Context(folder, disk)

  /** Whether what's written beside its place is gone before it's moved there. */
  private var isCut = false

  override val current: String?
    get() = WkshtActivity.open()

  init {
    Build.MODEL = name
    Drive.cloud = cloud
    Drive.me = name
  }

  override fun sync(): String {
    val over = CountDownLatch(1)
    Sync.job(context, over::countDown)
    var count = 0
    while (!over.await(WAIT, TimeUnit.MILLISECONDS)) {
      if (Drive.cloud.isDead(Drive.me)) return "it was ended" // by Android, in the middle
      expect(++count < LONGEST) { "${Drive.me} never ended a sync:\n${stuck()}" }
    }
    Log.wrong?.let { throw AssertionError("a fault in the app", it) }
    return Sync.trouble(context)
  }

  /** Says where every thread is that waits for another one. */
  private fun stuck(): String =
    Thread.getAllStackTraces()
      .filterKeys { it.state == Thread.State.BLOCKED }
      .map { (thread, at) -> "${thread.name}: ${at.take(DEEP).joinToString(" < ")}" }
      .joinToString("\n")

  /** Opened, written on, saved, and closed again if it wasn't open, as the wksht screen does it. */
  override fun write(path: String, more: String, fails: Boolean) {
    val isAtWork = WkshtActivity.isBusy
    val isOpen =
      synchronized(Store.lock) {
        WkshtActivity.isBusy = true
        path == WkshtActivity.open()
      }
    var isSaved = false
    try {
      if (!isOpen) open(path)
      val paper = checkNotNull(WkshtActivity.paper)
      val aside =
        synchronized(Store.lock) {
          if (fails) fail(paper, more)
          saved(paper, more)
        }
      expect(aside == null) { "what was written on $path went to ${aside.orEmpty()}" }
      quietly { Sync.changed(context, paper.path) }
      isSaved = true
    } finally {
      if (!isOpen) open(null)
      if (!isOpen || !isSaved) busy(isAtWork)
    }
  }

  /**
   * Saves, and tries it again when it fails, as the app does after a pause.
   *
   * On Windows its virus scanner can hold the file, and then nothing can take its place. Until it's
   * saved no sync puts another one there: the app doesn't let it while writing is unsaved.
   */
  private fun saved(paper: Paper, more: String, tries: Int = TRIES): String? =
    synchronized(Store.lock) {
      try {
        save(paper, more)
      } catch (e: IOException) {
        expect(tries > 1 && isHeld(e)) {
          "what was written on ${paper.path.orEmpty()} wasn't saved: $e"
        }
        pause()
        saved(paper, more, tries - 1)
      }
    }

  /**
   * Has one save fail, as on a full disk.
   *
   * On notes that have no file yet something is in the way of their folder, so it fails at the very
   * end. On all others what was written is gone before it's moved.
   */
  private fun fail(paper: Paper, more: String) {
    val folder = checkNotNull(File(Store.here(context), paper.path.orEmpty()).parentFile)
    val isFirst = paper.isFresh && (folder.delete() || !folder.exists())
    if (isFirst) {
      folder.makeFolder()
      expect(folder.createNewFile()) { "nothing is in the way of $folder" }
    }
    isCut = !isFirst
    val wrong = runCatching { save(paper, more) }.exceptionOrNull()
    isCut = false
    expect(wrong is IOException) {
      "a save that has to fail didn't, or in another way: ${wrong ?: "it worked"}"
    }
    if (isFirst) expect(isGone(folder)) { "something stays in the way of $folder" }
  }

  /**
   * Saves once, and leaves nothing beside it.
   *
   * Within: what goes on around the last step, once all of it is written.
   */
  private fun save(
    paper: Paper,
    more: String,
    within: (() -> String?) -> String? = { it() },
  ): String? {
    val part = paper.beside(copy = false)
    part.parentFile?.mkdirs()
    try {
      part.writeText(paper.file.readText(Charsets.ISO_8859_1) + more, Charsets.ISO_8859_1)
      return within { paper.keep(part) }
    } finally {
      part.delete()
    }
  }

  /** The folder it goes in is away for that moment, and something is where it was. */
  override fun writeUnsaved(path: String, more: String) {
    synchronized(Store.lock) {
      if (path != current) open(path)
      val paper = checkNotNull(WkshtActivity.paper)
      val folder = checkNotNull(File(Store.here(context), paper.path.orEmpty()).parentFile)
      val aside = File("${folder.path}.aside")
      val wrong = runCatching {
        save(paper, more) { keeps ->
          val isThere = folder.exists()
          if (isThere) expect(isMoved(folder, to = aside)) { "$folder can't be moved" }
          folder.makeFolder()
          expect(folder.createNewFile()) { "nothing is in the way of $folder" }
          try {
            keeps()
          } finally {
            expect(isGone(folder)) { "something stays in the way of $folder" }
            if (isThere) expect(isMoved(aside, to = folder)) { "$folder can't be moved back" }
          }
        }
      }
        .exceptionOrNull()
      expect(wrong is IOException && path in Asks.waiting(context)) {
        "it has to fail, and to wait: ${wrong ?: "it worked"}"
      }
    }
  }

  override fun undisturbed(does: () -> Unit) {
    synchronized(Store.lock) { does() }
  }

  override fun busy(on: Boolean) {
    WkshtActivity.isBusy = on
  }

  override fun progress(course: String, text: String) {
    quietly { Store.save(context, course, text) }
  }

  /** Does this without a sync that starts by itself. */
  private fun <T> quietly(does: () -> T): T {
    val isAlready = Drive.isOut
    Drive.isOut = true
    try {
      return does()
    } finally {
      Drive.isOut = isAlready
    }
  }

  override fun open(path: String?) {
    WkshtActivity.again = ::again
    synchronized(Store.lock) {
      val was = WkshtActivity.paper
      val saved = if (path == null) emptySet() else Unsaved.settle(context, path)
      WkshtActivity.paper = path?.let(::paper)
      was?.close()
      quietly { for (its in saved) Sync.changed(context, its) }
    }
  }

  private fun paper(path: String): Paper {
    val file = Store.file(context, path) ?: fresh(path)
    val isFresh = file.parentFile == context.cacheDir
    return Paper(context = context, file = file, path = path, isFresh = isFresh) { its ->
      if (isCut) its.delete()
      1
    }
  }

  /** Makes notes that aren't there yet. */
  private fun fresh(path: String): File {
    val file = File(context.cacheDir, path.substringAfterLast('/'))
    file.writeText(Cloud.pages, Charsets.ISO_8859_1)
    return file
  }

  private fun again() {
    open(current)
    val file = File(Store.here(context), current.orEmpty())
    Drive.cloud.took(Drive.me, file.readText(Charsets.ISO_8859_1))
  }

  override fun asks(): Map<String, Device.Question> {
    val all = Asks.all(context)
    return all
      .keys()
      .asSequence()
      .associateWith { checkNotNull(all.optJSONObject(it)) }
      .filterValues { !it.has("pick") }
      .mapValues { (_, its) ->
        Device.Question(here = its.optString("here"), there = its.optString("there"))
      }
  }

  override fun answer(path: String, pick: String, question: Device.Question): Boolean = quietly {
    Sync.answer(
      context = context,
      path = path,
      pick = pick,
      here = question.here,
      there = question.there,
    )
  }

  override fun waiting(): Int = Asks.waiting(context).size

  override fun files(): Map<String, String> = inside(Store.here(context))

  override fun kept(): Map<String, String> = inside(Kept.dir(context))

  override fun unsaved(): Map<String, String> = inside(File(context.filesDir, "unsaved"))

  override fun blank(head: String): ByteArray = Note.blank(head)

  override fun empty(file: File): Boolean = Note.empty(file)

  override fun hash(file: File): String = Hash.of(file)

  override fun decide(
    here: String?,
    base: String?,
    there: String?,
    yours: Boolean,
    own: Boolean,
  ): String = Rules.decide(here = here, base = base, there = there, yours = yours, own = own).name

  override fun kind(path: String): String {
    val kind = Rules.kind(path)
    return if (Rules.yours(path)) "up" else kind ?: "never"
  }

  override fun sample(file: File) {
    Sample.does(file)
  }

  private companion object {
    /** In ms. */
    const val WAIT = 20L
    const val LONGEST = 3000

    /** How much of where a thread is gets said. */
    const val DEEP = 8

    /** How often a save is tried, and how long after the one before, in ms. */
    const val TRIES = 6
    const val PAUSE = 100L

    /** What Windows says about a file that another program holds. */
    val HELD = listOf("AccessDenied", "Access is denied", "another process")

    /** Says whether that's what went wrong. */
    fun isHeld(wrong: IOException): Boolean =
      File.separatorChar == '\\' && HELD.any { it in "$wrong" }

    /** Takes a file away, and says whether it's gone. */
    fun isGone(file: File): Boolean = isDone(file::delete)

    /** Gives a folder another name, and says whether it has it. */
    fun isMoved(folder: File, to: File): Boolean = isDone { folder.renameTo(to) }

    /** Tries this a few times: on Windows another program can hold a file. */
    private fun isDone(does: () -> Boolean): Boolean {
      repeat(TRIES) {
        if (does()) return true
        pause()
      }
      return false
    }

    /** Waits a little, also on a thread that the app has just told to end. */
    fun pause() {
      val until = System.currentTimeMillis() + PAUSE
      while (System.currentTimeMillis() < until) Thread.yield()
    }

    /** Gives every file in a folder. A save ends while they're listed: then it looks again. */
    fun inside(folder: File): Map<String, String> {
      repeat(5) {
        try {
          return read(folder)
        } catch (_: NoSuchFileException) {
          Thread.yield()
        } catch (_: FileNotFoundException) {
          Thread.yield()
        }
      }
      return read(folder)
    }

    private fun read(folder: File): Map<String, String> =
      folder
        .walk()
        .filter { it.isFile && it.extension != "tmp" } // not a save that's under way
        .associate {
          it.relativeTo(folder).invariantSeparatorsPath to it.readText(Charsets.ISO_8859_1)
        }
  }
}
