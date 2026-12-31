package study.pane.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.SurfaceTexture
import android.media.AudioManager
import android.media.MediaPlayer
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.Surface
import android.view.TextureView
import android.widget.SeekBar
import android.widget.TextView
import androidx.core.content.edit
import java.io.File
import org.json.JSONArray
import org.json.JSONObject

/**
 * The vid in its small window beside a wksht.
 *
 * What a call, a headset, the captions, and a broken vid do to it.
 */
internal class Film(private val on: Inside) {
  private val context = on.targetContext
  private val screen: WkshtActivity
  private val vid: Vid

  init {
    Store.spot(context, key = Inside.KEY, what = """{"at": 21.5, "pieces": [[20, 21.5]]}""")
    screen =
      on.open(WkshtActivity::class) {
        putExtra("path", Inside.WKSHT)
        putExtra("key", Inside.KEY)
        putExtra("vid", true)
        putExtra("beside", true)
      }
    vid = on.until("the vid") { screen.desk?.run { side.film } as? Vid }
    on.wait("the vid playing", vid::isPlaying)
  }

  /** Does all of it. */
  fun run() {
    calls()
    hears()
    captions()
    moves()
    narrows()
    ends()
    breaks()
    streams()
    loads()
    odd()
    bare()
    on.main {
      vid.close()
      vid.close()
      screen.finish()
    }
  }

  private fun does(name: String, vararg with: Any?): Any? = on.main {
    Its(vid).call(name, *with)
  }

  private fun plays() = on.main(vid::isPlaying)

  private fun says() = Its(vid).get<TextView>(SAYS).text.toString()

  /** A call, or another app that wants to be heard. */
  private fun calls() {
    does(HEARD, AudioManager.AUDIOFOCUS_LOSS_TRANSIENT)
    check(!plays()) { "it plays on during a call" }
    does(HEARD, AudioManager.AUDIOFOCUS_GAIN)
    on.wait("it goes on after the call", vid::isPlaying)
    does(HEARD, AudioManager.AUDIOFOCUS_LOSS)
    does(HEARD, AudioManager.AUDIOFOCUS_GAIN)
    does(HEARD, 0)
    check(!plays()) { "it began again by itself" }
  }

  /** A headset's buttons, and its plug. */
  private fun hears() {
    val key = { code: Int -> on.main { vid.headset(Inside.key(code)) } }
    check(key(KeyEvent.KEYCODE_MEDIA_PLAY))
    on.wait("the headset starts it", vid::isPlaying)
    check(key(KeyEvent.KEYCODE_MEDIA_PAUSE) && !plays())
    check(on.main { vid.headset(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_MEDIA_PLAY)) })
    check(!key(KeyEvent.KEYCODE_A) && !plays()) { "another key started it" }
    val held = KeyEvent(0, 0, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PLAY, 1)
    check(on.main { vid.headset(held) } && !plays()) { "a button that's held counts twice" }
    check(key(KeyEvent.KEYCODE_HEADSETHOOK))
    on.wait("its hook starts it too", vid::isPlaying)
    val plug = Its(vid).get<BroadcastReceiver>("unplugged")
    on.main { plug.onReceive(context, Intent()) }
    check(!plays()) { "it plays on without the headset" }
    check(key(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE))
    on.wait("it plays", vid::isPlaying)
  }

  /** How large the captions are, and off. */
  private fun captions() {
    val said = Its(vid).get<Said>("said")
    check(said.any()) { "there are no captions" }
    for (size in listOf(Said.NAMES.lastIndex, 0, 2)) {
      on.press("CC, captions")
      on.press(Said.NAMES[size])
      on.wait("the captions are ${Said.NAMES[size]}") { said.size() == size }
    }
    for (at in listOf(0, 2_000, 2_100, 19_500, 22_000, 39_900)) {
      on.main {
        said.at(at)
        check(said.next(at) >= 0)
      }
      on.draw(vid)
    }
  }

  /** Its timeline, and its speed. */
  private fun moves() {
    val bar = Its(vid).get<SeekBar>("bar")
    val ways = listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_MOVE, MotionEvent.ACTION_UP)
    for (action in ways) {
      on.main {
        val touch = Inside.touch(action, x = bar.width / 2f, y = bar.height / 2f)
        bar.dispatchTouchEvent(touch)
        touch.recycle()
      }
      on.waitForIdleSync()
    }
    on.wait("it's near its middle") { Its(vid).ask<Int>("now") in 15_000..25_000 }
    val speeds =
      List(6) {
        on.press("${Its(vid).get<TextView>(SPEED).text}, speed")
        Its(vid).get<MediaPlayer>(PLAYER).playbackParams.speed == Its(vid).ask<Float>("rate")
      }
    check(plays() && speeds.all { it }) { "it plays on as fast as before" }
    refused()
    on.press("+10 seconds")
    on.press("\u221210 seconds")
  }

  /** A speed that this device won't play at: it goes on as it was. */
  private fun refused() {
    val saved = Its(vid).ask<SharedPreferences>("saved")
    val speed = saved.getFloat(SPEED, 1f)
    saved.edit(commit = true) { putFloat(SPEED, -1f) }
    does("rate", Its(vid).get<MediaPlayer>(PLAYER))
    check(plays()) { "a speed it can't play at stops it" }
    saved.edit(commit = true) { putFloat(SPEED, speed) }
  }

  /** In a narrow window the timeline has the room: only where it is shows, and not its length. */
  private fun narrows() {
    val time = Its(vid).get<TextView>("time")
    val says = { dp: Int ->
      on.main {
        vid.right = vid.left + Look.px(context, dp.toFloat())
        Its(vid).call(CLOCK, 21_000)
        time.text.toString()
      }
    }
    check(says(280) == "0:21") { "in a narrow one it says ${time.text}" }
    check(says(300).startsWith("0:21 / ")) { "it says ${time.text}" }
    Its(vid).set(READY, false)
    check(says(300).isEmpty()) { "it says ${time.text}, and there's no vid" }
    Its(vid).set(READY, true)
    on.main { vid.requestLayout() }
  }

  /** Its end, and beginning again. */
  private fun ends() {
    val player = Its(vid).find(PLAYER)
    does("seek", 39_500)
    on.wait("the vid's end") { Its(vid).get<Boolean>("hasEnded") }
    on.press(PLAY)
    on.wait("it begins again", vid::isPlaying)
    check(on.has("Pause") && !on.has(PLAY)) { "it says Play while it plays" }
    val other = MediaPlayer()
    does("ended", other) // an older one's end means nothing
    does("prepared", other)
    other.release()
    check(Its(vid).find(PLAYER) === player && plays())
  }

  /** One that breaks, and one that can't be opened at all. */
  private fun breaks() {
    does(CHARGED) // it's on the device, so nothing happens
    check(plays())
    does("failed", "1, 2")
    check(says() == "This vid can't be played (1, 2).") { says() }
    does(LOAD, "/none/such")
    on.wait("it says that it's broken") { "can't be played" in says() }
    does("open")
    on.wait("it plays again", vid::isPlaying)
    gone()
  }

  /** The place for its picture is gone already, when it's opened. */
  private fun gone() {
    val place = Its(vid).find(SURFACE)
    Its(vid).set(SURFACE, to = Surface(SurfaceTexture(0)).apply { release() })
    does(LOAD, checkNotNull(Playing.here(screen, Inside.KEY)).path)
    check(says().startsWith("This vid can't be played: ")) { says() }
    Its(vid).set(SURFACE, to = place)
    does("open")
    on.wait("it plays once more", vid::isPlaying)
  }

  /** One that comes from OneDrive: the Wi-Fi goes, or its address is over. */
  private fun streams() {
    Its(vid).set(STREAMED, true)
    does(CHARGED)
    check(says() == Playing.COSTS) { says() }
    on.press(PLAY) // it's on the device after all
    on.wait("it plays", vid::isPlaying)
    Its(vid).set(STREAMED, true)
    val file = checkNotNull(Playing.here(screen, Inside.KEY))
    val aside = File(context.cacheDir, "aside")
    check(file.renameTo(aside))
    does("failed", "3, 4")
    on.wait("it asks for another address") { "isn't on this device" in says() }
    check(Its(vid).get<Boolean>("hasAsked"))
    check(aside.renameTo(file))
  }

  /** It begins where you were unless that's its very end, and waits when you stopped it. */
  private fun loads() {
    val file = checkNotNull(Playing.here(screen, Inside.KEY)).path
    val loads = { from: Int, isWanted: Boolean ->
      on.main {
        Its(vid).set(FROM, from)
        Its(vid).set("isWanted", isWanted)
        Its(vid).call(LOAD, file)
      }
      on.wait("it can play") { Its(vid).get<Boolean>(READY) }
    }
    loads(39_990, true)
    on.wait("it plays from its beginning", vid::isPlaying)
    Its(vid).set(STREAMED, true)
    loads(20_000, false)
    check(!plays()) { "it plays though you stopped it" }
    check(on.main { Its(vid).get<TextView>(SAYS).isShown }) { "nothing's said until its picture" }
    does("info", MediaPlayer.MEDIA_INFO_BUFFERING_START)
    check(says() == "Loading")
    does("info", MediaPlayer.MEDIA_INFO_BUFFERING_END)
    does("info", 0)
    check(!on.main { Its(vid).get<TextView>(SAYS).isShown })
    Its(vid).set(STREAMED, false)
    val bad = File(context.cacheDir, "bad.mkv").apply { writeText("no vid") }
    does(LOAD, bad.path)
    on.wait("it says that it isn't a vid") { "can't be played (" in says() }
    bad.delete()
    does("open")
    on.wait("it can play again") { Its(vid).get<Boolean>(READY) }
  }

  /** Its player is gone, its picture's place goes and comes back, and an hour is said as one. */
  private fun odd() {
    val picture = Its(vid).get<TextureView>("picture")
    on.wait("its picture") { picture.surfaceTexture != null }
    on.main {
      val texture = checkNotNull(picture.surfaceTexture)
      vid.onSurfaceTextureSizeChanged(texture, 1, 1)
      check(vid.onSurfaceTextureDestroyed(texture))
      check(vid.onSurfaceTextureDestroyed(texture))
      vid.onSurfaceTextureAvailable(texture, 1, 1)
    }
    val clock = Its(checkNotNull(Its(vid).find("Companion")))
    check(clock.call(CLOCK, 3_700, true) == "1:01:40")
    check(clock.call(CLOCK, 100, false) == "1:40")
    on.main {
      val player = Its(vid).get<MediaPlayer>(PLAYER)
      Its(vid).call(CLOCK, 0)
      Its(vid).set("isDragging", true)
      Its(vid).call(CLOCK, 30_000)
      Its(vid).set("isDragging", false)
      player.release()
      Its(vid).set(FROM, 5_000)
      check(Its(vid).ask<Int>("now") == 5_000) { "it forgot where it was" }
      Its(vid).call("rate", player)
      Its(vid).set(PLAYER, null)
      Its(vid).set(READY, false)
      for (name in listOf("start", "report", "showPlay")) Its(vid).call(name)
      Its(vid).call("seek", 1_000)
      Its(vid).call("open")
    }
    on.wait("it can play once more") { Its(vid).get<Boolean>(READY) }
  }

  /** One that isn't in the list, so it has no captions, no turns, and no copy anywhere. */
  private fun bare() {
    val room =
      object : Beside.Room {
        override fun room(left: Int, top: Int, right: Int, settled: Boolean) = Unit

        override fun close() = Unit
      }
    // its captions are damaged, and then they can't even be read
    val captions = File(Store.here(context), DAMAGED).apply { writeText("no captions") }
    for ((key, isReadable) in listOf("test.999|none" to true, ODD to true, ODD to false)) {
      check(captions.setReadable(isReadable))
      val turns = JSONArray("""[[3, 1], [9, 2], "none"]""")
      val kept = context.getSharedPreferences("vids", Context.MODE_PRIVATE)
      val all = JSONObject(kept.getString("all", null) ?: "{}")
      val odd = JSONObject().put("turns", turns).put("at", 4).put("captions", DAMAGED)
      Store.vids(context, "${all.put(ODD, odd)}")
      Store.spot(context, key = ODD, what = """{"at": 4}""")
      on.main {
        val its = Vid(screen, key, room)
        check(!Its(its).get<Said>("said").any() && its.turns() == (key == ODD))
        check(its.page() == if (key == ODD) 1 else 0)
        check(Its(its).get<TextView>(SAYS).text == "There's no saved copy of this vid.")
        its.lay(width = 0, height = 0, bar = 0)
        its.close()
        Its(its).call(CHARGED)
      }
    }
    captions.delete()
  }

  private companion object {
    const val CHARGED = "charged"
    const val CLOCK = "clock"
    const val DAMAGED = "damaged.captions.json"
    const val SURFACE = "surface"
    const val SPEED = "speed"
    const val FROM = "from"
    const val LOAD = "load"
    const val ODD = "test.999|odd"
    const val PLAYER = "player"
    const val SAYS = "says"
    const val READY = "isReady"
    const val HEARD = "heard"
    const val STREAMED = "isStreamed"
    const val PLAY = "Play"
  }
}
