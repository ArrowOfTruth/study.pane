package study.pane.app

import android.app.ActivityManager
import android.app.ActivityManager.RunningAppProcessInfo
import android.app.ApplicationExitInfo
import android.content.Context
import java.time.Instant
import java.time.ZoneId

/** Why the app ended, each time. Android keeps the last few. */
internal object Exits {
  /**
   * Gives those since then, the oldest first.
   *
   * Only the app itself, and not the program that reads the PDF: that one has a line of its own.
   */
  fun since(context: Context, then: Long): List<Exit> =
    context
      .getSystemService(ActivityManager::class.java)
      .getHistoricalProcessExitReasons(null, 0, 0)
      .asSequence()
      .filter { it.processName == context.packageName && it.timestamp > then }
      .map { its ->
        Exit(
          at = its.timestamp,
          reason = name(its.reason),
          isFront = its.importance <= RunningAppProcessInfo.IMPORTANCE_VISIBLE,
          words = its.description.orEmpty(),
        )
      }
      .sortedBy(Exit::at)
      .toList()

  /** Gives their lines. Those in the back with the same reason are one: Android ends it often. */
  fun lines(exits: List<Exit>, zone: ZoneId = ZoneId.systemDefault()): List<String> {
    val (front, back) = exits.partition(Exit::isFront)
    val groups = front.map(::listOf) + back.groupBy { it.reason to it.words }.values
    return groups.sortedBy { it.last().at }.map { line(it, zone) }
  }

  private fun line(same: List<Exit>, zone: ZoneId): String {
    val last = same.last()
    val time = LogWords.time(Instant.ofEpochMilli(last.at).atZone(zone))
    val where = if (last.isFront) "in front" else "in the back"
    val often = if (same.size > 1) ", and ${same.size - 1} times before that" else ""
    val words = if (last.words.isEmpty()) "" else ", \"${LogWords.clean(last.words)}\""
    return "at $time, $where$often: ${last.reason}$words"
  }

  /** Android's own name for a reason. */
  @Suppress("CyclomaticComplexMethod") // it's only a list
  private fun name(reason: Int): String =
    when (reason) {
      ApplicationExitInfo.REASON_EXIT_SELF -> "EXIT_SELF"
      ApplicationExitInfo.REASON_SIGNALED -> "SIGNALED"
      ApplicationExitInfo.REASON_LOW_MEMORY -> "LOW_MEMORY"
      ApplicationExitInfo.REASON_CRASH -> "CRASH"
      ApplicationExitInfo.REASON_CRASH_NATIVE -> "CRASH_NATIVE"
      ApplicationExitInfo.REASON_ANR -> "ANR"
      ApplicationExitInfo.REASON_INITIALIZATION_FAILURE -> "INITIALIZATION_FAILURE"
      ApplicationExitInfo.REASON_PERMISSION_CHANGE -> "PERMISSION_CHANGE"
      ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "EXCESSIVE_RESOURCE_USAGE"
      ApplicationExitInfo.REASON_USER_REQUESTED -> "USER_REQUESTED"
      ApplicationExitInfo.REASON_USER_STOPPED -> "USER_STOPPED"
      ApplicationExitInfo.REASON_DEPENDENCY_DIED -> "DEPENDENCY_DIED"
      ApplicationExitInfo.REASON_OTHER -> "OTHER"
      ApplicationExitInfo.REASON_FREEZER -> "FREEZER"
      ApplicationExitInfo.REASON_PACKAGE_STATE_CHANGE -> "PACKAGE_STATE_CHANGE"
      ApplicationExitInfo.REASON_PACKAGE_UPDATED -> "PACKAGE_UPDATED"
      else -> "UNKNOWN $reason"
    }
}
