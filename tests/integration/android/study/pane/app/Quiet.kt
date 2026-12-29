package study.pane.app

import android.content.Intent
import java.io.File

/**
 * What moves by itself on a wksht, and what never does.
 *
 * No page turns under the pen, a copy that's only to look at goes nowhere, and a book that can't be
 * had says why.
 */
internal class Quiet(private val on: Inside) {
  private val context = on.targetContext

  /** Does all of it. */
  fun run() {
    Docked.lists(context)
    pen()
    copy()
    far()
  }

  private fun open(more: Intent.() -> Unit): WkshtActivity {
    val screen = on.open(WkshtActivity::class, more)
    on.wait("the wksht") { screen.desk?.run { sheet.isReady && sheet.isSized() } == true }
    return screen
  }

  private fun beside(key: String): WkshtActivity = open {
    putExtra(PATH, Inside.WKSHT).putExtra(Docked.ID, key).putExtra(Docked.BESIDE, true)
  }

  /** While you write, the book you turn takes the wksht nowhere. It's seen to once you stop. */
  private fun pen() {
    val screen = beside(Docked.BOOK)
    val desk = checkNotNull(screen.desk)
    val book = on.until("the book") { (desk.side.film as? Book)?.takeIf(Book::isReady) }
    on.wait("both at rest") {
      desk.together.turn()
      Its(desk.together).find(SENT) == null && desk.sheet.page() == 0
    }
    on.main {
      desk.rest.touch() // or the wksht follows before the pen is there
      book.go(4)
    }
    on.wait("the book's page") {
      desk.rest.touch()
      book.now() == 4
    }
    val stays = { what: String, begins: () -> Unit ->
      on.main {
        begins()
        desk.together.turn()
        check(Its(desk.together).find(SENT) == null) { "it went on while $what" }
      }
    }
    stays("you had only just written") { desk.rest.touch() }
    stays("the pen was over the page") {
      desk.rest.forget()
      desk.rest.hover()
    }
    stays("the pen was down") {
      Its(desk.rest).set("hovered", 0L)
      desk.rest.isDown = true
    }
    check(desk.sheet.page() == 0) { "the page turned under the pen" }
    on.main { desk.rest.isDown = false }
    on.wait("the wksht's page, once the pen is gone") { desk.sheet.page() == 3 }
    on.close(screen)
  }

  /** A copy to look at stays as it is, whatever is opened on the computer. */
  private fun copy() {
    val its = File(context.cacheDir, "copy.pdf")
    checkNotNull(Store.file(context, Inside.WKSHT)).copyTo(its, overwrite = true)
    val screen = open { putExtra("copy", its.path).putExtra("vid", true) }
    val desk = checkNotNull(screen.desk)
    val path = Inside.WKSHT.replace(oldValue = "part.01", newValue = "part.02")
    val there = Follow.Vid(key = Docked.OTHER, path = path, page = 1, isDone = false)
    on.main {
      Follow.acted = null
      Its(Follow).set(NOW, there)
      desk.rest.forget()
      desk.together.turn()
    }
    on.wait("everything saved") { desk.saves.isDone() }
    on.waitForIdleSync()
    check(Follow.acted == null && !screen.isFinishing) { "another wksht took the copy's place" }
    on.main { Its(Follow).set(NOW, null) }
    on.close(screen)
    check(its.delete())
  }

  /** A book that isn't on this device, and can't come either: its window says so. */
  private fun far() {
    val here = File(Store.here(context), Docked.FILE)
    val aside = File(context.cacheDir, "a.book")
    check(here.renameTo(aside))
    val screen = beside(Docked.BOOK)
    val words = "That file isn't on this device yet."
    on.wait("why there's no book") { on.find(screen.window.decorView, words) != null }
    check(aside.renameTo(here))
    on.close(screen)
  }

  private companion object {
    const val NOW = "now"
    const val PATH = "path"
    const val SENT = "sent"
  }
}
