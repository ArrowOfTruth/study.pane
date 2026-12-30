package study.pane.app

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.SurfaceTexture
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.PlaybackParams
import android.net.ConnectivityManager
import android.view.Gravity
import android.view.KeyEvent
import android.view.Surface
import android.view.TextureView
import android.view.View
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import androidx.core.content.edit
import java.io.IOException
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import org.json.JSONException
import org.json.JSONObject

/**
 * A vid in a window over the wksht, or beside it (Beside).
 *
 * By itself, on the whole screen, it's the pane's own page (VidActivity). It plays the copy on this
 * device, or straight from OneDrive when there is none. How far you got goes to the pane's progress
 * (Store.spot).
 */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Vid(activity: Activity, private val key: String, home: Room) :
  Beside(activity, home, "vid", 2, Dock.FLOAT, 0.4f), TextureView.SurfaceTextureListener {
  private val its = Store.vid(activity, key) ?: JSONObject()
  private val turns = its.optJSONArray("turns")
  private val watched = Watched()
  private val track = Track(activity, watched)

  // ---- its parts

  private val picture = TextureView(activity)
  private val stage = FrameLayout(activity)
  private val said = Said(activity, its.optString("captions"))
  private val says = text(size = 14)
  private val time = text(size = 12)
  private val play: ImageView
  private val speed: TextView
  private val bar = SeekBar(activity)

  // ---- how it goes

  private var player: MediaPlayer? = null
  private var surface: Surface? = null
  private var isReady = false

  /** Whether it should play, once it can. */
  private var isWanted = true

  /** Whether it comes from OneDrive, and whether another address was asked for since it began. */
  private var isStreamed = false
  private var hasAsked = false
  private var hasEnded = false
  private var isClosed = false
  private var isDragging = false

  /** Whether a call stopped it. */
  private var isHeld = false

  /** Whether it was moved to another place, since the last save. */
  private var hasMoved = false

  /** The picture's size. */
  private var pictureWide = 0
  private var pictureHigh = 0

  /** Where to begin, in ms. */
  private var from = 0

  /** When it was last saved. */
  private var told = 0L

  private val focus =
    AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
      .setAudioAttributes(SOUND)
      .setOnAudioFocusChangeListener(::heard)
      .build()

  // The headphones
  private val unplugged =
    object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        pause()
      }
    }
  private val costs = Playing.costs(activity) { charged() }

  private val ticks =
    object : Runnable {
      override fun run() {
        main.postDelayed(this, tick())
      }
    }

  init {
    play = button("Play", Icons.play(false)) { toggle() }
    speed = word(words = "", name = "") { faster() }
    begin()
    val head = row()
    val title = Look.title(activity, its.optString("title", "Vid"))
    head.addView(title, LinearLayout.LayoutParams(0, MATCH, 1f))
    places(head, title)
    stage()
    val foot = row()
    foot.addView(play)
    foot.addView(word(words = "\u221210", name = "\u221210 seconds") { skip(-10) })
    foot.addView(word(words = "+10", name = "+10 seconds") { skip(10) })
    timeline()
    foot.addView(bar, LinearLayout.LayoutParams(0, MATCH, 1f))
    foot.addView(time)
    foot.addView(speed)
    if (said.any()) foot.addView(word(words = "CC", name = "CC, captions") { captions() })
    Look.floats(foot)
    val all = LinearLayout(activity)
    all.orientation = LinearLayout.VERTICAL
    all.addView(head, LinearLayout.LayoutParams(MATCH, px(ROW)))
    all.addView(stage, LinearLayout.LayoutParams(MATCH, 0, 1f))
    all.addView(foot, LinearLayout.LayoutParams(MATCH, px(ROW)))
    addView(all, LayoutParams(MATCH, MATCH))
    grips()
    showSpeed()
    keepScreenOn = true
    activity.registerReceiver(
      unplugged,
      IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
    )
    open()
    main.post(ticks)
  }

  /** Finds where you were, and what you watched already. */
  private fun begin() {
    from = (1000 * its.optDouble("at", 0.0)).toInt()
    watched.add(its.optJSONArray("watched"))
    try {
      val spot = JSONObject(Store.spot(activity, key)) // not written down yet
      watched.add(spot.optJSONArray("pieces"))
      val at = spot.getDouble("at")
      from = if (at > 5) (1000 * at).toInt() else 0
    } catch (_: JSONException) {
      return // the list has the newest
    }
  }

  private fun stage() {
    stage.setBackgroundColor(Color.BLACK)
    picture.surfaceTextureListener = this
    stage.addView(picture, LayoutParams(MATCH, MATCH, Gravity.CENTER))
    stage.addView(said, LayoutParams(MATCH, MATCH, Gravity.CENTER))
    says.setTextColor(Color.WHITE) // the stage is black
    says.gravity = Gravity.CENTER
    says.setPadding(px(16), 0, px(16), 0)
    stage.addView(says, LayoutParams(MATCH, MATCH))
    stage.setOnClickListener { toggle() }
    stage.contentDescription = "The vid. Tap to play or pause"
    stage.addOnLayoutChangeListener {
      _,
      left,
      top,
      right,
      bottom,
      oldLeft,
      oldTop,
      oldRight,
      oldBottom ->
      val isSame = right - left == oldRight - oldLeft && bottom - top == oldBottom - oldTop
      if (!isSame) post { shape() }
    }
  }

  private fun timeline() {
    bar.background = null // no ripple
    bar.progressDrawable = track
    bar.thumbTintList = ColorStateList.valueOf(Look.color(activity, R.color.vid))
    bar.isFocusable = false
    bar.contentDescription = "Place in the vid"
    bar.setOnSeekBarChangeListener(
      object : SeekBar.OnSeekBarChangeListener {
        override fun onProgressChanged(seekBar: SeekBar, progress: Int, fromUser: Boolean) {
          if (fromUser) clock(progress * 100)
        }

        override fun onStartTrackingTouch(seekBar: SeekBar) {
          isDragging = true
        }

        override fun onStopTrackingTouch(seekBar: SeekBar) {
          isDragging = false
          seek(seekBar.progress * 100)
        }
      },
    )
  }

  private fun text(size: Int): TextView =
    TextView(activity).apply {
      textSize = size.toFloat()
      setTextColor(Look.color(activity, R.color.text))
      gravity = Gravity.CENTER_VERTICAL
    }

  private fun word(words: String, name: String, then: OnClickListener): TextView =
    Look.word(activity, words, then).apply {
      contentDescription = name
      setPadding(px(6), 0, px(6), 0)
    }

  /** Asks how large the captions are, or whether they're off (Said). */
  private fun captions() {
    Opener.still(
      AlertDialog.Builder(activity)
        .setTitle("Captions")
        .setSingleChoiceItems(Said.NAMES, said.size()) { dialog, which ->
          said.size(which)
          dialog.dismiss()
        }
        .setNegativeButton("Close", null)
        .create(),
    )
  }

  // The picture keeps its shape, as large as fits
  override fun shape(): Float {
    val shape =
      if (pictureWide > 0 && pictureHigh > 0) pictureWide.toFloat() / pictureHigh else 16 / 9f
    val wide = stage.width
    val high = stage.height
    if (wide > 0 && high > 0) {
      val width = min(wide, (high * shape).roundToInt())
      val height = min(high, (wide / shape).roundToInt())
      size(picture, width, height)
      size(said, width, height) // on the picture, not on the black around it
    }
    return shape
  }

  private fun size(view: View, width: Int, height: Int) {
    val now = view.layoutParams
    if (now.width == width && now.height == height) return
    now.width = width
    now.height = height
    view.requestLayout()
  }

  // ---- playing

  @SuppressLint("SetTextI18n") // the app speaks one language
  private fun open() {
    val here = Playing.here(activity, key)
    isStreamed = here == null
    if (here != null) {
      load(here.path)
      return
    }
    says.text = "Opening it from OneDrive."
    says.visibility = VISIBLE
    Playing.far(activity, key) { address, wrong ->
      when {
        isClosed -> Unit
        address == null -> trouble(wrong.orEmpty())
        else -> load(address)
      }
    }
  }

  private fun trouble(words: String) {
    says.text = words
    says.visibility = VISIBLE
    showPlay()
  }

  private fun load(address: String) {
    player?.release()
    isReady = false
    hasEnded = false
    val its = MediaPlayer()
    player = its
    its.setAudioAttributes(SOUND)
    its.setOnVideoSizeChangedListener { _, width, height ->
      pictureWide = width
      pictureHigh = height
      lay(isSettled = false)
      shape()
    }
    its.setOnPreparedListener(::prepared)
    its.setOnInfoListener { _, what, _ ->
      info(what)
      false
    }
    its.setOnSeekCompleteListener { its ->
      watched.jump()
      clock(its.currentPosition)
    }
    its.setOnCompletionListener(::ended)
    its.setOnErrorListener { which, what, extra ->
      if (which == player) failed("$what, $extra")
      true
    }
    val wrong =
      try {
        surface?.let(its::setSurface)
        its.setDataSource(address)
        its.prepareAsync()
        return
      } catch (e: IOException) {
        e
      } catch (e: IllegalArgumentException) {
        e
      } catch (e: IllegalStateException) {
        e
      } catch (e: SecurityException) {
        e
      }
    player = null
    its.release()
    trouble("This vid can't be played: ${wrong.words}")
  }

  private fun prepared(its: MediaPlayer) {
    if (its != player) return
    isReady = true
    bar.max = its.duration / 100
    track.length = its.duration / 1000f
    says.visibility = if (isStreamed) VISIBLE else GONE
    says.text = ""
    if (from > 0 && from < its.duration - 1000) its.seekTo(from.toLong(), MediaPlayer.SEEK_CLOSEST)
    clock(from)
    if (isWanted) start()
  }

  @SuppressLint("SetTextI18n") // the app speaks one language
  private fun info(what: Int) {
    when (what) {
      MediaPlayer.MEDIA_INFO_BUFFERING_START -> {
        says.text = "Loading"
        says.visibility = VISIBLE
      }
      MediaPlayer.MEDIA_INFO_BUFFERING_END,
      MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START -> says.visibility = GONE
    }
  }

  private fun ended(its: MediaPlayer) {
    if (its != player || !isReady) return
    note()
    hasEnded = true
    isWanted = false
    report()
    showPlay()
    clock(its.duration)
  }

  private fun failed(how: String) {
    from = now()
    isReady = false
    report()
    if (isStreamed && !hasAsked) {
      // OneDrive's address is only good for a while: get another, and go on from here
      hasAsked = true
      open()
    } else {
      trouble("This vid can't be played ($how).")
    }
  }

  /** Hears a call, or another app that plays something. */
  private fun heard(change: Int) {
    when (change) {
      AudioManager.AUDIOFOCUS_LOSS -> pause()
      AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
        val isGoing = isPlaying()
        pause()
        isHeld = isGoing // it goes on after
      }
      AudioManager.AUDIOFOCUS_GAIN -> if (isHeld) start()
    }
  }

  /** Stops one that comes from OneDrive when its connection may charge for data. */
  private fun charged() {
    val its = player
    if (isClosed || !isStreamed || its == null) return
    from = now()
    pause()
    its.release()
    player = null
    isReady = false
    trouble(Playing.COSTS)
  }

  /** Gives where it is, in ms. */
  private fun now(): Int =
    try {
      player?.takeIf { isReady }?.currentPosition ?: from
    } catch (_: IllegalStateException) {
      from
    }

  /** Says whether it plays. */
  fun isPlaying(): Boolean = isReady && player?.isPlaying == true

  private fun start() {
    val its = player
    isWanted = true
    if (!isReady || its == null) return
    isHeld = false
    val sound = activity.getSystemService(AudioManager::class.java)
    if (sound.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
      isWanted = false // a call is going on
      showPlay()
      return
    }
    if (hasEnded) {
      hasEnded = false
      its.seekTo(0, MediaPlayer.SEEK_CLOSEST)
    }
    watched.jump()
    rate(its)
    its.start()
    hasAsked = false
    showPlay()
  }

  /** Has it play as fast as you chose, or at its own speed if it can't. */
  private fun rate(its: MediaPlayer) {
    try {
      its.playbackParams = PlaybackParams().setSpeed(rate())
    } catch (_: IllegalStateException) {
      return
    } catch (_: IllegalArgumentException) {
      return
    }
  }

  override fun pause() {
    isWanted = false
    isHeld = false
    if (isPlaying()) {
      note()
      player?.pause()
    }
    watched.jump()
    report()
    showPlay()
  }

  /** Plays it, or stops it. */
  private fun toggle() {
    when {
      player == null -> { // it couldn't be opened before
        isWanted = true
        open()
      }
      isPlaying() -> pause()
      else -> start()
    }
  }

  private fun skip(seconds: Int) {
    seek(now() + seconds * 1000)
  }

  private fun seek(ms: Int) {
    val its = player
    if (!isReady || its == null) return
    note()
    watched.jump()
    hasEnded = false
    hasMoved = true
    val at = max(0, min(its.duration - 200, ms))
    its.seekTo(at.toLong(), MediaPlayer.SEEK_CLOSEST)
    clock(at)
  }

  private fun rate(): Float = saved().getFloat("speed", 1f)

  /** Goes to the next speed, and from the fastest to the slowest. */
  private fun faster() {
    val now = max(0, SPEEDS.indexOfLast { abs(it - rate()) < 0.01f })
    saved().edit {
      putFloat("speed", SPEEDS[(now + 1) % SPEEDS.size])
    }
    showSpeed()
    if (isPlaying()) player?.let(::rate)
  }

  @SuppressLint("SetTextI18n") // the app speaks one language
  private fun showSpeed() {
    val rate = rate().toString().removeSuffix(".0") + "\u00d7"
    speed.text = rate
    speed.contentDescription = "$rate, speed"
  }

  private fun showPlay() {
    play.setImageDrawable(Icons.play(isPlaying()))
    Look.main(play)
    // named by what a press would do
    play.contentDescription = if (isPlaying()) "Pause" else "Play"
  }

  private fun clock(ms: Int) {
    said.at(ms)
    val all = player?.takeIf { isReady }?.duration ?: 0
    val hasHours = all >= 3_600_000
    val percent = watched.percent(all / 1000)
    time.text = buildString {
      if (all > 0) {
        append(clock(ms / 1000, hasHours))
        // A narrow one keeps the room for its timeline
        if (width == 0 || width >= px(290)) append(" / ").append(clock(all / 1000, hasHours))
      }
      if (percent > 0 && width >= px(620)) append(", $percent% watched")
    }
    bar.contentDescription = "Place in the vid" + if (percent > 0) ", $percent% watched" else ""
    if (!isDragging) bar.progress = ms / 100
    track.invalidateSelf()
  }

  // ---- how far you got

  private fun note() {
    watched.at(now() / 1000.0, rate())
  }

  private fun report() {
    told = System.currentTimeMillis()
    val hasSomething = watched.hasNew() || isReady && (watched.isOn() || hasEnded || hasMoved)
    val all = player?.duration ?: 0
    if (!hasSomething || all <= 0) return
    hasMoved = false
    val at = if (hasEnded) 0.0 else now() / 1000.0
    Playing.told(
      activity = activity,
      key = key,
      at = at,
      length = all / 1000.0,
      pieces = watched.take(),
    )
  }

  /** Gives the page of the wksht that goes with where the vid is, from 1, or 0 if it has none. */
  fun page(): Int {
    val time = now() / 1000
    var page = 0
    for (i in 0 until (turns?.length() ?: 0)) {
      val turn = turns?.optJSONArray(i)
      if (turn != null && (i == 0 || turn.optDouble(0) <= time)) page = turn.optInt(1)
    }
    return page
  }

  override fun turns(): Boolean = turns != null && turns.length() > 0

  /** Does what's to be done while it plays, and gives in how many ms to do so again. */
  private fun tick(): Long {
    if (!isPlaying()) return 250
    note()
    if (!isDragging) clock(now())
    if (System.currentTimeMillis() - told > 5_000) report()
    return ((said.next(now()) / rate()).toLong() + 5).coerceIn(15, 250) // when a caption is due
  }

  override fun headset(event: KeyEvent): Boolean {
    val does: () -> Unit =
      when (event.keyCode) {
        KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
        KeyEvent.KEYCODE_HEADSETHOOK -> ::toggle
        KeyEvent.KEYCODE_MEDIA_PLAY -> ::start
        KeyEvent.KEYCODE_MEDIA_PAUSE -> ::pause
        else -> return false
      }
    if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) does()
    return true
  }

  override fun close() {
    if (isClosed) return
    pause()
    isClosed = true
    activity.unregisterReceiver(unplugged)
    activity.getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(costs)
    main.removeCallbacks(ticks)
    player?.release()
    player = null
    isReady = false
    activity.getSystemService(AudioManager::class.java).abandonAudioFocusRequest(focus)
  }

  override fun onSurfaceTextureAvailable(texture: SurfaceTexture, width: Int, height: Int) {
    surface = Surface(texture)
    player?.setSurface(surface)
  }

  override fun onSurfaceTextureSizeChanged(texture: SurfaceTexture, width: Int, height: Int) = Unit

  override fun onSurfaceTextureDestroyed(texture: SurfaceTexture): Boolean {
    player?.setSurface(null)
    surface?.release()
    surface = null
    return true
  }

  override fun onSurfaceTextureUpdated(texture: SurfaceTexture) = Unit

  private companion object {
    val SPEEDS = floatArrayOf(0.75f, 1f, 1.25f, 1.5f, 1.75f, 2f)
    const val MATCH = LayoutParams.MATCH_PARENT
    val SOUND: AudioAttributes =
      AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
        .build()

    /** Writes a time, in seconds, as on a clock. */
    fun clock(all: Int, hasHours: Boolean): String {
      val minutes = all / 60
      val seconds = all % 60
      return if (hasHours) {
        "%d:%02d:%02d".format(Locale.ROOT, minutes / 60, minutes % 60, seconds)
      } else {
        "%d:%02d".format(Locale.ROOT, minutes, seconds)
      }
    }
  }
}
