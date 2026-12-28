package study.pane.app

import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.webkit.WebView
import java.io.File
import java.io.IOException
import org.json.JSONArray
import org.json.JSONObject

/** Reading a book's chapter, and a map: what's odd about where they lead, and what isn't there. */
internal class Reading(private val on: Inside) {
  private val context = on.targetContext
  private val book = File(Store.here(context), BOOK)

  /** Does all of it. */
  fun run() {
    Inside.pdf(book, Color.RED, Color.WHITE, Color.BLUE, Color.WHITE, Color.GREEN)
    val none = on.open(ReadActivity::class)
    on.wait("no book, no screen", none::isDestroyed)
    alone()
    sections()
    lit()
    unopened()
    maps()
  }

  private fun read(more: Intent.() -> Unit): ReadActivity {
    val screen =
      on.open(ReadActivity::class) {
        putExtra("path", BOOK)
        more()
      }
    on.wait("the book opened", page(screen)::isSettled)
    return screen
  }

  private fun page(screen: ReadActivity) = Its(screen).get<Page>("page")

  private fun says(screen: ReadActivity, words: String) {
    on.wait(words) { on.find(screen.window.decorView, words) != null }
  }

  /** A section that's in no list, and one that has no key at all. */
  private fun alone() {
    val screen = read { putExtra(KEY, NONE).putExtra("title", "A section") }
    says(screen, "A section")
    on.press("Mark completed")
    check(JSONObject(Store.waiting(context)).has(NONE))
    on.press("Completed")
    on.press("Search")
    on.wait("the search") { page(screen).isTextSearchActive }
    on.main { screen.onBackPressedDispatcher.onBackPressed() }
    on.wait("no search") { !page(screen).isTextSearchActive }
    on.main { screen.onBackPressedDispatcher.onBackPressed() }
    on.wait("the book closed", screen::isDestroyed)
    val other = read { putExtra("page", 99) }
    check(on.main { page(other).now } == 0)
    on.close(other)
  }

  private fun section(n: Int, first: Int, last: Int) =
    JSONObject()
      .put(KEY, "test.999|r$n")
      .put("title", "Section $n")
      .put("first", first)
      .put("last", last)
      .put("turn", n)

  /** The bar says which section you're in, and marks that one. */
  private fun sections() {
    val all = JSONArray(listOf(section(1, first = 1, last = 2), section(2, first = 3, last = 4)))
    val its =
      JSONObject()
        .put("test.999|r1", JSONObject().put("of", "test.999|b"))
        .put("test.999|r9", JSONObject().put("of", NONE))
        .put("test.999|b", JSONObject().put("sections", all).put("wksht", Inside.WKSHT))
    Store.vids(context, "$its")
    on.close(read { putExtra(KEY, "test.999|r9") })
    val screen = read { putExtra(KEY, "test.999|r1").putExtra("page", 1) }
    val page = page(screen)
    on.main { page.go(2) }
    says(screen, "Section 2")
    on.press("Mark completed")
    check(JSONObject(Store.waiting(context)).has("test.999|r2"))
    on.main { page.go(4) } // in no section
    on.wait("the last page") { page.now == 4 }
    on.main { page.go(3) }
    on.wait("the section's second page") { page.now == 3 && page.isSettled() }
    val wksht = on.opens(WkshtActivity::class) { on.press("Wksht") }
    on.wait("the wksht, with the book") { wksht.desk?.run { sheet.isReady } == true }
    on.wait("the book by itself closed", screen::isDestroyed)
    on.close(wksht)
  }

  /** What a flashcard points to stands out, and comes back when you ask for it. */
  private fun lit() {
    on.close(read { putExtra("marks", "[[1,2]]").putExtra("page", 2) })
    val marks = "[[0.1,0.5,0.4,0.55],[0.1,0.6,0.4,0.65]]"
    val screen = read { putExtra("marks", marks).putExtra("page", 3) }
    val page = page(screen)
    on.wait("the page with the spot") { page.now == 2 }
    on.press(LIGHT)
    check(!on.main { page.isLit })
    on.press(LIGHT)
    on.main { page.go(0) }
    on.wait("another page") { page.now == 0 && page.isSettled() }
    on.press(LIGHT)
    on.press(LIGHT)
    on.wait("back at the spot") { page.now == 2 && page.isLit }
    on.main {
      page.isTextSearchActive = true
      page.light(on = true)
    }
    on.waitForIdleSync()
    on.main { page.isTextSearchActive = false }
    on.main { page.onLoadDocumentError(IOException("broken")) }
    on.close(screen)
  }

  /** A page that isn't on a screen: nothing it's asked fails. */
  private fun unopened() {
    on.main {
      val page = Page()
      page.at(Page())
      page.go(3)
      check(page.first == 4 && !page.isSettled())
      check(!page.marks(null, 1) && page.marks("[[0,0,1,1]]", 1))
      page.light(on = true)
      page.light(on = false)
      page.keep()
      Its(page).call("top")
    }
  }

  /** A map's links: to the web, a readme, another file, out of the folder, and to nothing. */
  private fun maps() {
    val none = on.open(MapActivity::class)
    on.wait("no map, no screen", none::isDestroyed)
    val map = File(Store.here(context), "test.999/a.course.map.html")
    map.writeText("Map")
    val screen = on.open(MapActivity::class) { putExtra("path", "test.999/${map.name}") }
    val to = { its: Uri -> on.main<Unit> { Its(screen).call("follow", its) } }
    to(Uri.parse("mailto:nobody"))
    to(Uri.fromFile(File(map.parentFile, "readme.md")))
    to(Uri.fromFile(File("/system/build.prop")))
    to(Uri.fromFile(File(map.parentFile, "none.pdf")))
    to(Uri.Builder().scheme("file").path("/a\u0000b").build())
    to(Uri.fromParts("file", "x", null))
    val web = Its(screen).get<WebView>("web")
    Inside.gone(on, web)
    on.wait("the map starts over", screen::isDestroyed)
  }

  private companion object {
    const val BOOK = "test.999/source/reading/test/chapters/a.book.pdf"
    const val KEY = "key"
    const val LIGHT = "Highlight"
    const val NONE = "test.999|none"
  }
}
