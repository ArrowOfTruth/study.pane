package study.pane.app

import android.graphics.RectF
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.PathPdfObject.PathInput
import androidx.pdf.annotation.content.StampAnnotation

/** Makes an outline from its corners: x, y, x, y, and so on. */
internal fun outline(vararg at: Float): List<PathInput> =
  at.toList().chunked(size = 2).mapIndexed { i, (x, y) ->
    PathInput(x, y, if (i == 0) PathInput.MOVE_TO else PathInput.LINE_TO)
  }

/** Makes the outline of a box. */
internal fun box(left: Float, top: Float, right: Float, bottom: Float): List<PathInput> =
  outline(left, top, right, top, right, bottom, left, bottom)

/** Makes a stroke as the app saves one: a shape for each of its colors. */
internal fun stroke(vararg shapes: Pair<Int, List<PathInput>>): StampAnnotation {
  val corners = shapes.flatMap { it.second }
  val bounds =
    RectF(
      left = corners.minOf { it.x },
      top = corners.minOf { it.y },
      right = corners.maxOf { it.x },
      bottom = corners.maxOf { it.y },
    )
  return StampAnnotation(0, bounds, shapes.map { (color, line) -> PathPdfObject(color, 1f, line) })
}

/** Makes a black stroke of one outline. */
internal fun stroke(line: List<PathInput>): StampAnnotation = stroke(BLACK to line)

/** Gives each its name: "0", "1", and so on. */
internal fun named(vararg strokes: StampAnnotation): List<KeyedPdfAnnotation> =
  strokes.mapIndexed { i, its ->
    KeyedPdfAnnotation("$i", its)
  }

internal const val BLACK: Int = 0xff shl 24
