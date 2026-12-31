package study.pane.app

import android.content.Context
import android.util.Log
import java.io.File
import java.io.IOException
import java.io.UncheckedIOException
import java.nio.file.Files
import java.nio.file.NoSuchFileException
import java.util.TreeSet
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.streams.asSequence
import org.json.JSONObject

/**
 * One time through: it makes the app's own folder (Store.here) and OneDrive the same.
 *
 * It does that as far as it can. What it can't do, it says, and the next one tries again.
 */
internal class Pass(private val context: Context) {
  /** What there is to do. For what comes down: what's here now, which is all it may replace. */
  private class Work {
    val up = mutableListOf<String>()
    val down = sortedMapOf<String, String?>()

    /** What only comes if you want it. */
    val extra = sortedMapOf<String, String?>()
    val asks = mutableMapOf<String, JSONObject>()
  }

  /** What to do with a file, and what's here of it then. */
  private data class Choice(val act: Rules.Act, val here: String?)

  private val root = Store.here(context)
  private val isReady = Store.ready(context)
  private val known = Known(context)
  private val failed = TreeSet<String>()

  /** Where this device's takes the place of a changed one in OneDrive, because you said so. */
  private val chosen = mutableSetOf<String>()

  /** The questions there were before. */
  private val before = Asks.all(context)

  /** The places of what waited before. */
  private val waited = Asks.waiting(context)
  private var there: Map<String, Drive.Item> = emptyMap()

  /** Whether it should go again right away. */
  @Volatile private var isAgain = false

  /**
   * Whether it's ending, maybe because one file went wrong.
   *
   * Whatever else is still on its way stops too.
   */
  @Volatile private var isOver = false

  /**
   * Goes through. All: every folder in OneDrive is read. It says whether to go again right away.
   */
  fun go(all: Boolean): Boolean {
    val pool = Executors.newFixedThreadPool(AT_ONCE)
    try {
      return through(pool, all)
    } finally {
      isOver = true
      pool.shutdownNow()
      // or it would still be putting files here while the next one runs
      try {
        pool.awaitTermination(Patience.LONGEST.toLong(), TimeUnit.SECONDS)
      } catch (_: InterruptedException) {
        Thread.currentThread().interrupt()
      }
    }
  }

  private fun through(pool: ExecutorService, all: Boolean): Boolean {
    val now = System.currentTimeMillis()
    val isEvery = all || abs(now - known.full) > ALL
    there = find(pool, isEvery)
    if (isEvery) known.full = now
    known.write()
    Lent.tell(context, there)

    val work = Work()
    for (path in paths()) {
      if (Sync.isStopped) throw Patience.stopped()
      look(path, work)
    }
    known.write()
    // a choice made while this ran
    val newer = Asks.take(context, work.asks)
    if (newer.any { it != WkshtActivity.open() }) isAgain = true

    work.up.forEachIndexed { i, path -> // what you wrote goes first
      Sync.tell("Uploading: ${i + 1} of ${work.up.size}.")
      send(path)
      known.write()
    }
    val size = sizeOf(work.down)
    fits(size)
    fetch(pool = pool, down = work.down, size = size, isExtra = false)
    if (isReady) extra(pool, work.extra)
    empty(root)
    count()
    if (failed.isNotEmpty()) {
      val files = if (failed.size == 1) "file" else "files"
      throw IOException("${failed.size} $files couldn't be synced: ${failed.joinToString()}")
    }
    // everything is here, so what you make here counts from now on
    if (!isReady) Store.begin(context)
    return isAgain || !isReady
  }

  private fun find(pool: ExecutorService, isEvery: Boolean): Map<String, Drive.Item> {
    val all = Finder(context, known, pool).find(isEvery)
    if (all.isEmpty()) {
      val where = Sync.where(context)
      throw IOException("There was nothing in $where in your OneDrive, so nothing was changed.")
    }
    return all
  }

  /** Sees that there's room for this much. */
  private fun fits(size: Long) {
    if (Sync.free(context) < size + Sync.ROOM) {
      val what = "There isn't enough free space on this device for ${Sync.mb(size)}"
      throw IOException("$what from OneDrive.")
    }
  }

  private fun sizeOf(down: Map<String, String?>): Long = down.keys.sumOf { there[it]?.size ?: 0 }

  /**
   * Gives the place of every file there is, there or here, that you want.
   *
   * And of what waited: if there's nothing in it anymore, nothing waits.
   */
  private fun paths(): Set<String> {
    val all = (there.keys + waited).filterTo(sortedSetOf()) { isWanted(Rules.kind(it)) }
    for (path in files(root).keys) {
      val kind = Rules.kind(path)
      if (isWanted(kind)) {
        all.add(path)
      } else if (kind != null) { // not wanted anymore. It's still in OneDrive
        File(root, path).delete()
        known.forget(path)
      }
    }
    return all
  }

  private fun isWanted(kind: String?): Boolean =
    kind != null && (kind.isEmpty() || Sync.wants(context, kind))

  /** Sees what to do with a file. */
  private fun look(path: String, work: Work) {
    val item = there[path]
    if (item != null && item.hash.isEmpty()) {
      failed.add("$path (OneDrive gave no check value)")
      return
    }
    val isYours = isReady && Rules.yours(path)
    val here = here(path, isYours)
    if (Rules.own(path) && isOwnDamaged(path = path, here = here, item = item, work = work)) return
    val act =
      Rules.decide(
        here = here,
        base = known.base(path),
        there = item?.hash,
        yours = isYours,
        own = Rules.own(path),
      )
    if (isDamaged(path = path, act = act, here = here, work = work)) return
    if (act == Rules.Act.ASK && here != null) {
      // From here on the network can go away, or the app can end, at any moment
      Asks.waits(context, path, on = true)
      val choice = ask(path = path, here = here, item = item, work = work) ?: return
      does(path = path, act = choice.act, here = choice.here, work = work)
    } else {
      if (isYours && path in waited && act != Rules.Act.UP) rests(path, here)
      does(path = path, act = act, here = here, work = work)
    }
  }

  /**
   * Sees whether one of the two is damaged, before one takes the other's place.
   *
   * Then you choose, and it says that there's nothing more to do now. Only when there's a good one
   * to lose or to miss.
   */
  private fun isDamaged(path: String, act: Rules.Act, here: String?, work: Work): Boolean {
    val isAsked = act == Rules.Act.UP || act == Rules.Act.DOWN || act == Rules.Act.ASK
    if (!isAsked || here == null) return false
    val item = there[path]
    val fault = Damage.of(File(root, path), path)
    val damage =
      when {
        act == Rules.Act.DOWN && fault != null -> null
        fault == Damage.EMPTY || fault != null && !known.isOdd(path) -> Damage.HERE to fault
        fault != null || item == null || act == Rules.Act.UP -> null
        item.size == 0L -> Damage.THERE to Damage.EMPTY
        else -> damageThere(path, item)
      } ?: return false
    if (Rules.yours(path)) Asks.waits(context, path, on = true)
    val choice = ask(path = path, here = here, item = item, work = work, damage = damage)
    if (choice != null) does(path = path, act = choice.act, here = choice.here, work = work)
    return true
  }

  /**
   * Sees whether this device's own progress is damaged, and then there's nothing else to do now.
   *
   * It needs no choice: OneDrive's comes back by itself, and what's marked until then waits. If
   * OneDrive has none that can be read, it begins anew, and the first mark puts it there.
   */
  private fun isOwnDamaged(
    path: String,
    here: String?,
    item: Drive.Item?,
    work: Work,
  ): Boolean {
    if (here == null) return known.isOdd(path)
    if (Damage.of(File(root, path), path) == null) return false
    if (item == null || item.size == 0L || item.hash == here) {
      anew(path, here)
    } else {
      work.down[path] = here
    }
    return true
  }

  /** Gives what was wrong with OneDrive's as it came the last time, if it's still that one. */
  private fun damageThere(path: String, item: Drive.Item): Pair<String, String>? =
    before
      .optJSONObject(path)
      ?.takeIf { it.optString("there") == item.hash && it.optString(DAMAGED) == Damage.THERE }
      ?.let { Damage.THERE to it.optString(FAULT) }

  /** Takes away this device's own progress that can't be read: there's nothing better anywhere. */
  private fun anew(path: String, was: String) {
    synchronized(Store.lock) {
      if (isStill(path, was)) File(root, path).delete()
    }
    known.odd(path, Damage.UNREAD)
    Asks.waits(context, path, on = false)
  }

  /** Gives the check value of the file here, if there is one. */
  private fun here(path: String, isYours: Boolean): String? {
    val file = File(root, path)
    try {
      return if (file.isFile) known.hash(path, file) else null
    } catch (e: IOException) {
      if (isYours) Asks.waits(context, path, on = true)
      throw e
    }
  }

  /**
   * Hears that OneDrive has all that was written here, with this check value: it waits no longer.
   *
   * Unless it was written on since. A save has the lock too, so none comes in between the last look
   * and that. The file is read before it, and a save never waits for that.
   */
  private fun rests(path: String, was: String?) {
    val file = File(root, path)
    val seen = file.length() to file.lastModified()
    if (!isStill(path, was)) return
    synchronized(Store.lock) {
      if (file.length() to file.lastModified() == seen) Asks.waits(context, path, on = false)
    }
  }

  private fun isOpen(path: String) = isReady && path == WkshtActivity.open()

  /** Goes by your choice, or asks you. It gives nothing as long as there's nothing to do. */
  private fun ask(
    path: String,
    here: String,
    item: Drive.Item?,
    work: Work,
    damage: Pair<String, String>? = null,
  ): Choice? {
    // The computer made the pages meanwhile, and there's nothing on them
    val isNew = damage == null && known.base(path) == null && item != null && Note.isNote(path)
    if (isNew && isEmpty(path, item)) return Choice(Rules.Act.UP, here)
    val there = item?.hash.orEmpty()
    val old = before.optJSONObject(path)?.takeIf { Asks.isOf(it, here, there) }
    val question = old ?: Asks.question(here, there)
    tells(question = question, path = path, item = item, damage = damage)
    val pick = question.optString(PICK)
    return when {
      // both, and there's none there now: the one here is all there is
      pick == MINE || pick == BOTH && item == null -> {
        chosen.add(path)
        Choice(Rules.Act.UP, here)
      }
      pick.isEmpty() || isOpen(path) -> { // nothing is touched
        work.asks[path] = question
        null
      }
      pick == BOTH -> {
        isAgain = true
        if (aside(path, here)) Choice(Rules.Act.DOWN, null) else null
      }
      else -> { // until it's done: you may open it first, or the network may go
        work.asks[path] = question
        Choice(if (item == null) Rules.Act.DROP else Rules.Act.DOWN, here)
      }
    }
  }

  /** Puts in a question from when each of the two is, and which one is damaged, if one is. */
  private fun tells(
    question: JSONObject,
    path: String,
    item: Drive.Item?,
    damage: Pair<String, String>?,
  ) {
    question.put(MINE, File(root, path).lastModified()).put(THEIRS, item?.time ?: 0L)
    if (damage != null) question.put(DAMAGED, damage.first).put(FAULT, damage.second)
  }

  private fun does(path: String, act: Rules.Act, here: String?, work: Work) {
    when (act) {
      Rules.Act.SAME -> known.base(path, here.orEmpty())
      Rules.Act.FORGET -> known.forget(path)
      Rules.Act.DROP -> drop(path, here)
      Rules.Act.UP -> {
        if (!isOpen(path) || WkshtActivity.goes()) work.up.add(path)
        Asks.waits(context, path, on = true)
      }
      Rules.Act.DOWN ->
        when {
          isOpen(path) && !WkshtActivity.rests() -> Sync.newer = path
          Rules.kind(path).isNullOrEmpty() -> work.down[path] = here
          else -> work.extra[path] = here
        }
      Rules.Act.ASK -> error("$path was never decided on")
    }
  }

  // ---- what only comes if you want it

  private fun extra(pool: ExecutorService, extra: Map<String, String?>) {
    val size = sizeOf(extra)
    val room = Sync.free(context)
    val isTooMuch = size > 0 && room < size + Sync.ROOM
    if (isTooMuch) {
      val has = "this device has ${Sync.mb(room)} free"
      failed.add("the books or vids you chose (${Sync.mb(size)}, and $has)")
    } else if (size > 0) {
      Sync.left(context, extra.size)
      if (Net.may(context, large = true)) {
        fetch(pool = pool, down = extra, size = size, isExtra = true)
      }
    }
    Sync.left(context, if (isTooMuch) 0 else extra.keys.count { !File(root, it).isFile })
  }

  /** Counts how much there is of the books and vids, and how much of it is here. */
  private fun count() {
    val here = files(root)
    for (kind in listOf(Rules.BOOKS, Rules.VIDS)) {
      val all = there.filterKeys { Rules.kind(it) == kind }.values
      Sync.sizes(
        context = context,
        kind = kind,
        size = all.sumOf { it.size },
        count = all.size,
        have = here.filterKeys { Rules.kind(it) == kind }.values.sumOf(File::length),
      )
    }
  }

  /**
   * Downloads these files, a few at once.
   *
   * Big ones you only wanted make way when there's something newer to do, and carry on after it.
   */
  private fun fetch(
    pool: ExecutorService,
    down: Map<String, String?>,
    size: Long,
    isExtra: Boolean,
  ) {
    if (down.isEmpty()) return
    val all = "of ${down.size} files (${Sync.mb(size)} in all)."
    var done = 0
    Sync.tell("Downloading: 0 $all")
    val jobs = down.map { (path, was) ->
      {
        if (!isExtra || !Sync.isQueued()) {
          val wrong = fetch(path, was)
          synchronized(failed) {
            if (wrong != null) failed.add(wrong)
            done++
            Sync.tell("Downloading: $done $all")
          }
          known.write()
        }
      }
    }
    Patience.each(pool, jobs)
  }

  // ---- one file

  /**
   * Downloads a file beside its place, checks it, and only then puts it there.
   *
   * It doesn't as soon as something was written here since. It gives its name if it couldn't.
   */
  private fun fetch(path: String, was: String?): String? {
    val item = there.getValue(path)
    val part = part(item.id)
    var why = ""
    try {
      repeat(Patience.TRIES) { n ->
        goOn()
        try {
          // it may have been saved again since
          val now = if (n == 0) item else Patience.patient { Drive.item(context, item.id) }
          if (comes(now, part, large = !Rules.kind(path).isNullOrEmpty())) {
            came(path = path, was = was, item = now, part = part)
            return null
          }
          why = "came through damaged"
        } catch (e: Drive.Trouble) {
          throw e
        } catch (_: Drive.Missing) {
          isAgain = true // gone from OneDrive meanwhile
          return null
        } catch (e: IOException) {
          if (Sync.isStopped || isOver) throw e
          why = e.words
        }
      }
      return "$path ($why)"
    } finally {
      part.delete()
    }
  }

  /**
   * Takes a file that came whole, as OneDrive has it. If that one is damaged, and there's a good
   * one here, you choose first.
   */
  private fun came(path: String, was: String?, item: Drive.Item, part: File) {
    val fault = Damage.of(part, path)
    val isGood = was != null && Damage.of(File(root, path), path) == null
    val old = before.optJSONObject(path)
    val isAsked = was != null && Asks.isOf(question = old, here = was, there = item.hash)
    val isChosen = isAsked && old?.optString(PICK) == THEIRS
    if (fault == null || was == null || !isGood && !Rules.own(path) || isChosen) {
      Store.settle(part)
      take(path = path, was = was, part = part, hash = item.hash)
      known.odd(path, fault)
    } else if (!isGood) {
      anew(path, was)
    } else {
      val question = Asks.question(here = was, there = item.hash)
      tells(question = question, path = path, item = item, damage = Damage.THERE to fault)
      Asks.add(context, path, question)
    }
  }

  /** Sees that it isn't ending. */
  private fun goOn() {
    if (isOver) throw Patience.stopped()
  }

  /** Downloads a file to this place, and says whether it's whole. */
  private fun comes(item: Drive.Item, part: File, large: Boolean): Boolean {
    Patience.patient {
      Drive.download(context = context, id = item.id, to = part, large = large) {
        Sync.isStopped || isOver
      }
    }
    return part.length() == item.size && Hash.of(part) == item.hash
  }

  /**
   * Puts a file that came in its place, also in the wksht that's open.
   *
   * What's kept of the one here is copied before: the swap can be on the main thread. If you wrote
   * on it since, it isn't what it was, and nothing is swapped at all.
   */
  private fun take(path: String, was: String?, part: File, hash: String) {
    val isTaken =
      ahead(path) { copy ->
        val swap = { swap(path = path, was = was, part = part, hash = hash, copy = copy) }
        if (isOpen(path)) {
          WkshtActivity.take(path, swap).also { if (!it) Sync.newer = path }
        } else {
          synchronized(Store.lock) { !isOpen(path) && swap() }
        }
      }
    if (!isTaken) Log.i("pane", "it changed here meanwhile, so it stays: $path")
  }

  /** Says whether the file here is still what it was. */
  private fun isStill(path: String, was: String?): Boolean {
    val file = File(root, path)
    return if (was == null) !file.exists() else file.isFile && Hash.of(file) == was
  }

  /** Puts the one that came in its place, if what's there is still what it was. */
  private fun swap(
    path: String,
    was: String?,
    part: File,
    hash: String,
    copy: Kept.Copy?,
  ): Boolean {
    synchronized(Store.lock) {
      if (!isStill(path, was)) return false
      keep(path, copy)
      val to = File(root, path)
      to.makeFolder()
      Store.put(part, to)
      known.came(path, to, hash)
      settled(path)
      return true
    }
  }

  /** Says whether the notes pages in OneDrive have nothing on them. */
  private fun isEmpty(path: String, item: Drive.Item): Boolean {
    if (item.size > LARGEST) return false
    val part = part("empty $path")
    try {
      return comes(item, part, large = false) && Note.empty(part)
    } catch (_: Drive.Missing) {
      return false
    } finally {
      part.delete()
    }
  }

  private fun drop(path: String, was: String?) {
    ahead(path) { copy ->
      synchronized(Store.lock) {
        if (!isOpen(path) && isStill(path, was)) {
          if (!Rules.added(path)) keep(path, copy)
          File(root, path).delete()
          known.forget(path)
          settled(path)
        }
      }
    }
  }

  /**
   * Hears that OneDrive's took the place of the one here, or that it's gone from both.
   *
   * Nothing of this one is waiting anymore.
   */
  private fun settled(path: String) {
    if (Rules.yours(path)) Asks.settled(context, path)
  }

  /**
   * Hears that a wksht here is about to be replaced or taken away.
   *
   * If there's writing on it, a copy stays for a while (Kept).
   */
  private fun keep(path: String, copy: Kept.Copy?) {
    if (!isKept(path)) return
    val file = File(root, path)
    Kept.put(context = context, path = path, from = file, theirs = false, copy = copy)
  }

  /** Makes that copy ahead, if there will have to be one, and does this with it. */
  private fun <T> ahead(path: String, then: (Kept.Copy?) -> T): T =
    Kept.ahead(context, File(root, path).takeIf { isKept(path) }, then)

  private fun isKept(path: String): Boolean {
    val file = File(root, path)
    val isWksht = isReady && Rules.yours(path) && path.endsWith(".pdf")
    return isWksht && file.isFile && isWorthIt(path, file)
  }

  /**
   * Says whether a copy of it has to stay: there's writing on it, or one of the two was damaged.
   *
   * That was your choice then, and it can be undone.
   */
  private fun isWorthIt(path: String, file: File): Boolean {
    val isChosen = !before.optJSONObject(path)?.optString(DAMAGED).isNullOrEmpty()
    return if (isChosen) file.length() > 0 else Store.written(file)
  }

  /** Does the same for OneDrive's, when you chose this device's. */
  private fun keepTheirs(path: String, item: Drive.Item) {
    val part = part("theirs $path")
    try {
      if (!comes(item, part, large = false)) throw Drive.Changed()
      if (!isWorthIt(path, part)) return
      Kept.ahead(context, part) { copy ->
        Kept.put(context = context, path = path, from = part, theirs = true, copy = copy)
      }
    } finally {
      part.delete()
    }
  }

  /** Keeps both: the one from here gets a name of its own beside it. */
  private fun aside(path: String, was: String): Boolean {
    synchronized(Store.lock) {
      if (isOpen(path) || !isStill(path, was)) return false
      val file = File(root, path)
      val to = Store.beside(file)
      Store.put(file, to)
      Asks.waits(context, place(folder = root, file = to), on = true)
      Asks.waits(context, path, on = false) // it goes by its new name now
      return true
    }
  }

  /**
   * Takes one file up.
   *
   * OneDrive refuses it if its own changed since it was looked at, and then the next time through
   * sorts it out.
   */
  private fun send(path: String) {
    val item = there[path]
    val part = part(path)
    val file = File(root, path)
    try {
      file.copyTo(part, overwrite = true) // you may go on writing meanwhile
      val hash = Hash.of(part)
      if (item != null && path in chosen) keepTheirs(path, item)
      val to = "${Sync.where(context)}/$path"
      val now = Patience.patient {
        Drive.upload(context = context, path = to, was = item, from = part) { Sync.isStopped }
      }
      if (now.hash != hash) { // what's here isn't touched
        failed.add("$path (came through damaged)")
        return
      }
      known.base(path, hash)
      known.odd(path, Damage.of(part, path))
      WkshtActivity.went(path)
      known.reread(path) // what was seen there is the version before this one
      rests(path, hash)
    } catch (_: Drive.Changed) {
      isAgain = true
      known.reread(path)
    } catch (_: Drive.Missing) {
      isAgain = true
      known.reread(path)
    } finally {
      part.delete()
    }
  }

  private fun part(name: String): File {
    val words = name.replace(Regex("[^A-Za-z0-9]"), "").takeLast(20)
    return File(context.cacheDir, "onedrive.${name.hashCode().toHexString()}.$words.part")
  }

  private companion object {
    const val AT_ONCE = 4

    /** How often every folder is read, changed or not, in ms. */
    const val ALL = 6 * 3_600_000L

    /** No empty pages are as long as this, in bytes. */
    const val LARGEST = 50_000
    const val MINE = "mine"
    const val THEIRS = "theirs"
    const val DAMAGED = "damaged"
    const val FAULT = "fault"
    const val PICK = "pick"
    const val BOTH = "both"

    /** Says where a file is in a folder: "kite.101/product/...". The tests run on Windows too. */
    fun place(folder: File, file: File): String = file.relativeTo(folder).invariantSeparatorsPath

    /**
     * Gives every file in a folder, by its place there.
     *
     * A wksht that's saved meanwhile moves a file into place, and then they're listed again: never
     * a list with something missing.
     */
    fun files(folder: File): Map<String, File> {
      repeat(5) {
        try {
          return listed(folder)
        } catch (_: NoSuchFileException) {
          Thread.yield() // a save came between
        }
      }
      return listed(folder)
    }

    private fun listed(folder: File): Map<String, File> {
      if (!folder.isDirectory) return emptyMap()
      val wrong =
        try {
          return Files.walk(folder.toPath()).use { all ->
            all
              .asSequence()
              .filter { Files.isRegularFile(it) }
              .map { it.toFile() }
              .associateBy { place(folder = folder, file = it) }
          }
        } catch (e: UncheckedIOException) {
          e
        }
      throw wrong.cause ?: wrong
    }

    /**
     * Takes away empty folders here. One with something in it stays.
     *
     * A save makes a folder and puts its file there under the same lock, so none goes in between.
     * It's held for one folder at a time: a save never waits for all of them.
     */
    fun empty(folder: File) {
      for (inside in folder.listFiles(File::isDirectory).orEmpty()) {
        empty(inside)
        synchronized(Store.lock) { inside.delete() }
      }
    }
  }
}
