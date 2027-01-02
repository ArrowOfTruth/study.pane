package study.pane.sync

import study.pane.app.Drive

/** What the app's own code calls around each step, once Stepped has put it there. */
internal object Step {
  /**
   * Once it's ended nothing of it changes anything anymore, whatever its threads still run into.
   */
  @Volatile private var isOver = false

  /** Hears that this call comes next. */
  @JvmStatic
  fun before(call: String) {
    tell(call, isAfter = false)
  }

  /** Hears that it's over. */
  @JvmStatic
  fun after(call: String) {
    tell(call, isAfter = true)
  }

  private fun tell(call: String, isAfter: Boolean) {
    if (isOver) throw Cloud.Ended()
    try {
      Drive.cloud.stepped(Drive.me, call, isAfter)
    } catch (e: Cloud.Ended) {
      isOver = true
      throw e
    }
  }
}
