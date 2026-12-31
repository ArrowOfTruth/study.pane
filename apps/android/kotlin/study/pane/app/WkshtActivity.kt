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
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModelStore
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

  /** Whether it's about to open again. */
  private var isAnew = false

  /** What closes it, if it goes along with what's under it. */
  private var then: (() -> Unit)? = null

  /** Whether it leaves as soon as the pen is lifted. */
  private var isLeaving = false
  private val silent = Runnable(::unheard)

  /** Whether it goes on without its screen, until what you wrote is in the file. */
  private var isKept = false
  private val kept = Runnable(::lets)

  /**
   * What the PDF's own screen keeps, which is the PDF and what puts your strokes into it.
   *
   * When Android closes the wksht by itself, as when you tap the app's icon after Home, it asks
   * nothing before: it clears this, and what wasn't in the file yet was lost. So while something
   * isn't, it's given an empty one to clear, and this one is cleared after the save.
   */
  override val viewModelStore: ViewModelStore
    get() {
      val its = super.viewModelStore
      val isEnd = lifecycle.currentState == Lifecycle.State.DESTROYED && !isChangingConfigurations
      if (!isEnd) return its
      isKept = isUnsaved()
      return if (isKept) ViewModelStore() else its
    }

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
    all.add(this)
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
      .filterNot { it.isOver() }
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
    Grain.ready()
    Pens.thin()
    setContentView(ground)
    val sheet = Sheet()
    supportFragmentManager.beginTransaction().replace(ground.pages.id, sheet).commitNow()
    sheet.documentUri = Uri.fromFile(its.file)
    if (isFront) follow()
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
        // It's leaving with what's under it, and you write on: that stroke is finished first
        if (then != null && Stylus.isPen(event) && desk?.run { saves.stay() } == true) waits()
        isAside = desk?.run { side.has(event) } == true
      }
      MotionEvent.ACTION_UP,
      MotionEvent.ACTION_CANCEL -> {
        rest.isDown = false
        if (!isAside || desk?.run { side.film } !is Typed) ground.rest()
      }
    }
    if (isLeaving) {
      waits()
      // The library would throw the stroke away
      if (event.actionMasked == MotionEvent.ACTION_CANCEL) desk?.run { hand.lift() }
    }
    // Turning the book or moving the vid isn't writing: the wksht may follow at once
    if (!isAside) rest.touch()
    desk?.run {
      if (!rest.isDown) together.soon()
      sheet.grip?.touch(event)
    }
    return super.dispatchTouchEvent(event).also { if (!rest.isDown) lifted() }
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

  /**
   * Saves, and closes it. If it can't be saved, it stays, and asks what to do.
   *
   * What's under it stays, also when it was to go along once, and you chose to stay then.
   */
  fun leave() {
    if (!isLeaving && desk?.run { saves.isBusy() } != true) then = null
    away()
  }

  private fun away() {
    val desk = desk
    if (desk == null) {
      finish()
    } else {
      desk.hand.settle()
      desk.rub.finish()
      desk.saves.save(::finish)
    }
  }

  /** Says whether the pen is in the middle of something here. A hand that only rests isn't. */
  private fun isAtWork(): Boolean = isFront && rest.isDown && desk?.isOnItsWay() == true

  /** Closes it, or all of its task with it. One after the other, Android's split wouldn't end. */
  override fun finish() {
    val closes = then
    then = null
    if (closes == null) super.finish() else closes()
  }

  /** Leaves once the pen is lifted, or once nothing came from it for a while. */
  private fun waits() {
    isLeaving = true
    main.removeCallbacks(silent)
    main.postDelayed(silent, SILENT)
  }

  /** Hears nothing from the pen anymore: what it did ends where it was last. */
  private fun unheard() {
    desk?.run { hand.lift() }
    rest.isDown = false
    lifted()
  }

  /** Hears that the pen was lifted, or is gone: it leaves, if that waited for it. */
  private fun lifted() {
    if (!isLeaving) return
    isLeaving = false
    main.removeCallbacks(silent)
    away()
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
      rest.isDown = false
      pause()
    }
    left += this
    lifted()
    super.onPause()
  }

  override fun onDestroy() {
    all.remove(this)
    main.removeCallbacks(silent)
    // What waited for the save goes to its page now: once the screen is gone, it can't
    if (isKept) desk?.goes()
    desk?.close()
    if (opened === this) {
      opened = null
      if (Store.ready(this)) Sync.kick(this, all = false)
    }
    if (isKept) main.postDelayed(kept, AGAIN) else paper?.close()
    super.onDestroy()
  }

  /** Says whether it closed, and nothing of it is still to be saved. */
  fun isOver(): Boolean = isFinishing && !isKept

  /** Says whether something isn't in the file yet. What you chose to leave doesn't count. */
  private fun isUnsaved(): Boolean {
    val desk = desk ?: return false
    if (desk.paper.isLeft) return false
    return !desk.saves.isDone() || desk.sheet.isChanged() || desk.isOnItsWay()
  }

  /** Lets go of the PDF, once all that was written is in the file. */
  private fun lets() {
    if (isUnsaved()) {
      main.postDelayed(kept, AGAIN)
      return
    }
    isKept = false
    desk?.run { sheet.clear() }
    super.viewModelStore.clear()
    paper?.close()
  }

  companion object {
    /** The version of Android's PDF part that can write ink. */
    const val NEEDS: Int = 18
    private const val TAG = "pane"

    /** How long until it looks again whether all is saved, once its screen is gone, in ms. */
    private const val AGAIN = 1000L

    /**
     * How long nothing comes from a pen that's down until it counts as lifted, in ms.
     *
     * Android can fail to say that it was. A pen that writes, or only rests, says so all the time.
     */
    private const val SILENT = 10_000L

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

    /** All that are there: there can be one on each half of the screen. */
    private val all = mutableSetOf<WkshtActivity>()

    /**
     * Has the one on top of a screen's own task save, and then does this, which closes both.
     *
     * What you're drawing is finished first. If it can't be saved, the wksht stays and asks what to
     * do, and what's under it stays for as long. Without one on top, it's done at once.
     */
    fun leaves(task: Int, then: (wasThere: Boolean) -> Unit) {
      val its = all.lastOrNull { it.taskId == task && !it.isFinishing }
      if (its == null) {
        then(false)
        return
      }
      its.then = {
        all.remove(its)
        leaves(task) { then(true) }
      }
      if (its.isAtWork()) its.waits() else its.away()
    }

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
