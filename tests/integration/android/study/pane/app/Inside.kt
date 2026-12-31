package study.pane.app

import android.app.Activity
import android.app.Instrumentation
import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.pdf.PdfDocument
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.inspector.WindowInspector
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.AdapterView
import android.widget.TextView
import androidx.core.content.edit
import androidx.core.graphics.createBitmap
import java.io.File
import java.util.concurrent.CompletableFuture
import kotlin.math.max
import kotlin.reflect.KClass

/**
 * Runs one test inside the app itself, on a virtual tablet.
 *
 * It can hand each part of the app what a finger or Android gives it only now and then: a call that
 * comes in, a vid that's broken, a save that fails. It's only in the app that's made for measuring
 * the tests (build_app.py --measured), and never in one that goes out.
 */
internal class Inside : Instrumentation() {
  private var name = ""

  override fun onCreate(arguments: Bundle) {
    super.onCreate(arguments)
    name = arguments.getString("test").orEmpty()
    start()
  }

  @Suppress("TooGenericExceptionCaught") // a test can go wrong in any way
  override fun onStart() {
    val said =
      try {
        checkNotNull(TESTS[name]) { "there's no test $name" }.invoke(this)
        "fine"
      } catch (e: Throwable) {
        Log.getStackTraceString(e)
      }
    SystemClock.sleep(ENOUGH)
    finish(Activity.RESULT_OK, Bundle().apply { putString("said", said) })
  }

  /** Does this on the main thread, and gives what came of it. */
  fun <T> main(does: () -> T): T {
    val out = CompletableFuture<Result<T>>()
    runOnMainSync { out.complete(runCatching(does)) }
    return out.get().getOrThrow()
  }

  /** Waits until this is there, and gives it. */
  fun <T : Any> until(what: String, gives: () -> T?): T {
    val end = SystemClock.uptimeMillis() + LONGEST
    while (true) {
      main(gives)?.let {
        return it
      }
      check(SystemClock.uptimeMillis() < end) { "never happened: $what" }
      SystemClock.sleep(50)
    }
  }

  /** Waits until this is so. */
  fun wait(what: String, isSo: () -> Boolean) {
    check(until(what) { isSo().takeIf { it } })
  }

  /** Opens a screen. */
  fun <T : Activity> open(kind: KClass<T>, more: Intent.() -> Unit = {}): T {
    val intent = Intent(targetContext, kind.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    val its = opens(kind) { targetContext.startActivity(intent.apply(more)) }
    waitForIdleSync()
    return its
  }

  /** Does something that opens a screen of this kind, and gives that. */
  fun <T : Activity> opens(kind: KClass<T>, does: () -> Unit): T {
    val monitor = addMonitor(kind.java.name, null, false)
    does()
    val its = monitor.waitForActivityWithTimeout(LONGEST)
    removeMonitor(monitor)
    return checkNotNull(kind.java.cast(its)) { "${kind.java.simpleName} never opened" }
  }

  /** Closes a screen, and waits until it's gone. */
  fun close(screen: Activity) {
    main(screen::finish)
    wait("${screen.javaClass.simpleName} closed", screen::isDestroyed)
  }

  /** Presses what has this name, in the window that's in front. */
  fun press(name: String) {
    val its = until("\"$name\" on the screen") { windows().firstNotNullOfOrNull { find(it, name) } }
    main { check(click(its)) { "\"$name\" does nothing" } }
  }

  /** Clicks a view, or its row when it's in a list. */
  private fun click(its: View): Boolean {
    val list = generateSequence(its.parent) { it.parent }.firstOrNull { it is AdapterView<*> }
    if (list !is AdapterView<*> || its.isClickable) return its.performClick()
    val at = list.getPositionForView(its)
    return list.performItemClick(its, at, list.getItemIdAtPosition(at))
  }

  /** Says whether something with this name is on the screen. */
  fun has(name: String): Boolean = main { windows().any { find(it, name) != null } }

  /** Has a view draw itself, as Android does before it's seen. */
  fun draw(view: View) {
    main {
      val picture = createBitmap(width = max(1, view.width), height = max(1, view.height))
      view.draw(Canvas(picture))
      picture.recycle()
    }
  }

  /**
   * Has the computer that's connected to the tablet do this with adb, and waits for it.
   *
   * An app may not switch the Wi-Fi off or hang up. inside.py looks for this file, and takes it
   * away once it's done.
   */
  fun asks(what: String) {
    val file = File(targetContext.filesDir, "ask")
    val part = File(file.path + ".part")
    part.writeText(what)
    check(part.renameTo(file)) { "it can't be asked" }
    val end = SystemClock.uptimeMillis() + LONGEST
    while (file.exists()) {
      check(SystemClock.uptimeMillis() < end) { "nobody did it: $what" }
      SystemClock.sleep(50)
    }
  }

  private fun windows(): List<View> = WindowInspector.getGlobalWindowViews().asReversed()

  /** Finds what has this name or these words, in a view. */
  fun find(view: View, name: String): View? {
    val words = view.contentDescription ?: (view as? TextView)?.text
    if (view.isShown && words?.toString() == name) return view
    val group = view as? ViewGroup ?: return null
    return (0 until group.childCount).firstNotNullOfOrNull { find(group.getChildAt(it), name) }
  }

  companion object {
    private val TESTS =
      mapOf<String, (Inside) -> Unit>(
        "alone" to { on -> Alone(on).run() },
        "film" to { on -> Film(on).run() },
        "choosing" to { on -> Choosing(on).run() },
        "panel" to { on -> Panel(on).run() },
        "reading" to { on -> Reading(on).run() },
        "sharing" to { on -> Sharing(on).run() },
        "writing" to { on -> Writing(on).run() },
        "between" to { on -> Between(on).run() },
        "setting" to { on -> Setting(on).run() },
        "late" to { on -> Late(on).run() },
        "soon" to { on -> Late(on).soon() },
        "kept" to { on -> Late(on).kept() },
        "rubs" to { on -> Rubs(on).run() },
        "moves" to { on -> Moves(on).run() },
        "moved" to { on -> Moves(on).others() },
        "behind" to { on -> Behind(on).run() },
        "fitted" to { on -> Fitted(on).run() },
        "sent" to { on -> Fitted(on).sent() },
        "docked" to { on -> Docked(on).run() },
        "hearing" to { on -> Hearing(on).run() },
        "toolbox" to { on -> Toolbox(on).run() },
        "quiet" to { on -> Quiet(on).run() },
        "called" to { on -> Called(on).run() },
        "shapes" to { on -> Shapes(on).run() },
        "even" to { on -> Even(on).run() },
        "fingers" to { on -> Fingers(on).run() },
        "redoing" to { on -> Redoing(on).run() },
        "lending" to { on -> Lending(on).run() },
        "listing" to { on -> Listing(on).run() },
        "saving" to { on -> Saving(on).run() },
        "showing" to { on -> Showing(on).run() },
        "parting" to { on -> Parting(on).run() },
        "unlikely" to { on -> Unlikely(on).run() },
        "halves" to { on -> Halves(on).run() },
        "untold" to { on -> Halves(on).untold() },
        "parted" to { on -> Parted(on).stays() },
        "covered" to { on -> Parted(on).put() },
        "leaving" to { on -> Parted(on).closes() },
        "hurrying" to { on -> Parted(on).hurries() },
        "keeping" to { on -> Parted(on).keeps() },
        "ended" to { on -> Ended(on).run() },
        "later" to { on -> Ended(on).later() },
        "lead" to { on -> Lead(on).run() },
        "faults" to { on -> Faults(on).run() },
        "faults_anew" to { on -> Faults(on).anew() },
        "anew" to { on -> Anew(on).run() },
        "lost" to { on -> Lost(on).run() },
        "cut" to { on -> Cut(on).run() },
        "meantime" to { on -> Meantime(on, Meantime.SHORT).tools() },
        "meantime_long" to { on -> Meantime(on, Meantime.LAST).tools() },
        "meantime_tools" to { on -> Meantime(on).kinds() },
        "lent" to { on -> Meantime(on).lends() },
        "elsewhere" to { on -> Meantime(on).places() },
        "gone" to { on -> Meantime(on, Meantime.SHORT).gone() },
        "gone_long" to { on -> Meantime(on, Meantime.LAST).gone() },
        "parts" to { on -> Meantime(on, Meantime.SHORT).parts(Held.Step.READ) },
        "recalled" to
          { on ->
            val main = on.open(MainActivity::class)
            Meantime(on).recalled()
            on.close(main)
          },
        "parts_long" to { on -> Meantime(on, Meantime.LAST).parts(Held.Step.READ) },
        "written" to { on -> Meantime(on, Meantime.SHORT).parts(Held.Step.WRITE) },
        "written_long" to { on -> Meantime(on, Meantime.LAST).parts(Held.Step.WRITE) },
        "shades" to { on -> Meantime(on, Meantime.SHORT).shades() },
        "shades_long" to { on -> Meantime(on, Meantime.LAST).shades() },
        "reads" to { on -> Meantime(on, Meantime.SHORT).reads() },
        "reads_long" to { on -> Meantime(on, Meantime.LAST).reads() },
        "giving" to { on -> Giving(on).run() },
        "giving_anew" to { on -> Giving(on).anew() },
        "handing" to { on -> Handing(on).parts() },
        "raced" to { on -> Handing(on).races() },
        "resized" to { on -> Handing(on).real() },
      )

    /** Long enough for what ran to be written down (Measure). */
    private const val ENOUGH = 1000L
    private const val LONGEST = 20_000L

    /** What the tests' files are called (device.py). */
    const val WKSHT: String =
      "test.999/product/wkshts/lec/ch.01/test.999.ch.01.extracurricular.test.part.01.wksht.pdf"

    /** The vid that goes with it. */
    const val KEY: String = "test.999|vid:aaaaaaaaaaa"

    /** Makes a press of a key. */
    fun key(code: Int): KeyEvent = KeyEvent(KeyEvent.ACTION_DOWN, code)

    /** Makes a touch. */
    fun touch(action: Int, x: Float = 0f, y: Float = 0f): MotionEvent {
      val now = SystemClock.uptimeMillis()
      return MotionEvent.obtain(now, now, action, x, y, 0)
    }

    /** Makes a PDF with a page of each of these colors. */
    fun pdf(to: File, vararg colors: Int) {
      val its = PdfDocument()
      for (color in colors) {
        val page = its.startPage(PdfDocument.PageInfo.Builder(612, 792, 1).create())
        page.canvas.drawColor(color)
        its.finishPage(page)
      }
      to.parentFile?.mkdirs()
      to.outputStream().use(its::writeTo)
      its.close()
    }

    /** Has Android end what draws a page. Its client: from before, when the page is gone itself. */
    fun gone(on: Inside, web: WebView, client: WebViewClient = on.main { web.webViewClient }) {
      @Suppress("DEPRECATION") // only Android itself makes one, and nothing here reads it
      val its =
        object : RenderProcessGoneDetail() {
          override fun didCrash() = true

          override fun rendererPriorityAtExit() = 0
        }
      check(on.main { client.onRenderProcessGone(web, its) })
    }

    /**
     * Has the app think you signed in to OneDrive.
     *
     * Its pass is worth nothing, and what it asks goes to this device itself, where nobody answers,
     * or a test's own stand-in does.
     */
    fun signIn(context: Context, at: String = "http://127.0.0.1:9") {
      Its(Account).set("until", Long.MAX_VALUE)
      Its(Account).set("pass", to = "none")
      context.getSharedPreferences("onedrive", Context.MODE_PRIVATE).edit(commit = true) {
        putString("test.server", at)
        putString("token", "none")
        putString("gave", "Files.ReadWrite offline_access")
      }
      check(Drive.signedIn(context))
    }
  }
}
