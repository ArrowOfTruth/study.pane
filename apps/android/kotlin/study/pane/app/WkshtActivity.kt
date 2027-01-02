package study.pane.app

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.os.ext.SdkExtensions
import android.util.Log
import android.view.KeyEvent
import android.view.MotionEvent
import androidx.activity.OnBackPressedCallback
import androidx.annotation.ChecksSdkIntAtLeast
import androidx.appcompat.app.AppCompatActivity
import java.io.File
import java.io.IOException
import java.util.Collections
import java.util.WeakHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * A wksht to write on, with Google's PDF library.
 *
 * The pen writes and fingers move the page (Hand). What you write is saved into the wksht by itself
 * (Saves), and Undo goes on working after that (History). What's around the page is Desk's.
 */
@SuppressLint("NewApi") // it closes at once where Android's PDF part is too old (can)
internal class WkshtActivity : AppCompatActivity() {
  /** What's on it, once the PDF's own screen is there. */
  var desk: Desk? = null
    private set

  /** Whether it's in front. Syncing asks for these on a thread of its own. */
  @Volatile
  var isFront: Boolean = false
    private set

  /** Whether a newer copy may take its place now. */
  @Volatile private var isCalm = false

  /** When what's written here last went to OneDrive. */
  @Volatile private var went = 0L

  private val main = Handler(Looper.getMainLooper())
  private val rest = Rest()
  private val ground by lazy { Ground(this) }
  private var paper: Paper? = null

  /** What was written that the file doesn't have, from the journal, until it's put back. */
  private var lacks = emptyList<JournalEntry>()

  /** Whether it's about to open again. */
  private var isAnew = false

  /** Whether the touch under way is in the window beside the page. */
  private var isAside = false

  private val tick =
    object : Runnable {
      override fun run() {
        desk?.let(::look)
        main.postDelayed(this, 1000)
      }
    }

  override fun onCreate(savedInstanceState: Bundle?) {
    still()
    super.onCreate(null) // always opened anew from the file, which has everything
    onBackPressedDispatcher.addCallback(this, Back())
    open(until = SystemClock.uptimeMillis() + LASTS)
  }

  /**
   * Opens it, once it's saved by the screen it was on before.
   *
   * Android makes the screen again when you change the language, for example, and that can be in
   * the middle of a save. The file doesn't have your last strokes then, and what you write here
   * would go into a second one, beside it.
   */
  private fun open(until: Long) {
    if (isFinishing || isDestroyed) return
    val others = left.filter(::isSame)
    if (
      others.any { it.desk?.run { saves.isUnderWay() } == true } &&
        SystemClock.uptimeMillis() < until
    ) {
      main.postDelayed({ open(until) }, SOON)
      return
    }
    // It goes on trying, and what it has isn't here yet. One that you left on purpose doesn't
    others
      .filterNot { it.isFinishing }
      .firstNotNullOfOrNull { it.desk?.run { saves.failure } }
      ?.let { Opener.say(this, "NOT SAVED: ${it.words}") }
    val saved = sortedSetOf<String>()
    val its =
      synchronized(Store.lock) { // so no sync is just putting a newer one there
        saved += save()
        file()
      }
    for (path in saved) Sync.changed(this, path)
    if (its == null) {
      finish()
      return
    }
    InkClasses.load() // before the journal and the library can both begin with one
    Grain.ready()
    Pens.thin()
    setContentView(ground)
    val sheet = Sheet()
    supportFragmentManager.beginTransaction().replace(ground.pages.id, sheet).commitNow()
    reads(its) { sheet.documentUri = Uri.fromFile(its.file) }
    if (isFront) follow()
  }

  /**
   * Reads what was written since the file was (Journal), and only then has the file shown.
   *
   * So nothing can be written before that. It's beside the screen's own work: it waits for the
   * disk.
   */
  private fun reads(paper: Paper, then: () -> Unit) {
    if (intent.hasExtra("copy")) {
      then()
      return
    }
    Journals.aside {
      val its =
        try {
          paper.takesUp(Journals.of(this))
        } catch (e: IOException) {
          Log.e(TAG, "the journal can't be read", e)
          Journal.Opened(emptyList(), why = e.words)
        }
      main.post {
        if (!isFinishing && !isDestroyed) {
          its.why?.let { why ->
            Opener.say(this, "NOT SAVED: $why")
            val words = "its journal, ${LogWords.clean(why)}"
            DeviceLog.say(kind = "set aside", path = paper.path, words = words)
          }
          lacks = its.entries
          then()
        }
      }
    }
  }

  /** Puts what the file lacks back on its pages, before the pen can write. It's saved soon then. */
  fun putBack(undo: History, saves: Saves) {
    val steps = lacks.strokesToPutBack(emptyList())
    lacks = emptyList()
    if (steps.isEmpty()) return
    Log.w(TAG, "strokes put back: ${steps.size}")
    val wrong = undo.putBack(steps)
    saves.owes()
    if (wrong == null) return
    Opener.say(this, "NOT SAVED: ${wrong.words}")
    val journal = paper?.journal
    Journals.aside { // as it is: the next save begins a new one
      try {
        journal?.keep()
      } catch (e: IOException) {
        Log.e(TAG, "what can't be put back couldn't be kept either", e)
      }
    }
  }

  /** Says whether that one is another screen of the same wksht. */
  private fun isSame(other: WkshtActivity): Boolean {
    val path = intent.getStringExtra("path")
    return other !== this && path != null && path == other.intent.getStringExtra("path")
  }

  private fun follow() {
    desk?.let { Follow.start(this, it.together.heard) }
  }

  /** Puts what couldn't be saved the last time in its place first, or says why it still can't. */
  private fun save(): Set<String> {
    val path = intent.getStringExtra("path")
    if (path == null || intent.hasExtra("copy")) return emptySet()
    return Unsaved.settle(this, path) { Opener.say(this, "NOT SAVED: ${it.words}") }
  }

  /** Takes the file it was opened for, or says why it can't. */
  private fun file(): Paper? {
    val copy = intent.getStringExtra("copy")
    val path = intent.getStringExtra("path")
    val here = if (copy == null) Store.file(this, path) else File(copy)
    val fresh = intent.getStringExtra("fresh").takeIf { Note.isNote(path) }
    val file = here ?: fresh?.let(::File)
    if (file == null || !can()) return null
    paper = paper(file = file, path = path, isFresh = here == null) ?: return null
    if (copy == null) opened = this
    went = SystemClock.uptimeMillis()
    return paper
  }

  @Suppress("TooGenericExceptionCaught") // Android's PDF reader can fail in any way
  private fun paper(file: File, path: String?, isFresh: Boolean): Paper? =
    try {
      Paper(context = this, file = file, path = path, isFresh = isFresh, count = ::count)
    } catch (e: Exception) {
      Opener.say(this, "That wksht can't be opened: ${e.words}")
      null
    }

  /** Hears that the PDF's own screen is there. */
  fun begin(sheet: Sheet) {
    desk = paper?.let {
      Desk(screen = this, paper = it, sheet = sheet, rest = rest, ground = ground)
    }
  }

  // ---- once a second

  private fun look(desk: Desk) {
    desk.saves.look()
    desk.together.turn()
    if (goes()) desk.saves.send()
    isCalm = isResting()
    if (isCalm && Sync.newer != null && Sync.newer == paper?.path) {
      Sync.newer = null
      Sync.kick(this, all = false)
    }
  }

  private fun isResting() =
    isFront &&
      hasWindowFocus() &&
      !isFinishing &&
      !isAnew &&
      desk?.isCopy == false &&
      rest.isStill(STOPPED) &&
      rest.isFree() &&
      desk?.isResting() == true

  /** Puts a newer copy in its place, if it may, and opens it again at the same spot. */
  private fun takes(path: String, swap: () -> Boolean): Boolean {
    val isTaken = opened === this && path == paper?.path && isResting() && swap()
    if (isTaken) {
      isAnew = true
      paper?.emptied() // or what's undone would seem to be for the one that's there now
      desk?.keep(intent)
      recreate()
    }
    return isTaken
  }

  // ---- what you do

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (isAnew) return true // a stroke now would go nowhere
    val plain = Stylus.plain(event) ?: return touched(event)
    desk?.run { hand.isSamsung = true }
    try {
      return touched(plain)
    } finally {
      plain.recycle()
      desk?.run { hand.isSamsung = false }
    }
  }

  private fun touched(event: MotionEvent): Boolean {
    isCalm = false
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        rest.isDown = true
        isAside = desk?.run { side.has(event) } == true
      }
      MotionEvent.ACTION_UP,
      MotionEvent.ACTION_CANCEL -> {
        rest.isDown = false
        if (!isAside || desk?.run { side.film } !is Typed) ground.rest()
      }
    }
    // Turning the book or moving the vid isn't writing: the wksht may follow at once
    if (!isAside) rest.touch()
    desk?.run {
      if (!rest.isDown) together.soon()
      sheet.grip?.touch(event)
    }
    return super.dispatchTouchEvent(event)
  }

  override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean {
    if (Stylus.isPen(event)) {
      rest.hover()
      desk?.run { hand.hover(event) }
    }
    return super.dispatchGenericMotionEvent(event)
  }

  /**
   * Takes the pen's own button, which can come as a key, and a headset's.
   *
   * There are no other keys to press here (the user, 2026.12.26).
   */
  override fun dispatchKeyEvent(event: KeyEvent): Boolean =
    desk?.run { hand.key(event) || side.film?.headset(event) == true } == true ||
      super.dispatchKeyEvent(event)

  private inner class Back : OnBackPressedCallback(true) {
    override fun handleOnBackPressed() {
      leave()
    }
  }

  /** Saves, and closes it. */
  fun leave() {
    val desk = desk
    if (desk == null) {
      finish()
    } else {
      desk.hand.settle()
      desk.rub.finish()
      desk.saves.save(::finish)
    }
  }

  // ---- as it comes and goes

  override fun onResume() {
    super.onResume()
    isFront = true
    still()
    Look.whole(this)
    main.post(tick)
    follow()
  }

  override fun onPause() {
    isFront = false
    isCalm = false
    main.removeCallbacks(tick)
    desk?.run {
      Follow.stop(together.heard)
      pause()
    }
    left += this
    super.onPause()
  }

  override fun onDestroy() {
    desk?.close()
    if (opened === this) {
      opened = null
      if (Store.ready(this)) Sync.kick(this, all = false)
    }
    paper?.close()
    super.onDestroy()
  }

  companion object {
    /** The version of Android's PDF part that can write ink. */
    const val NEEDS: Int = 18
    private const val TAG = "pane"

    /** How long without the pen before what you wrote goes to OneDrive, or a newer copy comes. */
    private const val STOPPED = 10_000L

    /** How often it goes while you write on, in ms, as above. */
    private const val OFTEN = 120_000L

    /** How long a newer copy waits for a screen that's busy, in seconds. */
    private const val BUSY = 10L

    /** How long it waits at most for a save of the screen before it, and looks again, in ms. */
    private const val LASTS = 120_000L
    private const val SOON = 50L

    /** The ones that were left, for as long as anything needs them, as a save does. */
    private val left: MutableSet<WkshtActivity> = Collections.newSetFromMap(WeakHashMap())

    /**
     * The one that's open now, which Sync leaves alone.
     *
     * It's not just its place: Android clears up a closed one late, after the same wksht was opened
     * again.
     */
    @Volatile private var opened: WkshtActivity? = null

    /** Says whether this device can write on PDFs here. */
    @ChecksSdkIntAtLeast(api = NEEDS, extension = Build.VERSION_CODES.S)
    fun can(): Boolean = has() >= NEEDS

    /** Gives the version of Android's PDF part. */
    fun has(): Int =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        SdkExtensions.getExtensionVersion(Build.VERSION_CODES.S)
      } else {
        0
      }

    /** Gives the file of the open wksht, if one is. */
    fun paper(): Paper? = opened?.paper

    /** Gives the place of the open wksht, if one is. */
    fun open(): String? = opened?.paper?.path

    /** Says whether what's written there may go to OneDrive now. Never while the pen is down. */
    fun goes(): Boolean {
      val its = opened ?: return true
      val isLate = SystemClock.uptimeMillis() - its.went > OFTEN && !its.rest.isDown
      return !its.isFront || its.rest.isStill(STOPPED) || isLate
    }

    /** Hears that a wksht went to OneDrive. */
    fun went(path: String) {
      if (path == open()) opened?.went = SystemClock.uptimeMillis()
    }

    /** Says whether a newer copy may take its place, as of the last second. */
    fun rests(): Boolean = opened?.isCalm != false

    /**
     * Has a newer copy of the open wksht take its place, and says whether it did.
     *
     * It does if you aren't writing, and everything you wrote is in OneDrive. Then the wksht opens
     * again where you were. All of it is on the screen's own thread, where nothing can be written
     * meanwhile.
     */
    fun take(path: String, swap: () -> Boolean): Boolean {
      val its = opened ?: return false
      val hasBegun = AtomicBoolean()
      val begun = CountDownLatch(1)
      val job = FutureTask {
        val isMine = hasBegun.compareAndSet(false, true)
        begun.countDown()
        runCatching { isMine && its.takes(path, swap) }
      }
      its.main.post(job)
      try {
        // Busy all that time: another time then
        val isGone = !begun.await(BUSY, TimeUnit.SECONDS) && hasBegun.compareAndSet(false, true)
        return !isGone && job.get().getOrElse { throw it as? IOException ?: IOException(it) }
      } catch (e: InterruptedException) {
        hasBegun.set(true)
        throw Patience.stopped(e)
      }
    }

    /** Sees that nothing moves by itself: with a length of 0, each animation is at its end. */
    fun still() {
      try {
        val set = ValueAnimator::class.java.getMethod("setDurationScale", Float::class.java)
        set.invoke(null, 0f)
      } catch (e: ReflectiveOperationException) {
        Log.w(TAG, "animations stay on", e)
      }
    }

    fun count(file: File): Int =
      PdfRenderer(ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)).use {
        it.pageCount
      }
  }
}
