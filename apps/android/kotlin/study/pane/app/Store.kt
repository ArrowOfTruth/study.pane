package study.pane.app

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import android.os.Looper
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.util.Log
import android.webkit.MimeTypeMap
import androidx.annotation.WorkerThread
import androidx.core.content.edit
import java.io.File
import java.io.IOException
import java.nio.channels.FileChannel
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.nio.file.StandardOpenOption
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/**
 * The folder with everything the app shows, which Sync keeps the same as OneDrive.
 *
 * It finds a file in it, and never reaches outside it.
 */
internal object Store {
  // Only cloud.sync: study.pane/tablet/ and study.pane/progress/ are from before 2026.12.22, and
  // what they show can be out of date

  /** The list from the computer, which the main screen's page shows. */
  const val SNAPSHOT: String = "study.pane/cloud.sync/tablet/snapshot.json"

  /** Each device's own progress. */
  const val MINE: String = "study.pane/cloud.sync/progress/devices/"

  /** The flashcards. */
  const val CARDS: String = "study.pane/cloud.sync/tablet/cards/"
  private const val OFFICE = "application/vnd.openxmlformats-officedocument"
  private const val WKSHT = ".wksht.pdf"
  private const val LENT = "lent/"
  private const val KEPT = "kept/"
  private const val VIDS = "vids"
  private val WRITINGS = listOf("/Stamp", "/Highlight", "/Ink", "/FreeText")
  private val COURSE = Regex("[a-z0-9]+(\\.[a-z0-9]+)*")
  private val TIME = DateTimeFormatter.ofPattern("yyyy.MM.dd.HH.mm", Locale.ROOT)

  /** Held by whoever puts a file of yours in its place, or needs one to stay as it is. */
  val lock: Any = Any()

  /** Held while progress is written, so that the newest is the last one there. Before lock. */
  private val keeping = Any()

  private fun saved(context: Context, name: String): SharedPreferences =
    context.getSharedPreferences(name, Context.MODE_PRIVATE)

  /** Gives the app's own folder, where no other app can reach. */
  fun here(context: Context): File {
    val folder = File(context.filesDir, "onedrive")
    folder.mkdirs()
    return try {
      folder.canonicalFile
    } catch (_: IOException) {
      folder
    }
  }

  /**
   * Says whether the app's folder has had everything once.
   *
   * Until then nothing is shown from it or written in it, so nothing half there counts as yours.
   */
  fun ready(context: Context): Boolean = saved(context, "sync").getBoolean("moved", false)

  /** Hears that it has everything now. */
  fun begin(context: Context) {
    saved(context, "sync").edit(commit = true) {
      putBoolean("moved", true)
    }
  }

  /** Gives the folder, once it's ready. */
  fun root(context: Context): File? = if (ready(context)) here(context) else null

  /**
   * Says whether something is written on a wksht.
   *
   * The builder's PDFs and the app's own saves name what's in them in plain letters. An erased
   * stroke can stay behind in a file with nothing pointing to it, and that doesn't count. Whatever
   * can't be told counts as written on.
   */
  fun written(file: File): Boolean {
    val text = file.readText(Charsets.ISO_8859_1)
    if ("/ObjStm" in text) return true
    // The parts of the file something points to: "30 0 R"
    val used by lazy { places(text, " 0 R").mapTo(HashSet()) { end -> number(text, end) } }
    return WRITINGS.any { mark ->
      places(text, mark).any { at ->
        val its = text.lastIndexOf(" 0 obj", at)
        its < 0 || number(text, its) in used
      }
    }
  }

  private fun places(text: String, what: String): Sequence<Int> =
    generateSequence(text.indexOf(what)) { at -> text.indexOf(what, at + 1) }.takeWhile { it >= 0 }

  /** Gives the number that ends here. */
  private fun number(text: String, end: Int): String {
    var from = end
    while (from > 0 && text[from - 1].isDigit()) from--
    return text.substring(startIndex = from, endIndex = end)
  }

  /** Gives a file in the folder, or nothing when it isn't there or the path leads out of it. */
  fun file(context: Context, path: String?): File? {
    if (path.isNullOrEmpty()) return null
    val folder =
      when {
        path.startsWith(LENT) -> File(context.cacheDir, "lent") // fetched to open it (Lent)
        path.startsWith(KEPT) -> Kept.dir(context) // replaced, and kept a while
        path == Update.OURS -> context.filesDir // a newer version of this app
        else -> root(context)
      } ?: return null
    return try {
      val file = File(folder, path.removePrefix(LENT).removePrefix(KEPT)).canonicalFile
      file.takeIf { it.isFile && it.path.startsWith(folder.canonicalPath + File.separator) }
    } catch (_: IOException) {
      null
    }
  }

  // ---- this device's own progress: the only files the app writes

  /**
   * Gives this device's name there, after its model: SM-X910 is sm.x910.
   *
   * The computers name theirs the same way.
   */
  fun device(): String =
    Build.MODEL.lowercase(Locale.ROOT).replace(Regex("[^a-z0-9]+"), ".").trim('.').ifEmpty {
      "android"
    }

  private fun mineFile(context: Context, course: String): File {
    val root = root(context)
    if (root == null || !course.matches(COURSE)) throw IOException("no place for $course")
    val folder = File(root, MINE + device())
    if (!folder.isDirectory && !folder.mkdirs()) throw IOException("can't make $folder")
    return File(folder, "$course.json")
  }

  /**
   * Gives this device's own progress in a course.
   *
   * It fails when that's damaged: OneDrive's comes in its place first (Pass), and what's marked
   * meanwhile waits (Yours). Else one mark would take the place of all of them.
   */
  fun mine(context: Context, course: String): String {
    val file = mineFile(context, course)
    return if (file.exists()) Damage.text(file) else ""
  }

  /** Says whether this device's own progress in a course is there, and is damaged. */
  fun isDamaged(context: Context, course: String): Boolean =
    try {
      val file = mineFile(context, course)
      file.exists() && Damage.of(file, file.path) != null
    } catch (_: IOException) {
      false
    }

  /** Keeps it: written beside it first, then moved in whole, so there is never half a file. */
  @WorkerThread
  fun keep(context: Context, course: String, text: String) {
    synchronized(keeping) {
      mineFile(context, course) // it fails before anything is written
      val part = File(here(context), "study.pane/$course.tmp")
      try {
        part.writeText(text)
        settle(part)
        val to = mineFile(context, course)
        synchronized(lock) { put(from = part, to = to) }
        to.parentFile?.let(::settleNames)
      } finally {
        part.delete()
      }
    }
  }

  /** Keeps it, and has it go to OneDrive. */
  fun save(context: Context, course: String, text: String) {
    keep(context, course, text)
    Sync.changed(context, "$MINE${device()}/$course.json")
  }

  /**
   * Waits until the disk has all of a file that was just written.
   *
   * Only then can it go to its place (put). Without that, a tablet that crashes soon after can have
   * an empty file there, or one with nothing but zeros, and neither the old one nor the new one.
   *
   * It takes a few ms, and far longer while the disk has much to do. So it's never on the main
   * thread, and never while a lock is held that the main thread takes: Store.lock, Known, Update.
   * The tests refuse one that is (tests/helpers/tablet.py).
   */
  @WorkerThread
  fun settle(file: File) {
    if (Looper.myLooper() == Looper.getMainLooper()) {
      Log.e("pane", "the screen waits for the disk", IOException(file.name))
    }
    FileChannel.open(file.toPath(), StandardOpenOption.WRITE).use { it.force(true) }
  }

  /**
   * Waits until the disk also has the names of a folder's files, once one was moved there.
   *
   * On f2fs, the kind of disk that most tablets and phones have, that takes up to a minute by
   * itself. A crash until then leaves what was there before, though what's new was called saved. So
   * it's for what you made yourself. It's as slow as settle, and never where that can't be either.
   */
  @WorkerThread
  fun settleNames(folder: File) {
    if (Looper.myLooper() == Looper.getMainLooper()) {
      Log.e("pane", "the screen waits for the disk", IOException(folder.name))
    }
    try {
      val names = Os.open(folder.path, OsConstants.O_RDONLY, 0)
      try {
        Os.fsync(names)
      } finally {
        Os.close(names)
      }
    } catch (e: ErrnoException) {
      throw IOException("the disk didn't take it", e)
    }
  }

  /**
   * Moves a file to its place whole, over the one that's there.
   *
   * What was only just written is waited for before (settle).
   */
  fun put(from: File, to: File) {
    Files.move(
      from.toPath(),
      to.toPath(),
      StandardCopyOption.REPLACE_EXISTING,
      StandardCopyOption.ATOMIC_MOVE,
    )
  }

  /**
   * Puts a new file in the folder, never over one that's there: then it gets a number.
   *
   * It gives the place it got. No sync takes its folder away before the file is in it. The disk has
   * all of it already (settle), and once this is over its name too.
   */
  fun add(context: Context, from: File, path: String): String {
    val root = checkNotNull(root(context))
    val to =
      synchronized(lock) {
        File(root, free(root, path)).also { place ->
          place.makeFolder()
          put(from, place)
        }
      }
    to.parentFile?.let(::settleNames)
    return to.relativeTo(root).invariantSeparatorsPath
  }

  /** Gives a path that isn't there yet: with a number, if need be. */
  private fun free(root: File, path: String): String {
    val name = path.substringAfterLast('/')
    val dot = name.lastIndexOf('.')
    val type = if (dot > 0) name.drop(dot) else ""
    return generateSequence(1) { it + 1 }
      .map { if (it == 1) path else "${path.removeSuffix(type)} $it$type" }
      .first { !File(root, it).exists() }
  }

  // ---- what's yours, from every device (apps/shared/rules/yours.ts)

  /** Gives every device's files that end in this: ".cards.json". */
  private fun all(context: Context, end: String): List<File> =
    root(context)
      ?.let { File(it, MINE).listFiles(File::isDirectory) }
      .orEmpty()
      .asSequence()
      .flatMap { folder ->
        folder.listFiles { _, name -> name.endsWith(end) }.orEmpty().asSequence()
      }
      .sorted()
      .toList()

  /**
   * Gives one kind of what's yours in a course, from every device: [{ device, text }].
   *
   * One that can't be read has no text.
   */
  fun files(context: Context, course: String, ext: String): String {
    val out = JSONArray()
    for (file in all(context, "$ext.json")) {
      if (file.name == "$course$ext.json") {
        val text =
          try {
            text(file)
          } catch (_: IOException) {
            ""
          }
        out.put(JSONObject().put("device", file.parentFile?.name).put("text", text))
      }
    }
    return out.toString()
  }

  /** Gives something that changes when any of those does. */
  fun stampOf(context: Context, ext: String): String =
    all(context, "$ext.json").joinToString(separator = "") { file ->
      "${file.parentFile?.name.orEmpty()}${file.name}${file.lastModified()},${file.length()} "
    }

  /** Gives something that changes when the list of flashcards does. */
  fun cardStamp(context: Context): String {
    val list = file(context, CARDS + "cards.json") ?: return ""
    return "${list.lastModified()},${list.length()}"
  }

  /**
   * Gives a place beside a wksht for another copy of it.
   *
   * It has this device's name and the time, so it never takes the place of one.
   */
  fun beside(file: File): File {
    val time = LocalDateTime.now().format(TIME)
    val end = if (file.name.endsWith(Note.END)) Note.END else WKSHT
    val name = "${file.name.removeSuffix(end)}.${device()}.$time"
    return generateSequence(1) { it + 1 }
      .map { if (it == 1) name else "$name.${it.toString().padStart(2, '0')}" }
      .map { File(file.parentFile, it + end) }
      .first { !it.exists() }
  }

  /** Reads a file. */
  fun text(file: File): String = file.readText()

  /** Gives the first wksht there is, for the pen test. */
  fun anyWksht(context: Context): File? =
    root(context)
      ?.listFiles()
      .orEmpty()
      .asSequence()
      .sorted()
      .map { File(it, "product/wkshts") }
      .firstNotNullOfOrNull { folder ->
        folder.walk().filter { it.isFile && writable(it.path) }.minOrNull()
      }

  /**
   * Gives the place of a wksht's answers.
   *
   * They're in product/wksht.answers/lec/ch.18/x.wksht.answers.pdf for
   * product/wkshts/lec/ch.18/x.wksht.pdf.
   */
  fun answersOf(wksht: String): String =
    wksht
      .replace(oldValue = "/product/wkshts/", newValue = "/product/wksht.answers/")
      .replace(Regex("\\.pdf$"), ".answers.pdf")

  // ---- what was marked done on the wksht screen, until the main screen's page has written it down
  // (apps/android/page/tablet.ts)

  private fun marks(context: Context) = saved(context, "marks")

  /** Marks something done, or not. */
  fun mark(context: Context, key: String, done: Boolean) {
    val mark = "${if (done) 1 else 0} ${System.currentTimeMillis()}"
    marks(context).edit(commit = true) {
      putString(key, mark)
    }
  }

  /** Gives what's not written down yet. */
  fun waiting(context: Context): String = JSONObject(marks(context).all).toString()

  /** Hears that it was written down, as it was. */
  fun marked(context: Context, key: String, was: String) {
    written(marks(context), key, was)
  }

  private fun written(saved: SharedPreferences, key: String, was: String) {
    if (saved.getString(key, null) == was) {
      saved.edit(commit = true) {
        remove(key)
      }
    }
  }

  // ---- how far you got in a vid here, the same way: how much was played, and where it stopped

  private fun spots(context: Context) = saved(context, "spots")

  /** Keeps how far you got in a vid. */
  fun spot(context: Context, key: String, what: String) {
    spots(context).edit(commit = true) {
      putString(key, what)
    }
  }

  /** Gives how far you got in a vid, if that's not written down yet. */
  fun spot(context: Context, key: String): String = spots(context).text(key)

  /** Gives all of that. */
  fun spotted(context: Context): String = JSONObject(spots(context).all).toString()

  /** Hears that it was written down, as it was. */
  fun spotted(context: Context, key: String, was: String) {
    written(spots(context), key, was)
  }

  /**
   * Keeps the vids of the main screen's list, by the page's own rules: {key: {file, title, at}}.
   */
  fun vids(context: Context, all: String) {
    saved(context, VIDS).edit(commit = true) {
      putString("all", all)
    }
  }

  /** Gives one of them. */
  fun vid(context: Context, key: String?): JSONObject? =
    try {
      key?.let(JSONObject(saved(context, VIDS).getString("all", null) ?: "{}")::optJSONObject)
    } catch (_: JSONException) {
      null
    }

  /** Says whether you write on it: on wkshts and notes, and on nothing else here. */
  fun writable(path: String): Boolean = path.endsWith(WKSHT) || Note.isNote(path)

  /** Gives what kind of file it is, for other apps. */
  fun type(path: String): String =
    when (val end = path.substringAfterLast('.').lowercase(Locale.ROOT)) {
      "pdf" -> "application/pdf"
      "docx" -> "$OFFICE.wordprocessingml.document"
      "pptx" -> "$OFFICE.presentationml.presentation"
      "apk" -> "application/vnd.android.package-archive"
      else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(end) ?: "application/octet-stream"
    }
}
