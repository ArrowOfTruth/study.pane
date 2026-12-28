package study.pane.app

import androidx.ink.strokes.Stroke
import androidx.ink.strokes.StrokeInput
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.PathPdfObject.PathInput
import androidx.pdf.annotation.content.PdfAnnotation
import androidx.pdf.annotation.content.StampAnnotation
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * A pencil's stroke on the paper, and the shapes of the spots it reaches.
 *
 * It works out how dark the stroke is at each sample of the paper, from every place the tip was.
 */
internal class Shading(way: List<Tip>) {
  /** The tip at one place: how wide and dark it draws there, and how far it leans, from 0 to 1. */
  data class Tip(
    val x: Float,
    val y: Float,
    val width: Float,
    val dark: Float,
    val lean: Float,
  )

  /** Part of the samples: the first and the last of them, each way. */
  private data class Square(val left: Int, val top: Int, val right: Int, val bottom: Int)

  // The samples it may reach
  private val left = floor(way.minOf { it.x - it.width / 2 } / Grain.STEP).toInt() - 2
  private val top = floor(way.minOf { it.y - it.width / 2 } / Grain.STEP).toInt() - 2
  private val wide = ceil(way.maxOf { it.x + it.width / 2 } / Grain.STEP).toInt() + 3 - left
  private val high = ceil(way.maxOf { it.y + it.width / 2 } / Grain.STEP).toInt() + 3 - top

  /** How dark each is, at first only from the last time the tip came over it. */
  private val dark = FloatArray(wide * high)

  init {
    Passes().draw(way)
  }

  /** How the tip goes over the spots, which darkens one again each time it comes back. */
  private inner class Passes {
    /** The darkest time before this one, and all the others together. */
    private val best = FloatArray(dark.size)
    private val rest = FloatArray(dark.size)

    /** How separate this time is from those. */
    private val apart = FloatArray(dark.size)

    /** How far along the stroke the tip was when it was last here. */
    private val last = FloatArray(dark.size) { -1e9f }

    fun draw(way: List<Tip>) {
      var far = 0f
      dab(way.first(), far)
      for ((from, to) in way.zipWithNext()) {
        val length = hypot(x = to.x - from.x, y = to.y - from.y)
        val step = max(0.35f, min(from.width, to.width) * 0.12f)
        val parts = max(1, ceil(length / step).toInt())
        repeat(parts) { i ->
          val share = (i + 1) / parts.toFloat()
          dab(between(from, to, share), far + length * share)
        }
        far += length
      }
      for (i in dark.indices) dark[i] = together(i)
    }

    private fun between(from: Tip, to: Tip, share: Float) =
      Tip(
        x = mix(from = from.x, to = to.x, share = share),
        y = mix(from = from.y, to = to.y, share = share),
        width = mix(from = from.width, to = to.width, share = share),
        dark = mix(from = from.dark, to = to.dark, share = share),
        lean = mix(from = from.lean, to = to.lean, share = share),
      )

    /** Touches the paper once: soft at the edge, and softer the more it leans. */
    private fun dab(tip: Tip, far: Float) {
      val x = tip.x / Grain.STEP - left
      val y = tip.y / Grain.STEP - top
      val round = (tip.width / 2 + 0.3f) / Grain.STEP
      val core = mix(from = 0.55f, to = 0.4f, share = tip.lean)
      val away = 1.6f * tip.width + 2
      for (row in max(0, ceil(y - round).toInt())..min(high - 1, (y + round).toInt())) {
        for (column in max(0, ceil(x - round).toInt())..min(wide - 1, (x + round).toInt())) {
          val out = sqrt((column - x) * (column - x) + (row - y) * (row - y)) / round
          if (out < 1) {
            val at = row * wide + column
            if (far - last[at] > away) again(at, far - last[at], away)
            last[at] = far
            dark[at] = max(dark[at], tip.dark * (1 - eased((out - core) / (1 - core))))
          }
        }
      }
    }

    /** Begins another time over a spot. The tip was this far away from it since. */
    private fun again(at: Int, since: Float, away: Float) {
      rest[at] += apart[at] * min(dark[at], best[at])
      best[at] = max(dark[at], best[at])
      dark[at] = 0f
      // Little by little, or a turn leaves a hard line
      apart[at] = eased((since - away) / (3 * away))
    }

    /** Adds the times up. Graphite only gets so dark, and the grain still shows. */
    private fun together(at: Int): Float {
      val less = min(dark[at], best[at])
      val all = max(dark[at], best[at]) + 0.5f * (rest[at] + apart[at] * less)
      return if (all < 0.55f) all else 0.55f + 0.57f * (1 - exp((0.55f - all) / 0.57f))
    }

    private fun eased(share: Float): Float {
      val at = share.coerceIn(0f, 1f)
      return at * at * (3 - 2 * at)
    }
  }

  /** Gives its shapes for this page, in one piece, or in squares when it's a large one. */
  fun pieces(color: Int, width: Float, page: Int): List<PdfAnnotation> {
    val all = Square(left = 0, top = 0, right = wide - 1, bottom = high - 1)
    val whole = Grain.LAYERS.map { outlines(all, it.from) }
    if (whole.sumOf { it.size } <= WHOLE) {
      return listOfNotNull(
        piece(layers = whole, color = color, width = width, page = page, begins = true),
      )
    }
    val pieces = mutableListOf<PdfAnnotation>()
    repeat(tiles(high)) { down ->
      repeat(tiles(wide)) { across ->
        val x = across * TILE
        val y = down * TILE
        val layers =
          Grain.LAYERS.mapIndexed { i, layer ->
            // Each layer's squares lie a little further up and left, so their edges don't add up
            // to a line you can see
            val by = i * TILE / Grain.LAYERS.size
            val square =
              Square(
                left = max(0, x - by),
                top = max(0, y - by),
                right = min(wide - 1, x + TILE - by),
                bottom = min(high - 1, y + TILE - by),
              )
            outlines(square, layer.from)
          }
        piece(layers = layers, color = color, width = width, page = page, begins = pieces.isEmpty())
          ?.let(pieces::add)
      }
    }
    return pieces
  }

  /**
   * Gives how many squares it takes for so many samples, with one more for what lies further up.
   */
  private fun tiles(samples: Int) = (samples - 2 + TILE) / TILE + 1

  private fun piece(
    layers: List<List<PathInput>>,
    color: Int,
    width: Float,
    page: Int,
    begins: Boolean,
  ): PdfAnnotation? {
    val shapes = Grain.LAYERS.zip(layers).filter { (_, corners) -> corners.isNotEmpty() }
    val objects = shapes.mapIndexed { i, (layer, corners) ->
      val cover = if (begins && i == 0) layer.cover + 1 else layer.cover
      PathPdfObject(cover shl 24 or (color and 0xffffff), width, corners)
    }
    val bounds = objects.bounds() ?: return null
    // Room to spare, or the edge is shaved off where two squares meet
    bounds.inset(-1f, -1f)
    return StampAnnotation(page, bounds, objects)
  }

  /** Gives the outlines of the spots that are this dark, in one square of it. */
  private fun outlines(square: Square, from: Float): List<PathInput> {
    val wide = square.right - square.left + 3
    val high = square.bottom - square.top + 3
    if (wide <= 3 || high <= 3) return emptyList()
    val samples = FloatArray(wide * high) { -1f }
    var isAny = false
    for (y in square.top..square.bottom) {
      for (x in square.left..square.right) {
        val dark = dark[y * this.wide + x]
        if (dark > 0) {
          val over = Grain.reached(dark, Grain.at(x = x + left, y = y + top)) - from
          samples[(y - square.top + 1) * wide + x - square.left + 1] =
            if (over == 0f) 1e-6f else over
          if (over >= 0) isAny = true
        }
      }
    }
    if (!isAny) return emptyList()
    val corners = mutableListOf<PathInput>()
    Contour(wide, high, samples).each { places, count ->
      for (i in 0 until count / 2) {
        places[2 * i] = (left + square.left + places[2 * i]) * Grain.STEP
        places[2 * i + 1] = (top + square.top + places[2 * i + 1]) * Grain.STEP
      }
      keep(places, count / 2, corners)
    }
    return corners
  }

  /**
   * Keeps the corners that matter.
   *
   * One that's nearly on the line between its neighbors adds size and nothing to see.
   */
  private fun keep(places: FloatArray, count: Int, corners: MutableList<PathInput>) {
    if (count < 3 || abs(area(places, count)) < 0.1f) return
    var x = places[0]
    var y = places[1]
    corners.add(PathInput(x, y, PathInput.MOVE_TO))
    var slack = 0f
    for (i in 1 until count) {
      val hereX = places[i * 2]
      val hereY = places[i * 2 + 1]
      val next = (i + 1) % count * 2
      val across = places[next] - x
      val down = places[next + 1] - y
      val length = hypot(x = across, y = down)
      if (length > 0) slack += (across * (hereY - y) - down * (hereX - x)) / length
      if (abs(slack) >= 0.08f) {
        slack = 0f
        x = hereX
        y = hereY
        corners.add(PathInput(x, y, PathInput.LINE_TO))
      }
    }
  }

  private fun area(places: FloatArray, count: Int): Float {
    var area = 0f
    var before = count - 1
    for (i in 0 until count) {
      area += places[before * 2] * places[i * 2 + 1] - places[i * 2] * places[before * 2 + 1]
      before = i
    }
    return area
  }

  companion object {
    /**
     * Where leaning starts to widen the line, and where it's at its widest.
     *
     * In radians from upright. Writing is mostly under the first.
     */
    const val LEAN: Float = 0.82f
    const val FLAT: Float = 1.12f

    /**
     * How many samples the squares have, each way, that a large stroke is saved in.
     *
     * One can't be larger than about 1 MB.
     */
    private const val TILE = 144

    /** How many corners a stroke may have and still be saved in one piece. */
    private const val WHOLE = 9_000

    /** Gives how wide a pencil draws when it lies flat. */
    fun flat(width: Float): Float = min(48f, 8 + 6 * width)

    /** Makes the shapes of a finished stroke, for the PDF. */
    fun of(stroke: Stroke, page: Int): List<PdfAnnotation> {
      val brush = stroke.brush
      val way = List(stroke.inputs.size) { tip(stroke.inputs[it], brush.size) }
      if (way.isEmpty()) return emptyList()
      return Shading(way).pieces(brush.colorIntArgb, brush.size, page)
    }

    private fun tip(input: StrokeInput, width: Float): Tip {
      val lean =
        if (input.hasTilt) ((input.tiltRadians - LEAN) / (FLAT - LEAN)).coerceIn(0f, 1f) else 0f
      val force = if (input.hasPressure) force(input.pressure) else 0.5f
      return Tip(
        x = input.x,
        y = input.y,
        width = mix(from = width, to = flat(width), share = lean),
        dark = mix(from = 0.55f + 0.75f * force, to = 0.2f + 0.7f * force, share = lean),
        lean = lean,
      )
    }

    /** Gives how hard it counts as pressed, from 0 to 1. */
    private fun force(pressure: Float): Float {
      val level = Press.level()
      return if (level == 0) 0.5f else min(1f, pressure * 0.75f / Press.full(level))
    }
  }
}
