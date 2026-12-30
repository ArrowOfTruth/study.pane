package study.pane.app

import android.content.res.Configuration
import android.net.Uri
import android.webkit.WebView
import java.io.File
import org.json.JSONObject

/** The panel, and its parts on screens of their own: what their pages can ask of the app. */
internal class Panel(private val on: Inside) {
  private val context = on.targetContext
  private val screen = on.open(MainActivity::class)
  private val bridge = bridge(screen)

  private fun bridge(of: MainActivity): Any =
    Class.forName("study.pane.app.MainActivity\$Bridge")
      .declaredConstructors
      .first()
      .apply { isAccessible = true }
      .newInstance(of)

  /** Asks this, as the page does. */
  private fun ask(what: String, vararg with: Any?): Any? = Its(bridge).call(what, *with)

  /** Asks this, and gives the text that it answers with. */
  private fun said(what: String, vararg with: Any?): String = Its(bridge).ask(what, *with)

  /** Does all of it. */
  fun run() {
    on.wait("its page", ::isLoaded)
    files()
    notes()
    parts()
    opens()
    asks()
    ends()
    turned()
  }

  private fun isLoaded() = Its(screen).get<WebView>("web").progress == 100

  /** The page has only what it may have of the files. */
  private fun files() {
    val root = Store.here(context)
    val cards = "${Store.CARDS}cards.json"
    val picture = "${Store.CARDS}a.jpg"
    for (path in listOf(cards, picture, MAP, SECRET)) {
      File(root, path).apply { parentFile?.mkdirs() }.writeText(SAYS)
    }
    check(ask("text", cards) == SAYS)
    check(ask("text", MAP) == SAYS)
    check(ask("text", SECRET) == "")
    check(ask("text", "$ANY/none.course.map.html") == "")
    check(ask(PICTURE, picture) == "data:image/jpeg;base64,aXRzIHRleHQ=")
    for (path in listOf("$ANY/a.jpg", cards, "${Store.CARDS}none.jpg")) {
      check(ask(PICTURE, path) == "")
    }
    check(ask("has", cards) == true && ask("has", "none") == false)
    check(said("answers", Inside.WKSHT).endsWith(".answers.pdf"))
    val folder = File(root, "${Store.CARDS}folder.jpg").apply { mkdirs() }
    check(ask(PICTURE, "${Store.CARDS}${folder.name}") == "")
    folder.delete()
    for (what in listOf("stamp", "cardStamp", "sync", "far", "spots", "marks", "edges", "name")) {
      checkNotNull(ask(what)) { "it has no $what" }
    }
    check(ask("update") == "")
    check(said("snapshot").startsWith("{"))
    check(ask("mine", ANY) == "" && ask("files", ANY, ".json") == "[]")
    ask("stampOf", ".json")
  }

  /** What you keep, and what can't be kept. */
  private fun notes() {
    check(ask("keep", ANY, "{}") == true)
    check(ask("mine", ANY) == "{}")
    val folder = File(Store.here(context), "${Store.MINE}${Store.device()}")
    folder.deleteRecursively()
    folder.writeText("in the way")
    check(ask("keep", ANY, "{}") == false)
    check(folder.delete())
    ask("send", ANY)
    ask("say", "Said")
    ask("here", "{}")
    ask("was")
    check(ask("was") == "")
    Its(screen).set("isReopened", true)
    check(ask("was") == "{}")
    ask("marked", "x", "1")
    ask("spotted", "x", "1")
    ask("written", ANY)
    check(ask("note", "none") == "")
  }

  private fun part(id: String): PartActivity {
    val its = on.opens(PartActivity::class) { ask("pop", id, """{"at":1}""") }
    on.wait("$id has begun") { Its(its).find("hasBegun") == true }
    return its
  }

  private fun isOpen(id: String) = "\"$id\"" in said("parts")

  /** The parts: opened, asked, closed by the page or by Android, and ones that aren't any. */
  private fun parts() {
    check(ask("tablet") is Boolean && ask("place") == "null")
    ask("began")
    ask("where", "1")
    ask("left", "1")
    ask("tell", CALENDAR, "1")
    ask("shut", CALENDAR)
    for (id in listOf("Not one", "")) {
      val odd = on.open(PartActivity::class) { setData(Uri.fromParts("pane", id, null)) }
      on.wait("it's no part", odd::isDestroyed)
    }
    val cards = part(CARDS)
    ask("pop", CARDS, "null") // it's in front already
    ask("tell", CARDS, NONE)
    ask("at", "null")
    val theirs = bridge(cards)
    Its(theirs).call("at", "null")
    Its(theirs).call("where", """{"at":2}""")
    Its(theirs).call("tell", "", NONE)
    on.wait("the main one in front") { screen.on() }
    Its(theirs).call("tell", "", NONE)
    ask("shut", CARDS)
    on.wait("it's closed") { !isOpen(CARDS) }
    on.wait("it's gone", cards::isDestroyed)
    val calendar = part(CALENDAR)
    Its(bridge(calendar)).call("left", "null")
    on.wait("it left", calendar::isDestroyed)
    val taken = part("quiz.now")
    on.main { Its(taken).call("onDestroy") }
    check(!isOpen("quiz.now"))
    on.main(taken::finishAndRemoveTask)
    on.wait("it's gone", taken::isDestroyed)
    on.wait("the split is over") { !screen.isInMultiWindowMode && screen.on() }
  }

  /** What the page opens on screens of their own. */
  private fun opens() {
    val front = { on.wait("the panel in front") { screen.on() } }
    ask("pen", "none", "Head")
    ask("open", "none")
    ask("openBeside", "none")
    ask("read", "none", 1, "x", "Title", false, null)
    ask("wksht", "none", "x", false, false, 1)
    ask("web", "javascript:1")
    ask("offer")
    ask("install")
    ask("vids", "{}")
    ask("syncNow")
    on.close(on.opens(VidActivity::class) { ask("vid", "none", 0.0) })
    front()
    on.close(on.opens(DriveActivity::class) { ask("settings") })
    front()
    on.close(on.opens(DriveActivity::class) { ask("drive") })
    front()
    on.close(on.opens(WkshtActivity::class) { ask("pen", NOTE, "Head") })
    front()
    for (isWhole in listOf(true, true, false)) ask("whole", isWhole)
  }

  /** It asks once about a wksht that changed in two places, and again only when you ask. */
  private fun asks() {
    ask("choose", true)
    val both = Asks.question(here = "a", there = "b")
    val done = Asks.question(here = "a", there = "b").put("pick", "mine")
    Asks.take(context, mapOf("$ANY/a.wksht.pdf" to done, Inside.WKSHT to both))
    for (isAgain in listOf(true, false, true)) {
      ask("choose", isAgain)
      on.waitForIdleSync()
      if (isAgain) on.press(LATER) else check(!on.has(LATER)) { "it asks again unasked" }
      while (on.has(LATER)) on.press(LATER) // the page may just have asked too
    }
    Asks.take(context, emptyMap())
  }

  /** Android ends what draws the page: it starts over, also in the background. */
  private fun ends() {
    val web = { Its(screen).get<WebView>("web") }
    val first = web()
    val client = on.main { first.webViewClient }
    Inside.gone(on, first)
    check(web() !== first) { "the same page is there" }
    Inside.gone(on, first, client)
    on.wait("its page again", ::isLoaded)
    val settings = on.opens(DriveActivity::class) { ask("settings") }
    on.wait("in the background") { !screen.on() }
    Inside.gone(on, web())
    check(Its(screen).find("isUnread") == true)
    on.main { Its(screen).call("look") }
    on.close(settings)
    on.wait("its page once more") { screen.on() && isLoaded() }
    on.main { Its(screen).call("look") }
    on.wait("it's seen") { Its(screen).find("tries") == 0 }
  }

  /** Back goes from a chapter to the list first, and then out. Then nothing asks it anymore. */
  private fun turned() {
    on.main { screen.onConfigurationChanged(Configuration(screen.resources.configuration)) }
    MainActivity.poke()
    on.main { Its(screen).get<Runnable>("others").run() }
    on.close(screen)
    on.main {
      for (name in listOf("look", "refresh", "onBackPressed")) Its(screen).call(name)
      screen.run("1")
      Its(screen).call("again", "it's closed")
    }
    check(JSONObject(Store.spotted(context)).length() == 0)
  }

  private companion object {
    const val ANY = "test.999"
    const val CALENDAR = "calendar"
    const val CARDS = "cards"
    const val LATER = "Later"
    const val MAP = "$ANY/a.concept.map.html"
    const val NONE = """{"what":"none"}"""
    const val PICTURE = "picture"
    const val SAYS = "its text"
    const val SECRET = "$ANY/secret.txt"
    const val NOTE = "test.999/product/notes/lec/2026.12.22/test.999.2026.12.22.notes.pdf"
  }
}
