package study.pane.app

import android.content.SharedPreferences
import androidx.core.content.edit
import androidx.ink.brush.Brush
import androidx.ink.brush.BrushBehavior
import androidx.ink.brush.BrushFamily
import androidx.ink.brush.BrushPaint
import androidx.ink.brush.BrushTip
import androidx.ink.brush.ExperimentalInkCustomBrushApi
import kotlin.math.max
import kotlin.math.pow

/**
 * How much pressing changes a line, from 0 (not at all) to 10.
 *
 * More means a wider range, reached with less force. Google's own pen only gets thicker over the
 * last fifth of the force it can feel, so the pen here is ours. A pencil gets darker instead
 * (Pencil).
 */
@OptIn(ExperimentalInkCustomBrushApi::class)
internal object Press {
  /** The most that pressing can change it. */
  const val MOST: Int = 10

  /** The lightest writing. */
  private const val TOUCH = 0.06f
  private const val KEY = "pressure"
  private const val AT_FIRST = 5
  private val pens = arrayOfNulls<BrushFamily>(MOST + 1)
  private var level = AT_FIRST

  /** Reads what you chose. */
  fun load(kept: SharedPreferences) {
    level = kept.getInt(KEY, AT_FIRST).coerceIn(0, MOST)
  }

  /** Keeps what you choose now. */
  fun set(kept: SharedPreferences, to: Int) {
    level = to
    kept.edit {
      putInt(KEY, to)
    }
  }

  /** Gives what you chose. */
  fun level(): Int = level

  /** Gives the force of the thickest, darkest line: all of it at 1, a fifth of it at 10. */
  fun full(level: Int): Float = 0.2.pow((max(1, level) - 1) / 9.0).toFloat()

  private fun thin(level: Int) = max(0.3f, 1 - 0.09f * level)

  private fun thick(level: Int) = 1 + 0.2f * level

  /**
   * Gives how wide a line is at this force, as a share of the pen's width.
   *
   * Ordinary writing is about 1.
   */
  fun width(level: Int, force: Float): Float {
    val share = ((force - TOUCH) / (full(level) - TOUCH)).coerceIn(0f, 1f)
    return thin(level) + (thick(level) - thin(level)) * share
  }

  /** Makes the library's brush for a pen. */
  fun pen(ink: Ink): Brush {
    val family = pens[level] ?: family(level).also { pens[level] = it }
    return Brush.createWithColorIntArgb(
      family = family,
      colorIntArgb = ink.color,
      size = ink.width,
      epsilon = 0.1f,
    )
  }

  private fun family(level: Int): BrushFamily {
    // The library lets a tip grow to twice its size, so it starts at half the widest
    val half = if (level > 0) thick(level) / 2 else 1f
    val behaviors =
      if (level == 0) {
        emptyList()
      } else {
        listOf(
          by(
            source = BrushBehavior.Source.NORMALIZED_PRESSURE,
            from = TOUCH,
            to = full(level),
            target = BrushBehavior.Target.SIZE_MULTIPLIER,
            a = thin(level) / half,
            b = 2f,
          ),
        )
      }
    val tip = BrushTip(scaleX = half, scaleY = half, cornerRounding = 1f, behaviors = behaviors)
    return BrushFamily(tip, BrushPaint(emptyList()), clientBrushFamilyId = "pen $level")
  }

  /**
   * Makes a rule for a brush: over this range of the source, the target goes from a to b.
   *
   * The library refuses a range with no width, so where a is b, it's always that.
   */
  fun by(
    source: BrushBehavior.Source,
    from: Float,
    to: Float,
    target: BrushBehavior.Target,
    a: Float,
    b: Float,
  ): BrushBehavior =
    if (a == b) {
      always(target, a)
    } else {
      BrushBehavior(
        source = source,
        target = target,
        sourceValueRangeStart = from,
        sourceValueRangeEnd = to,
        targetModifierRangeStart = a,
        targetModifierRangeEnd = b,
        sourceOutOfRangeBehavior = BrushBehavior.OutOfRange.CLAMP,
        responseTimeMillis = 30L,
      )
    }

  /** Makes a rule that the target is this much, from 0 to 2, whatever the pen does. */
  private fun always(target: BrushBehavior.Target, much: Float): BrushBehavior {
    val share = BrushBehavior.ConstantNode(much / 2)
    val its =
      BrushBehavior.TargetNode(
        target = target,
        targetModifierRangeStart = 0f,
        targetModifierRangeEnd = 2f,
        input = share,
      )
    return BrushBehavior(listOf(its))
  }
}
