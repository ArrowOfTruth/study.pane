package study.pane.app

import android.graphics.RectF
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.PathPdfObject.PathInput
import androidx.pdf.annotation.content.PdfObject

/**
 * Says whether any side of its outlines is what's looked for.
 *
 * The test gets where a side begins and where it ends: x, y, x, y. Each outline is closed at its
 * end.
 */
internal inline fun PathPdfObject.anySide(test: (Float, Float, Float, Float) -> Boolean): Boolean {
  var from: PathInput? = null
  var last: PathInput? = null
  for (corner in inputs) {
    val isStart = corner.command == PathInput.MOVE_TO
    val to = if (isStart) from else corner
    if (last != null && to != null && test(last.x, last.y, to.x, to.y)) return true
    if (isStart) from = corner
    last = corner
  }
  return last != null && from != null && test(last.x, last.y, from.x, from.y)
}

/** Gives the box around all their ink, or nothing when they have none. */
internal fun List<PdfObject>.bounds(): RectF? {
  var bounds: RectF? = null
  for (shape in this) {
    for (corner in (shape as? PathPdfObject)?.inputs.orEmpty()) {
      val its = bounds
      if (its == null) {
        bounds = RectF(corner.x, corner.y, corner.x, corner.y)
      } else {
        its.union(corner.x, corner.y)
      }
    }
  }
  return bounds
}
