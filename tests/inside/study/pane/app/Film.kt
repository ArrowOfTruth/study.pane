package study.pane.app

import android.content.BroadcastReceiver
import android.content.Intent
import android.media.AudioManager
import android.media.MediaPlayer
import android.view.KeyEvent
import android.view.MotionEvent
import android.widget.SeekBar
import android.widget.TextView
import java.io.File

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
    ends()
    breaks()
    streams()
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

  private fun says() = Its(vid).get<TextView>("says").text.toString()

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
      on.press("Captions")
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
    repeat(6) { on.press("Speed") }
    on.press("10 seconds ahead")
    on.press("10 seconds back")
  }

  /** Its end, and beginning again. */
  private fun ends() {
    val player = Its(vid).find("player")
    does("seek", 39_500)
    on.wait("the vid's end") { Its(vid).get<Boolean>("hasEnded") }
    on.press(PLAY)
    on.wait("it begins again", vid::isPlaying)
    val other = MediaPlayer()
    does("ended", other) // an older one's end means nothing
    does("prepared", other)
    other.release()
    check(Its(vid).find("player") === player && plays())
  }

  /** One that breaks, and one that can't be opened at all. */
  private fun breaks() {
    does("charged") // it's on the device, so nothing happens
    check(plays())
    does("failed", "1, 2")
    check(says() == "This vid can't be played (1, 2).") { says() }
    does("load", "/none/such")
    on.wait("it says that it's broken") { "can't be played" in says() }
    does("open")
    on.wait("it plays again", vid::isPlaying)
  }

  /** One that comes from OneDrive: the Wi-Fi goes, or its address is over. */
  private fun streams() {
    Its(vid).set(STREAMED, true)
    does("charged")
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

  private companion object {
    const val HEARD = "heard"
    const val STREAMED = "isStreamed"
    const val PLAY = "Play or pause"
  }
}
