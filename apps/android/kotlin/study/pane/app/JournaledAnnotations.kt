package study.pane.app

import android.graphics.RectF
import androidx.ink.brush.ExperimentalInkCustomBrushApi
import androidx.ink.strokes.Stroke
import androidx.pdf.annotation.content.HighlightAnnotation
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.PathPdfObject.PathInput
import androidx.pdf.annotation.content.PdfAnnotation
import androidx.pdf.annotation.content.StampAnnotation

// What the PDF library has on a page, as the journal writes it down, and back. Nothing is rounded.

/** The highest command of a path that the journal has room for. The library has two: 0 and 1. */
private const val COMMANDS = 0xff

/**
 * Gives it as the journal has it, or nothing when it's of a kind that the journal doesn't know.
 *
 * Everything the app writes is known. A picture that another program put on the page isn't.
 */
internal fun PdfAnnotation.journaled(pen: JournaledMark.Pen? = null): JournaledMark? =
  when (this) {
    is StampAnnotation -> {
      val paths = pdfObjects.map { (it as? PathPdfObject)?.journaled() }
      if (null in paths) {
        null
      } else {
        JournaledMark.Ink(
          page = pageNum,
          bounds = bounds.journaled(),
          paths = paths.filterNotNull(),
          pen = pen,
        )
      }
    }
    is HighlightAnnotation ->
      JournaledMark.Highlight(page = pageNum, boxes = bounds.map { it.journaled() }, color = color)
    else -> null
  }

private fun PathPdfObject.journaled(): JournaledMark.Path? {
  if (inputs.any { it.command !in 0..COMMANDS }) return null
  return JournaledMark.Path(
    color = brushColor,
    width = brushWidth,
    points = inputs.map { JournaledMark.Point(x = it.x, y = it.y, command = it.command) },
  )
}

private fun RectF.journaled() =
  JournaledMark.Box(left = left, top = top, right = right, bottom = bottom)

/** Gives it as the library puts it on a page. */
internal fun JournaledMark.annotation(): PdfAnnotation =
  when (this) {
    is JournaledMark.Ink ->
      StampAnnotation(
        page,
        bounds.rect(),
        paths.map { path ->
          val inputs = path.points.map { PathInput(x = it.x, y = it.y, command = it.command) }
          PathPdfObject(path.color, path.width, inputs)
        },
      )
    is JournaledMark.Highlight -> HighlightAnnotation(page, boxes.map { it.rect() }, color)
  }

/** Gives how the pen made a stroke, as the journal has it. Only the pencil's brush has a name. */
@OptIn(ExperimentalInkCustomBrushApi::class)
internal fun Stroke.pen(): JournaledMark.Pen =
  JournaledMark.Pen(
    brush = brush.family.clientBrushFamilyId,
    color = brush.colorIntArgb,
    size = brush.size,
    epsilon = brush.epsilon,
    inputs =
      List(inputs.size) { n ->
        val its = inputs[n]
        JournaledMark.Input(
          x = its.x,
          y = its.y,
          time = its.elapsedTimeMillis,
          pressure = its.pressure,
          tilt = its.tiltRadians,
          orientation = its.orientationRadians,
        )
      },
  )

private fun JournaledMark.Box.rect() = RectF(left, top, right, bottom)
