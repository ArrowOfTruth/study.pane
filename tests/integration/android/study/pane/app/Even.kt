package study.pane.app

import android.content.Context
import android.view.MotionEvent
import android.view.View
import androidx.pdf.R as ViewerR

/** Writing with pressure sensitivity off: the pencil draws, and it's there after a save. */
internal class Even(private val on: Inside) {
  /** Does all of it. */
  fun run() {
    val kept = on.targetContext.getSharedPreferences("wksht.pens", Context.MODE_PRIVATE)
    on.main { Press.set(kept, 0) }
    val pen = Penned(on)
    val desk = pen.desk
    on.main { Its(desk.pens).call("use", Ink.first(Ink.LEAD)) }
    val page = on.main { pen.sheet.part<View>(ViewerR.id.pdfContentLayout) }
    val line = arrayOf(200f to 300f, 300f to 300f, 400f to 320f, 500f to 300f)
    pen.drag(*line, end = MotionEvent.ACTION_UP) { desk.hand.onTouch(page, it) }
    on.wait("the pencil at rest") { !pen.sheet.isDrawing() }
    pen.rests()
    val there = strokes(pen)
    check(there == 1) { "there are $there strokes, and not the one that was drawn" }
    on.main { desk.saves.save() }
    on.wait("it's saved") { desk.saves.isDone() && !pen.sheet.isChanged() }
    on.close(pen.screen)
    val again = Penned(on)
    val left = strokes(again)
    check(left == 1) { "after a save there are $left strokes" }
    on.close(again.screen)
  }

  /** Gives how many the pencil drew: one can be in several pieces. */
  private fun strokes(pen: Penned): Int = Pencil.whole(pen.all()).size
}
