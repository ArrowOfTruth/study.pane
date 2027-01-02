package study.pane.app

import java.time.YearMonth

/** Which files sync, which way, and what to do with each. */
internal object Rules {
  private const val PANE = "study.pane"
  private const val SYNC = "$PANE/cloud.sync"

  /** What comes down only if you want it: the source files. */
  const val BOOKS: String = "books"

  /** The same: the saved vids. */
  const val VIDS: String = "vids"

  /** What another app shared with this one (ShareActivity). */
  const val ADDED: String = "$SYNC/added/files/"

  /** What went wrong on each device, a folder for each, and a file for each month (DeviceLog). */
  const val LOGS: String = "$SYNC/logs/"

  /** How many months of it are kept. */
  private const val MONTHS = 3
  private const val YEAR = 12
  private val LOG = Regex("""\Q$LOGS\E[^/]+/(\d{4})\.(\d\d)\.txt""")

  /** Whether everything in a folder there is for this one. */
  private val COURSE =
    Regex("[^/]+/(product(/.*)?|source(/.*)?|_untracked(/source(/vids(/.*)?)?)?)")
  private val WKSHT = Regex("""[^/]+/product/wkshts/.+\.wksht\.pdf""")

  /** What to do with a file. */
  enum class Act {
    /** Nothing: both sides have the same. */
    SAME,
    /** OneDrive's comes down. */
    DOWN,
    /** This device's goes up. */
    UP,
    /** This device's goes away. */
    DROP,
    /** You choose. */
    ASK,
    /** It's gone from both. */
    FORGET,
  }

  /**
   * Says what to do, from the check values of a file here, there, and when they were last the same.
   *
   * There's none where it isn't there. Yours: something you make here. Own: only this device ever
   * writes it. Over: it's a log that's too old to be kept (isOver).
   */
  fun decide(
    here: String?,
    base: String?,
    there: String?,
    yours: Boolean,
    own: Boolean,
    over: Boolean = false,
  ): Act =
    when {
      here == null -> if (there == null) Act.FORGET else Act.DOWN
      here == there -> Act.SAME
      !yours -> if (there == null) Act.DROP else Act.DOWN
      own -> if (over && there == null && here == base) Act.DROP else Act.UP
      base == null -> if (there == null) Act.UP else Act.ASK
      here == base -> if (there == null) Act.DROP else Act.DOWN
      there == base -> Act.UP
      else -> Act.ASK
    }

  /**
   * Says whether only this device ever writes it.
   *
   * That's its own progress, its log, and its address, for the vid on the computer to reach it
   * (Follow).
   */
  fun own(path: String): Boolean =
    path.startsWith("${Store.MINE}${Store.device()}/") && path.endsWith(".json") ||
      path.startsWith("$LOGS${Store.device()}/") && isLog(path) ||
      path == "${Follow.LINK}/at.${Store.device()}.json"

  /** Says whether it's a month of a device's log. */
  fun isLog(path: String): Boolean = path.matches(LOG)

  /**
   * Says whether it's a month of a log that's older than what's kept.
   *
   * The computer takes it out of OneDrive, and then it goes here too. Without this, a device would
   * put its own back there.
   */
  fun isOver(path: String, now: YearMonth = YearMonth.now()): Boolean {
    val (year, month) = LOG.matchEntire(path)?.destructured ?: return false
    return year.toInt() * YEAR + month.toInt() <= now.year * YEAR + now.monthValue - MONTHS
  }

  /**
   * Says whether another app shared it with this one.
   *
   * It leaves here once the computer has given it its place.
   */
  fun added(path: String): Boolean = path.startsWith("$ADDED${Store.device()}.") && "/../" !in path

  /** Says whether it ever goes up. Nothing else does. */
  fun yours(path: String): Boolean =
    own(path) || added(path) || path.matches(WKSHT) && "/../" !in path || Note.isNote(path)

  /** Says what a file is: "" for what always comes, BOOKS, VIDS, or nothing for what never does. */
  fun kind(path: String): String? {
    val parts = path.split("/", limit = 4)
    val name = path.substringAfterLast('/')
    return when {
      // another device's are for the computer only
      path.startsWith("$SYNC/added/") -> "".takeIf { added(path) }
      // the app comes from GitHub (Update)
      path.startsWith("$SYNC/") -> "".takeUnless { path.endsWith(".apk") }
      parts.size < 3 || parts[0] == PANE -> null
      // those are what you typed, made into a page by the computer
      parts[1] == "product" -> "".takeUnless { name.endsWith(".notes.md") }
      parts[1] == "source" -> BOOKS.takeUnless { isLeft(name) }
      else -> VIDS.takeIf { path.startsWith("${parts[0]}/_untracked/source/vids/") }
    }
  }

  // The whole book has the same pages as its chapters
  private fun isLeft(name: String) =
    name == "original.pdf" || name.endsWith(".md") || name.endsWith(".url")

  /** Says whether to go into a folder: this one, at this place. */
  fun into(at: String, name: String): Boolean {
    val path = inside(at, name)
    return when {
      name.startsWith(".") -> false
      at.isEmpty() || path == SYNC || path.startsWith("$SYNC/") -> true
      else -> !path.startsWith("$PANE/") && path.matches(COURSE)
    }
  }

  /** Gives the place of something in a folder, which is "" at the top. */
  fun inside(at: String, name: String): String = if (at.isEmpty()) name else "$at/$name"
}
