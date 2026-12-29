package study.pane.app

import android.media.AudioManager
import android.view.View
import android.widget.TextView

/**
 * A vid that's opened while the phone rings.
 *
 * It stays silent and says that it isn't playing, and plays once the call is over and you want it.
 * It rings before this begins (inside.py).
 */
internal class Called(private val on: Inside) {
  private val sound = on.targetContext.getSystemService(AudioManager::class.java)

  /** Does all of it. */
  fun run() {
    on.wait("the call, and not mode ${sound.mode}") { isCalled() }
    val screen =
      on.open(WkshtActivity::class) {
        putExtra("path", Inside.WKSHT)
        putExtra("key", Inside.KEY)
        putExtra("vid", true)
        putExtra("beside", true)
      }
    val vid = on.until("the vid") { screen.desk?.run { side.film } as? Vid }
    val button = Its(vid).get<View>("play")
    on.wait("it can play") { Its(vid).get<Boolean>("isReady") }
    silent(vid, button)
    on.press(PLAY)
    silent(vid, button)
    on.asks("emu gsm cancel $CALLER")
    on.wait("the call is over") { !isCalled() }
    on.waitForIdleSync()
    check(!on.main(vid::isPlaying)) { "it began by itself after the call" }
    on.wait("it plays after the call") {
      if (!vid.isPlaying()) button.performClick() // Android gives the sound back a little later
      vid.isPlaying() && button.contentDescription == "Pause"
    }
    wide(vid)
    on.close(screen)
  }

  private fun isCalled() = sound.mode != AudioManager.MODE_NORMAL

  private fun silent(vid: Vid, button: View) {
    on.main {
      check(!vid.isPlaying()) { "it plays during the call" }
      check(button.contentDescription == PLAY) { "it says that it plays" }
      check(!Its(vid).get<Boolean>("isWanted")) { "it would begin by itself" }
    }
  }

  /** As wide as the screen, it also says how much of it you watched. */
  private fun wide(vid: Vid) {
    val time = Its(vid).get<TextView>("time")
    on.press("Dock the vid on top")
    on.wait("how much you watched") { time.text.endsWith("% watched") }
    on.press("Float the vid")
    on.wait("only where it is") { "watched" !in time.text }
  }

  private companion object {
    /** Who calls (inside.py). */
    const val CALLER = "5550100"
    const val PLAY = "Play"
  }
}
