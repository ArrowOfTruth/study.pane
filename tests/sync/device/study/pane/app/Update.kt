package study.pane.app

import android.content.Context

/** Stands in for newer versions of the app: there never is one here. */
@Suppress("UnusedParameter") // it has to be asked just as the real one is
internal object Update {
  /** Looks for one. */
  @JvmStatic
  fun quietly(context: Context) {
    // there is none
  }
}
