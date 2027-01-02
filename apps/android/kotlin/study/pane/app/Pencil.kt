package study.pane.app

import android.os.Handler
import android.os.Looper
import androidx.ink.authoring.InProgressStrokeId
import androidx.ink.authoring.InProgressStrokesFinishedListener
import androidx.ink.authoring.InProgressStrokesView
import androidx.ink.brush.Brush
import androidx.ink.brush.BrushBehavior
import androidx.ink.brush.BrushFamily
import androidx.ink.brush.BrushPaint
import androidx.ink.brush.BrushTip
import androidx.ink.brush.ExperimentalInkCustomBrushApi
import androidx.ink.brush.SelfOverlap
import androidx.ink.strokes.Stroke
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.PdfAnnotation
import androidx.pdf.annotation.content.StampAnnotation
import androidx.pdf.ink.util.toStampAnnotation
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/**
 * A pencil that shades.
 *
 * A stroke colors the paper's high spots first (Grain), so going over a place again darkens it.
 * Held upright it draws a line, and leaning over it a wide, soft band. While it's drawn, the ink
 * library shows the grain as a picture; when the pen lifts, the same grain is cut into shapes
 * (Shading), since that is all Google's PDF library can save. So a pencil stroke is ink like any
 * other, in any PDF viewer.
 *
 * `theirs` goes on taking every other stroke. `then` gets each finished pencil stroke, in one piece
 * or several. `placed` hears which strokes have just been put on their page, in order, and whether
 * there was anything to put there. `takes` hears which ones the library hands over, and says
 * whether they can be put on their page now. If not, they're put there later (give). `made` has
 * something put on its page that's all of one stroke, where the journal notes the pen's places too.
 * `cuts` gives what cuts a stroke into shapes: the journal may have had that done already (Lifted).
 * `isLeft` says whether the screen is gone for good: then `theirs` puts nothing anywhere anymore.
 */
internal class Pencil(
  private val view: InProgressStrokesView,
  private val theirs: InProgressStrokesFinishedListener,
  private val pages: Map<InProgressStrokeId, Int>,
  private val then: (List<PdfAnnotation>) -> Unit,
  private val placed: (List<InProgressStrokeId>, Boolean) -> Unit,
  private val takes: (Set<InProgressStrokeId>) -> Boolean,
  private val made: (InProgressStrokeId, Stroke, () -> Unit) -> Unit,
  private val cuts: (InProgressStrokeId, Stroke, Int) -> () -> List<PdfAnnotation>,
  private val isLeft: () -> Boolean,
) : InProgressStrokesFinishedListener {
  private val main = Handler(Looper.getMainLooper())

  /**
   * One at a time, so strokes stay in order.
   *
   * Its thread ends by itself once there's nothing to do. Nobody else may end it: strokes can still
   * come after the wksht's screen is gone (Saves).
   */
  private val work =
    ThreadPoolExecutor(1, 1, REST, TimeUnit.SECONDS, LinkedBlockingQueue()).apply {
      allowCoreThreadTimeOut(true)
    }

  /** How many strokes are being cut into shapes. */
  private var left = 0

  init {
    view.textureBitmapStore = { id -> if (id == GRAIN) Grain.picture() else null }
    view.removeFinishedStrokesListener(theirs)
    view.addFinishedStrokesListener(this)
  }

  /** Those that are on their pages already, though the library hadn't handed them over (Sheet). */
  private val given = mutableSetOf<InProgressStrokeId>()

  /** Takes these though the library hasn't handed them over. If it still does, they stay once. */
  fun give(strokes: Map<InProgressStrokeId, Stroke>) {
    put(strokes)
    given += strokes.keys
  }

  override fun onStrokesFinished(strokes: Map<InProgressStrokeId, Stroke>) {
    if (!takes(strokes.keys)) return
    val late = strokes.keys intersect given
    if (late.isNotEmpty()) view.removeFinishedStrokes(late)
    put(strokes - late)
  }

  /** Puts them on their pages in the order they were drawn, which Undo goes by. */
  private fun put(strokes: Map<InProgressStrokeId, Stroke>) {
    val rest = mutableMapOf<InProgressStrokeId, Stroke>()
    for ((id, stroke) in strokes) {
      if (families.containsValue(stroke.brush.family)) {
        follow(rest.toMap())
        rest.clear()
        shade(id, stroke)
      } else {
        rest[id] = stroke
      }
    }
    follow(rest)
  }

  /** Has the library put these there, after the pencil stroke before them. */
  private fun follow(strokes: Map<InProgressStrokeId, Stroke>) {
    if (strokes.isEmpty()) return
    if (left == 0) pass(strokes) else aside({}) { pass(strokes) }
  }

  /** Beside the screen's own work, or the next stroke would wait for a large one. */
  private fun shade(id: InProgressStrokeId, stroke: Stroke) {
    val cut = pages[id]?.let { cuts(id, stroke, it) }
    aside({ cut?.let { Sheets.tried("pencil", it) }.orEmpty() }) { shades ->
      view.removeFinishedStrokes(setOf(id))
      if (shades.isNotEmpty()) made(id, stroke) { then(shades) }
      placed(listOf(id), shades.isNotEmpty())
    }
  }

  private fun pass(strokes: Map<InProgressStrokeId, Stroke>) {
    // One by one: of several at once, nothing says which is which once they're on the page
    for ((id, stroke) in strokes) {
      if (!isLeft()) {
        made(id, stroke) { theirs.onStrokesFinished(mapOf(id to stroke)) }
      } else {
        // As the library would: what it does that with ends with the screen
        pages[id]?.let { made(id, stroke) { then(listOf(stroke.toStampAnnotation(it))) } }
      }
    }
    placed(strokes.keys.toList(), true)
  }

  /** Does the first beside the screen's own work, and then the second on the screen. */
  private fun <T> aside(first: () -> T, second: (T) -> Unit) {
    left++
    work.execute {
      val its = first()
      main.post {
        left--
        second(its)
      }
    }
  }

  /** Says whether a stroke isn't in the PDF yet. */
  fun isBusy(): Boolean = left > 0

  @OptIn(ExperimentalInkCustomBrushApi::class)
  companion object {
    private const val GRAIN = "pencil"

    /** How long its thread stays for the next stroke, in seconds. */
    private const val REST = 5L
    private val covers = Grain.LAYERS.map { it.cover }.toSet()

    /** The brushes there are, by the pen's width and how much pressing counts. */
    private val families = mutableMapOf<String, BrushFamily>()

    /** Makes the brush that shows it while it's drawn. */
    fun brush(ink: Ink): Brush {
      val level = Press.level()
      val name = "${ink.width} $level"
      return Brush.createWithColorIntArgb(
        family = families.getOrPut(name) { family(name, ink.width, level) },
        colorIntArgb = ink.color,
        size = ink.width,
        epsilon = 0.1f,
      )
    }

    private fun family(name: String, width: Float, level: Int): BrushFamily {
      val wide = Shading.flat(width)
      // The library lets a tip grow to twice its size, so it starts at half the widest
      val half = wide / width / 2
      val behaviors =
        listOf(
          leans(BrushBehavior.Target.SIZE_MULTIPLIER, a = 2 * width / wide, b = 2f),
          leans(BrushBehavior.Target.OPACITY_MULTIPLIER, a = 1.3f, b = 0.6f),
          Press.by(
            source = BrushBehavior.Source.NORMALIZED_PRESSURE,
            from = 0f,
            to = if (level == 0) 1f else Press.full(level) / 0.75f,
            target = BrushBehavior.Target.OPACITY_MULTIPLIER,
            a = if (level == 0) 0.9f else 0.35f,
            b = if (level == 0) 0.9f else 1.5f,
          ),
        )
      val tip = BrushTip(scaleX = half, scaleY = half, cornerRounding = 1f, behaviors = behaviors)
      val grain =
        BrushPaint.TextureLayer(
          clientTextureId = GRAIN,
          sizeX = Grain.WIDE,
          sizeY = Grain.WIDE,
          sizeUnit = BrushPaint.TextureSizeUnit.STROKE_COORDINATES,
          origin = BrushPaint.TextureOrigin.STROKE_SPACE_ORIGIN,
          mapping = BrushPaint.TextureMapping.TILING,
          wrapX = BrushPaint.TextureWrap.REPEAT,
          wrapY = BrushPaint.TextureWrap.REPEAT,
        )
      val paint =
        BrushPaint(
          textureLayers = listOf(grain),
          colorFunctions = emptyList(),
          selfOverlap = SelfOverlap.ANY,
        )
      return BrushFamily(tip, paint, clientBrushFamilyId = "pencil $name")
    }

    /** Makes what leaning over does. */
    private fun leans(target: BrushBehavior.Target, a: Float, b: Float) =
      Press.by(
        source = BrushBehavior.Source.TILT_IN_RADIANS,
        from = Shading.LEAN,
        to = Shading.FLAT,
        target = target,
        a = a,
        b = b,
      )

    /**
     * Gives a page's strokes, each whole.
     *
     * The pieces a large pencil stroke was saved in are together again. They're next to each other
     * in the PDF, and only the first has the odd number.
     */
    fun whole(page: List<KeyedPdfAnnotation>): List<List<KeyedPdfAnnotation>> {
      val strokes = mutableListOf<MutableList<KeyedPdfAnnotation>>()
      var before: Int? = null // the color of the pencil stroke the last piece belongs to
      for (piece in page) {
        val lead = (piece.annotation as? StampAnnotation)?.let(::lead)
        val color = lead?.and(0xffffff)
        val isMore = lead != null && lead ushr 24 and 1 == 0 && color == before
        if (isMore) strokes.last().add(piece) else strokes.add(mutableListOf(piece))
        before = color
      }
      return strokes
    }

    /** Gives the first layer's color, or nothing when it isn't from a pencil. */
    private fun lead(stamp: StampAnnotation): Int? {
      val colors = stamp.pdfObjects.map { (it as? PathPdfObject)?.brushColor }
      val isMine = colors.all { it != null && it ushr 24 and 1.inv() in covers }
      return if (isMine) colors.firstOrNull() else null
    }
  }
}
