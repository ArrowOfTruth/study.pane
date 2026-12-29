package study.pane.app

import java.util.BitSet
import kotlin.math.ceil
import org.json.JSONArray

/**
 * What you've watched of a vid, by the same rule as on the computer (apps/shared/page/vid.ts).
 *
 * Only what was really played counts, not what was skipped.
 */
internal class Watched {
  /** The seconds that were played, on any device. */
  private val seconds = BitSet()

  /** The pieces played since the last save, in seconds: from, to. */
  private val pieces = mutableListOf<Pair<Double, Double>>()

  /** Where it was the last time, or nothing after a jump. */
  private var last: Double? = null

  /** Says whether something was played since the last save. */
  fun hasNew(): Boolean = pieces.isNotEmpty()

  /** Says whether it's going on from somewhere. */
  fun isOn(): Boolean = last != null

  /** Hears that it goes on from somewhere else. */
  fun jump() {
    last = null
  }

  /** Hears where it is now, in seconds, while it plays this fast. */
  fun at(now: Double, speed: Float) {
    val before = last
    last = now
    if (before == null || now <= before || now - before >= 2 * speed + 1) return
    val piece = pieces.lastOrNull()
    if (piece?.second == before) {
      pieces[pieces.lastIndex] = piece.first to now
    } else {
      pieces.add(before to now)
    }
    seconds.set(before.toInt(), now.toInt() + 1)
  }

  /** Counts these too: [[from, to], ...]. */
  fun add(more: JSONArray?) {
    for (i in 0 until (more?.length() ?: 0)) {
      val piece = more?.optJSONArray(i) ?: continue
      val from = piece.optDouble(0)
      val to = piece.optDouble(1)
      if (to > from) seconds.set(from.toInt(), ceil(to).toInt())
    }
  }

  /** Gives the pieces played since the last save, as the pane keeps them, and begins anew. */
  fun take(): JSONArray {
    val all = JSONArray()
    for ((from, to) in pieces) all.put(JSONArray().put(from).put(to))
    pieces.clear()
    return all
  }

  /** Gives how much of a vid this long has been watched, from 0 to 100. */
  fun percent(length: Int): Int =
    if (length <= 0) 0 else (100 * seconds.cardinality() / length).coerceAtMost(100)

  /** Gives the parts that were watched, one after the other. */
  fun parts(): Sequence<IntRange> = generateSequence(next(0)) { part -> next(part.last + 1) }

  private fun next(from: Int): IntRange? {
    val start = seconds.nextSetBit(from)
    return if (start < 0) null else start until seconds.nextClearBit(start)
  }
}
