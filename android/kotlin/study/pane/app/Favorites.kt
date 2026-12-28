package study.pane.app

import android.content.SharedPreferences
import androidx.core.content.edit

/**
 * Your favorite pens: as many as you like, on one bar or several.
 *
 * The bars take each other's place, each with the pen you last used on it. They're kept as text:
 * "PEN 1 #000000|PEN 1 #E63938/PENCIL 1.5 #CB3439".
 */
internal class Favorites(private val kept: SharedPreferences) {
  /** A bar, and the pen last used on it. */
  private data class Row(val pens: List<Ink>, val last: Ink? = null)

  private val all = mutableListOf<Row>()

  /** Which bar shows, from 0. */
  var at: Int = 0
    private set

  /** The pens on it. */
  val pens: List<Ink>
    get() = all[at].pens

  /** The one that was last used on it, if it's still there. */
  val last: Ink?
    get() = all[at].last?.takeIf { it in pens }

  /** How many bars there are. */
  val count: Int
    get() = all.size

  init {
    val text = kept.getString(PENS, null)
    val set = if (text == null) 0 else kept.getInt(SET, 1)
    val bars = text.orEmpty().split('/').mapTo(mutableListOf(), ::read)
    if (set < 2) {
      // What there is to begin with now comes first, once, and then the pens you added yourself
      val mine = bars[0] - read(BEFORE).toSet()
      bars[0] = (read(FIRST) + mine).distinct()
    }
    val lasts = kept.getString(LASTS, null).orEmpty().split('/').map(Ink::of)
    bars.mapIndexedTo(all) { n, pens -> Row(pens, lasts.getOrNull(n)) }
    at = kept.getInt(AT, 0).coerceIn(all.indices)
    if (set < NOW) {
      val pens =
        all[0].pens.map { if (it.kind == Ink.LEAD) Ink(Ink.PEN, it.width, it.color) else it }
      all.add(1, Row(pens.distinct()))
      if (at > 0) at++ // the one you were on is one further now
    }
    save()
  }

  private fun read(text: String): List<Ink> = text.split('|').mapNotNull(Ink::of)

  private fun save() {
    kept.edit {
      putString(PENS, all.joinToString("/") { it.pens.joinToString("|") })
      putString(LASTS, all.joinToString("/") { it.last?.toString().orEmpty() })
      putInt(AT, at)
      putInt(SET, NOW)
    }
  }

  /** Gives how many pens a bar has. */
  fun size(bar: Int): Int = all[bar].pens.size

  /** Goes to a bar. */
  fun show(bar: Int) {
    at = bar
    save()
  }

  /** Makes a new bar after this one, and goes to it. */
  fun make(pens: List<Ink>) {
    all.add(at + 1, Row(pens))
    show(at + 1)
  }

  /** Takes this bar away, and goes to the next one. */
  fun drop() {
    all.removeAt(at)
    show(at.coerceIn(all.indices))
  }

  /** Hears that a pen is used. */
  fun use(pen: Ink) {
    if (pen !in pens || pen == all[at].last) return
    all[at] = all[at].copy(last = pen)
    save()
  }

  /** Adds a pen at the end. */
  fun add(pen: Ink) {
    change { it.add(pen) }
  }

  /** Puts another pen in a place. */
  fun set(place: Int, pen: Ink) {
    change { it[place] = pen }
  }

  /** Takes a pen out. */
  fun remove(place: Int) {
    change { it.removeAt(place) }
  }

  /** Moves the pen in one place to another, as it is now. */
  fun move(from: Int, to: Int, pen: Ink) {
    change { its ->
      its.removeAt(from)
      its.add(to.coerceIn(0, its.size), pen)
    }
  }

  private fun change(how: (MutableList<Ink>) -> Unit) {
    all[at] = all[at].copy(pens = pens.toMutableList().also(how))
    save()
  }

  private companion object {
    const val PENS = "favorites"
    const val LASTS = "bars.last"
    const val AT = "bar"
    const val SET = "set"

    /**
     * Which set of pens there is to begin with.
     *
     * It's raised when those change: favorites kept from before then get the new ones too. With 3,
     * a second bar comes, which has the first one's with pens for its pencils (the user's choice,
     * 2026.12.23).
     */
    const val NOW = 3

    /** The pens there are to begin with (the user's choice, 2026.12.23). */
    const val FIRST =
      "PEN 1 #000000|PEN 1 #E63938|HIGHLIGHTER 24 #C9D131|HIGHLIGHTER 24 #4ABEB0|" +
        "PENCIL 1.5 #CB3439|PENCIL 1.5 #CF973C|PENCIL 1.5 #C9D131|PENCIL 1.5 #34CE38|" +
        "PENCIL 1.5 #3533CC|PENCIL 1.5 #7F37C1|PENCIL 1.5 #C974A1|PENCIL 1.5 #855C3F|" +
        "PENCIL 1.5 #5C8585|PENCIL 1.5 #A58C35"

    /** Those of the first set. */
    const val BEFORE =
      "PEN 1 #000000|PEN 1 #DD0000|PENCIL 1.5 #2B2B2B|PENCIL 1.5 #D62828|PENCIL 1.5 #1F5FD1|" +
        "HIGHLIGHTER 24 #FFFF00"
  }
}
