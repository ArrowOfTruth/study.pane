package study.pane.app

import android.content.Context
import java.io.IOException
import java.util.Locale
import kotlin.math.max

/** How syncing is going, in plain words. */
internal object Going {
  private const val HOUR = 60

  /** The first few words of the list from the computer say when it's from (snapshot.js). */
  private const val HEAD = 200
  private val SAVED = Regex(""""saved":\s*(\d+)""")

  /** Says how it's going. */
  fun now(context: Context): String {
    val waiting = Asks.waiting(context).size
    val trouble = Sync.trouble(context)
    val files = if (waiting == 1) "1 file waits" else "$waiting files wait"
    return when {
      !Drive.signedIn(context) -> "not signed in, so nothing syncs."
      Sync.isRunning && Sync.doing.isNotEmpty() -> Sync.doing
      waiting > 0 -> "$trouble $files to go to OneDrive.".trim()
      trouble.isNotEmpty() -> trouble
      Sync.last(context) == 0L -> "Nothing has synced yet"
      else -> "Everything is up to date"
    }
  }

  /** Says when it last did, and over what. */
  fun last(context: Context): String {
    val time = Sync.last(context)
    if (time == 0L) return ""
    val minutes = (System.currentTimeMillis() - time) / 60_000
    val since =
      when {
        minutes < 1 -> "just now"
        minutes < HOUR -> "$minutes min ago"
        else -> "last synced on ${Kept.time(time)}"
      }
    val via = Sync.via(context)
    return if (via.isEmpty()) capital(since) else "Over $via, $since"
  }

  /** Says how new the list from the computer is. */
  fun list(context: Context): String {
    val file = Store.file(context, Store.SNAPSHOT) ?: return ""
    try {
      val head =
        file.inputStream().use { from ->
          val bytes = ByteArray(HEAD)
          val count = max(0, from.read(bytes))
          bytes.decodeToString(startIndex = 0, endIndex = count)
        }
      val (time) = SAVED.find(head)?.destructured ?: return ""
      return " The list from your computer is from ${Kept.time(time.toLong())}."
    } catch (_: IOException) {
      return ""
    }
  }

  /** Begins words with a capital. */
  fun capital(words: String): String = words.replaceFirstChar { it.uppercase(Locale.ROOT) }
}
