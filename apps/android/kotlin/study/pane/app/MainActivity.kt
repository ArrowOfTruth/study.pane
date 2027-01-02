package study.pane.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Rect
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.content.edit
import androidx.core.graphics.createBitmap
import java.io.File
import java.io.IOException
import java.lang.ref.WeakReference
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.min

/**
 * The study pane's main screen.
 *
 * The pane's own page draws it from the snapshot the computer writes. Progress made here goes in
 * this device's own progress file.
 */
internal open class MainActivity : Activity() {
  private var web: WebView? = null

  /** How high Android's own bars are above the page and under it, where the light goes on. */
  @Volatile private var edges = "[0,0]"

  /** Whether what's open has the whole screen. */
  @Volatile private var isWhole = false

  /** Android had closed it, and opens it again where it was. Not you: then it's on the calendar. */
  @Volatile private var isReopened = false

  /** The version last asked about, so saying Later is enough until the app is opened anew. */
  private var offered = 0L

  /** Which wkshts were asked about already, so Back leaves them until the app is opened anew. */
  private val asked = mutableSetOf<String>()

  /** A question is open: the next one waits until it's closed, never over it. */
  private var isAsking = false

  /**
   * Your answer opens another screen: the next question waits until you're back.
   *
   * That's the one that compares two versions, or Android's own that installs.
   */
  private var isGoing = false

  // Now and then nothing of the page was on the screen after a long time in the background, only
  // the light behind it, until the app was closed for good (the user, 2026.12.26). Android can
  // take away what draws it, or what it drew, without saying so. So each time you come back,
  // what's really on the screen is looked at, and when that's nothing, the page starts over.
  private val later = Handler(Looper.getMainLooper())
  private var isInFront = false

  /** The page only began to load, so it may take a while. */
  private var isFresh = false

  /** It has to load when you come back: in the background Android would only end it again. */
  private var isUnread = false

  /** How often it started over since it could last be seen. */
  private var tries = 0

  /** Something was kept from here: the others show it too. */
  private val others = Runnable {
    for (screen in all) if (screen != this && !screen.isDestroyed) screen.refresh()
    Typed.typedOn()
  }

  /** A vid was opened on the computer: its wksht comes up. */
  private val vid = Runnable { Opener.follow(this, Follow.vid()) }
  private val synced = Runnable { run("window.synced && synced()") }

  /** Marks its own among what waits. */
  private val looks = Any()

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    isReopened = savedInstanceState != null
    val page = page()
    web = page
    Look.behind(this, page)
    page.loadUrl(url())
    isFresh = true
    all.add(this)
  }

  // ---- a part of the panel on a screen of its own (PartActivity): what's different there

  /** Gives the part this screen is for, or nothing: then it's the main one. */
  open fun part(): String = ""

  /** Hears that its page has everything. */
  open fun began() {}

  /** Gives where you were in the part, for its page. */
  open fun mine(): String = "null"

  /** Hears where you are in the part. */
  open fun where(at: String) {}

  /** Hears that its page has saved everything, and where you are in it. */
  open fun left(at: String) {}

  /** Goes away. */
  open fun away() {
    finish()
  }

  private fun url() = if (part().isEmpty()) PAGE else "$PAGE?part=${part()}"

  /** Says whether it's in front. */
  fun on(): Boolean = isInFront

  /** Has its page run this. */
  fun run(script: String) {
    runOnUiThread { if (!isDestroyed) web?.evaluateJavascript(script, null) }
  }

  /** Says whether the whole screen is a tablet's, however little of it this one has now. */
  private fun isTablet(): Boolean {
    val screen = windowManager.maximumWindowMetrics.bounds
    return min(screen.width(), screen.height()) >= Look.px(this, Look.SMALL.toFloat())
  }

  /** Makes what shows the page: a new one each time it starts over (again). */
  @SuppressLint("SetJavaScriptEnabled") // the page is the app's own, and can't reach the network
  private fun page(): WebView {
    val page = WebView(this)
    page.overScrollMode = View.OVER_SCROLL_NEVER
    page.settings.javaScriptEnabled = true
    page.settings.domStorageEnabled = true // the chapter shown last
    page.settings.blockNetworkLoads = true
    page.settings.setSupportZoom(false) // only a PDF's pages zoom
    // Android's own least is before the device's larger text: a month's words couldn't stay small
    page.settings.minimumFontSize = 1
    page.settings.minimumLogicalFontSize = 1
    page.addJavascriptInterface(Bridge(), "device")
    page.webViewClient =
      object : WebViewClient() {
        // Only ever this page
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

        // Or the whole app would end with it
        override fun onRenderProcessGone(
          view: WebView,
          detail: RenderProcessGoneDetail,
        ): Boolean {
          if (view == web) again("Android ended what draws it")
          return true
        }
      }
    // Not see-through: that is slow to draw, and stops a virtual tablet
    page.setBackgroundColor(getColor(R.color.bg))
    page.addOnLayoutChangeListener { view, _, top, _, bottom, _, _, _, _ ->
      val density = resources.displayMetrics.density
      val under = ((view.parent as View).height - bottom) / density
      val now = "[${top / density},$under]"
      if (now != edges) {
        edges = now
        page.evaluateJavascript("window.edges && edges()", null)
      }
    }
    return page
  }

  private fun soon() {
    later.removeCallbacksAndMessages(looks)
    later.postDelayed(::look, looks, if (isFresh) 12_000 else 2_500)
    isFresh = false
  }

  /**
   * Starts the page over, where you were.
   *
   * The second time it's from the start, in case the place itself is what's wrong.
   */
  private fun again(why: String) {
    val old = web ?: return
    Log.w("pane", "the page starts over: $why")
    tries++
    isReopened = tries < 2
    val all = old.parent as ViewGroup
    val page = page()
    web = page
    all.removeView(old)
    old.destroy()
    val match = ViewGroup.LayoutParams.MATCH_PARENT
    all.addView(page, ViewGroup.LayoutParams(match, match))
    isFresh = true
    if (isInFront) {
      page.loadUrl(url())
      soon()
    } else {
      isUnread = true
    }
  }

  private fun look() {
    val page = web ?: return
    val at = IntArray(2)
    page.getLocationInWindow(at)
    val (left, top) = at
    val place = Rect(left, top, left + page.width, top + page.height)
    if (!isInFront || place.width() < LEAST || place.height() < LEAST) return
    val bitmap = createBitmap(width = place.width() / 2, height = place.height() / 2)
    val then = PixelCopy.OnPixelCopyFinishedListener { result ->
      val isThere = result != PixelCopy.SUCCESS || drawn(bitmap)
      bitmap.recycle()
      if (isThere) {
        tries = 0
      } else if (isInFront && tries < 2) {
        again("nothing of it was on the screen")
      }
    }
    PixelCopy.request(window, place, bitmap, then, later)
  }

  override fun onResume() {
    super.onResume()
    if (part().isEmpty()) last = WeakReference(this)
    Look.bars(this, !isWhole)
    isInFront = true
    isGoing = false
    if (isUnread) {
      isUnread = false
      web?.loadUrl(url())
    } else {
      refresh()
    }
    soon()
    Sync.watch.add(synced)
    Sync.look(this)
    if (part().isEmpty()) Follow.start(this, vid)
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    run(Typed.front(hasFocus))
  }

  override fun onPause() {
    isInFront = false
    later.removeCallbacksAndMessages(looks)
    web?.evaluateJavascript("window.leaving && leaving()", null)
    if (part().isEmpty()) Follow.stop(vid)
    Sync.watch.remove(synced)
    super.onPause()
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    placed()
  }

  override fun onStop() {
    super.onStop()
    hidden()
  }

  /** Hears that Android gave it another place or size. */
  protected open fun placed() {
    Half.mainPlaced(this)
  }

  /** Hears that it can't be seen anymore. */
  protected open fun hidden() {
    Half.mainHidden()
  }

  override fun onDestroy() {
    all.remove(this)
    later.removeCallbacks(others)
    if (last.get() === this) last.clear()
    web?.destroy()
    super.onDestroy()
  }

  private fun refresh() {
    web?.evaluateJavascript("window.refresh && refresh(true)", null)
  }

  // On a phone, it goes from a chapter to the list first
  @Suppress("DEPRECATION", "OVERRIDE_DEPRECATION") // the new way shows how it would go, moving
  @SuppressLint("GestureBackNavigation", "MissingSuperCall") // away() finishes it
  override fun onBackPressed() {
    web?.evaluateJavascript("!!(window.goBack && goBack())") { did -> if (did != "true") away() }
  }

  /** Says whether a question can open now: only one at a time, and only on this screen. */
  private fun canAsk() = isInFront && !isAsking && !isGoing && !isFinishing

  /**
   * Asks whether to install the newer version that's here, in line with the other questions.
   *
   * The page's Update button stays for later.
   */
  private fun offer() {
    if (!canAsk()) return
    val newer = Update.newer(this) ?: return
    if (newer.code == offered) return
    offered = newer.code
    isAsking = Update.ask(this, ::closed)
  }

  /** Hears that a question is closed, and asks the next. on: the answer opens another screen. */
  private fun closed(on: Boolean) {
    isAsking = false
    isGoing = on
    choose(again = false)
    offer()
  }

  private fun settings() {
    val intent = Intent(this, DriveActivity::class.java)
    startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION))
  }

  /**
   * Asks about the wkshts that changed in two places, one after the other.
   *
   * The next question opens once the one before is closed, so a tap never counts for one that just
   * came over it. While another screen is in front it waits: the page asks for it again when you're
   * back. again: also about the ones you left for later.
   */
  private fun choose(again: Boolean) {
    if (again) isGoing = false // you asked for it here, so no other screen opened
    if (!canAsk()) return
    if (again) asked.clear()
    val questions = Asks.all(this)
    val next =
      questions.keys().asSequence().firstOrNull { path ->
        val its = questions.optJSONObject(path)
        val isOpen = its?.has("pick") == false
        isOpen && asked.add(path + its.optString("here") + its.optString("there"))
      } ?: return
    isAsking = true
    Opener.choose(
      activity = this,
      path = next,
      question = questions.optJSONObject(next),
      closed = ::closed,
    )
  }

  /** Has the main page do something for a part's, and brings it to the front. */
  private fun tellMain(what: String) {
    val main = main()
    if (main?.isInFront != true) {
      startActivity(
        Intent(this, MainActivity::class.java)
          .addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or
              Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT or
              Intent.FLAG_ACTIVITY_NO_ANIMATION,
          ),
      )
    }
    main?.run("window.called && called($what)")
  }

  /** What the page can ask for (apps/android/page/tablet.ts), besides what every page can. */
  private inner class Bridge : Yours(this@MainActivity) {
    private val screen = this@MainActivity

    /** Gives how high Android's own bars are. */
    @JavascriptInterface fun edges(): String = edges

    /** Says how syncing with OneDrive is going (Sync.status). */
    @JavascriptInterface fun sync(): String = Sync.status(screen)

    /** Gives what isn't here but can be had from OneDrive. */
    @JavascriptInterface fun far(): String = Lent.far(screen, Drive.signedIn(screen))

    /** Syncs now, whenever the last time was: whatever changed, as OneDrive says it. */
    @JavascriptInterface
    fun syncNow() {
      Sync.kick(screen, false)
    }

    /** Has Android's own bars go away, for something on the whole screen, or come back. */
    @JavascriptInterface
    fun whole(on: Boolean) {
      if (on == isWhole) return
      isWhole = on
      runOnUiThread { Look.bars(screen, !on) }
    }

    // a part of the panel on a screen of its own

    /** Says whether the whole screen is a tablet's. */
    @JavascriptInterface fun tablet(): Boolean = isTablet()

    /** Gives the parts that have a screen. */
    @JavascriptInterface fun parts(): String = PartActivity.parts()

    /** Gives a part its own screen. */
    @JavascriptInterface
    fun pop(id: String, where: String) {
      runOnUiThread { PartActivity.show(screen, id, where) }
    }

    /** Closes a part's screen. */
    @JavascriptInterface
    fun shut(id: String) {
      PartActivity.shut(id)
    }

    /** Asks something of a part's page, or of the main one. */
    @JavascriptInterface
    fun tell(id: String, what: String) {
      runOnUiThread { if (id.isEmpty()) tellMain(what) else PartActivity.call(screen, id, what) }
    }

    /** Hears that the main page went to another chapter. */
    @JavascriptInterface
    fun at(at: String) {
      if (part().isEmpty()) PartActivity.all("window.atNow && atNow($at)")
    }

    /** Gives where you were in a part. */
    @JavascriptInterface fun place(): String = screen.mine()

    /** Hears that the page has everything. */
    @JavascriptInterface
    fun began() {
      runOnUiThread { screen.began() }
    }

    /** Hears where you are in a part. */
    @JavascriptInterface
    fun where(at: String) {
      screen.where(at)
    }

    /** Hears that a part's page has saved everything. */
    @JavascriptInterface
    fun left(at: String) {
      runOnUiThread { screen.left(at) }
    }

    /** Opens a file on a screen of its own, beside this one. */
    @JavascriptInterface
    fun openBeside(path: String) {
      runOnUiThread { Opener.open(screen, path, Intent().putExtra("apart", true)) }
    }

    /** Opens Settings, at syncing. */
    @JavascriptInterface
    fun drive() {
      runOnUiThread { screen.settings() }
    }

    /** Asks about a wksht that changed in two places. */
    @JavascriptInterface
    fun choose(again: Boolean) {
      runOnUiThread { screen.choose(again) }
    }

    /** Gives the snapshot, or nothing when it isn't there. */
    @JavascriptInterface fun snapshot(): String = text(Store.file(screen, Store.SNAPSHOT))

    /**
     * Gives something that changes when the snapshot does, or a newer version of the app is here.
     */
    @JavascriptInterface
    fun stamp(): String =
      listOf(Store.SNAPSHOT, Update.OURS).joinToString(",") { path ->
        val file = Store.file(screen, path)
        "${file?.lastModified() ?: 0},${file?.length() ?: 0}"
      }

    /**
     * Gives the text of a map or a study guide, for the page to show beside a chapter.
     *
     * Or of the list of flashcards. Of nothing else.
     */
    @JavascriptInterface
    fun text(path: String): String {
      val isOpen = PAGES.any(path::endsWith) || path == "${Store.CARDS}cards.json"
      return text(if (isOpen) Store.file(screen, path) else null)
    }

    private fun text(file: File?): String =
      try {
        file?.let(Store::text).orEmpty()
      } catch (_: IOException) {
        ""
      }

    /** Gives a flashcard's picture, as an address that has all of it. */
    @JavascriptInterface
    fun picture(path: String): String {
      if (!path.startsWith(Store.CARDS) || !path.endsWith(".jpg")) return ""
      val file = Store.file(screen, path) ?: return ""
      return try {
        "data:image/jpeg;base64," + Base64.getEncoder().encodeToString(file.readBytes())
      } catch (_: IOException) {
        ""
      }
    }

    /** Gives something that changes when the list of flashcards does. */
    @JavascriptInterface fun cardStamp(): String = Store.cardStamp(screen)

    /** Gives which classes have something written with the pen (Note). */
    @JavascriptInterface fun written(folder: String): String = Note.written(screen, folder)

    /** Opens one to write in, with this at the top of its pages. */
    @JavascriptInterface
    fun pen(path: String, head: String) {
      runOnUiThread { Note.open(screen, path, head) }
    }

    /** Gives a small picture of the first page of one, as an address, or nothing. */
    @JavascriptInterface fun note(path: String): String = Sheets.picture(screen, path)

    // Without telling OneDrive yet
    @JavascriptInterface
    override fun keep(course: String, text: String): Boolean {
      val isKept = super.keep(course, text)
      if (isKept) {
        later.removeCallbacks(others)
        later.postDelayed(others, 250)
      }
      return isKept
    }

    /** Says whether a file is here. */
    @JavascriptInterface fun has(path: String): Boolean = Store.file(screen, path) != null

    /** Opens a file. */
    @JavascriptInterface
    fun open(path: String) {
      runOnUiThread { Opener.open(screen, path) }
    }

    /** Opens a book at a page. */
    @JavascriptInterface
    fun read(path: String, page: Int, key: String, title: String, done: Boolean, marks: String?) {
      val more =
        Intent()
          .putExtra("page", page)
          .putExtra("key", key)
          .putExtra("title", title)
          .putExtra("done", done)
          .putExtra("marks", marks)
      runOnUiThread { Opener.open(screen, path, more) }
    }

    /** Keeps the list of vids, for the wksht screen. */
    @JavascriptInterface
    fun vids(all: String) {
      Store.vids(screen, all)
    }

    /** Plays a vid. */
    @JavascriptInterface
    fun vid(key: String, at: Double) {
      runOnUiThread { Opener.vid(screen, key, at) }
    }

    /**
     * Gives how far you got in the vids played here, and isn't written down yet.
     *
     * It's {"<key>": "{at, length, pieces, when}"}.
     */
    @JavascriptInterface fun spots(): String = Store.spotted(screen)

    /** Hears that one of those is written down. */
    @JavascriptInterface
    fun spotted(key: String, was: String) {
      Store.spotted(screen, key, was)
    }

    /** Opens a wksht. */
    @JavascriptInterface
    fun wksht(path: String, key: String, done: Boolean, vid: Boolean, page: Int) {
      runOnUiThread {
        Opener.wksht(
          activity = screen,
          path = path,
          key = key,
          done = done,
          vid = vid,
          more = Intent().putExtra("page", page),
        )
      }
    }

    /** Gives where a wksht's answers are, or would be. */
    @JavascriptInterface fun answers(wksht: String): String = Store.answersOf(wksht)

    /** Opens a page of the web. */
    @JavascriptInterface
    fun web(url: String) {
      runOnUiThread { Opener.web(screen, url) }
    }

    /** Opens Settings. */
    @JavascriptInterface
    fun settings() {
      runOnUiThread { screen.settings() }
    }

    /**
     * Gives what was marked done on the wksht screen and isn't written down yet.
     *
     * It's {"<key>": "1 <ms>"}, or 0 for not done.
     */
    @JavascriptInterface fun marks(): String = Store.waiting(screen)

    /** Hears that one of those is written down. */
    @JavascriptInterface
    fun marked(key: String, was: String) {
      Store.marked(screen, key, was)
    }

    /**
     * Keeps where you are in it (whereabouts() in main.ts), each time you leave.
     *
     * An update closes the app, and Android may at any time.
     */
    @JavascriptInterface
    fun here(at: String) {
      spot().edit(commit = true) {
        putString("at", at)
        putLong("version", Update.code(screen))
        putLong("when", System.currentTimeMillis())
      }
    }

    /**
     * Gives where you were, if you should be there again.
     *
     * That's when the app was updated since, or Android closed it less than half an hour ago. It's
     * asked once, as it opens.
     */
    @JavascriptInterface
    fun was(): String {
      val isRecent = System.currentTimeMillis() - spot().getLong("when", 0) < HALF_AN_HOUR
      val isUpdated = Update.code(screen) != spot().getLong("version", 0)
      val isBack = isReopened && isRecent || isUpdated
      isReopened = false
      return if (isBack) spot().text("at") else ""
    }

    private fun spot(): SharedPreferences = getSharedPreferences("here", Context.MODE_PRIVATE)

    /** Gives the version waiting to be installed, or nothing. */
    @JavascriptInterface fun update(): String = Update.newer(screen)?.versionName.orEmpty()

    /** Asks whether to install it. */
    @JavascriptInterface
    fun offer() {
      runOnUiThread { screen.offer() }
    }

    /** Installs it. */
    @JavascriptInterface
    fun install() {
      runOnUiThread { Opener.open(screen, Update.OURS) }
    }
  }

  companion object {
    private const val PAGE = "file:///android_asset/page/app.html"
    private const val HALF_AN_HOUR = 1_800_000L
    private const val LEAST = 9
    private val PAGES = listOf(".concept.map.html", ".course.map.html", ".study.guide.html")

    /** Every screen there is, the parts' too. */
    private val all = ConcurrentHashMap.newKeySet<MainActivity>()
    private var last = WeakReference<MainActivity>(null)

    /** Gives the main one, if there is one. */
    fun main(): MainActivity? = last.get()

    /**
     * Has the page write down what was just marked on the wksht screen.
     *
     * If it isn't there, it does when it next opens.
     */
    fun poke() {
      for (screen in all) {
        screen.runOnUiThread {
          if (!screen.isDestroyed) screen.refresh()
          if (screen.on()) Opener.aside(screen)
        }
      }
    }

    /** Has every page show a note that was typed on beside its written part. */
    fun typedOn() {
      for (screen in all) screen.run(Typed.TYPED_ON)
    }

    /** Says whether there are words or buttons on it. The light behind has nothing dark in it. */
    private fun drawn(bitmap: Bitmap): Boolean {
      val row = IntArray(bitmap.width)
      var dark = 0
      for (y in 0 until bitmap.height / 2) {
        bitmap.getPixels(row, 0, row.size, 0, 2 * y, row.size, 1)
        dark += row.count { Color.red(it) + Color.green(it) + Color.blue(it) < 400 }
        if (dark > 40) return true
      }
      return false
    }
  }
}
