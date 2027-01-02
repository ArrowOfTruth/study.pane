package study.pane.app

import android.app.Activity
import android.app.Application
import android.os.Bundle
import android.view.inputmethod.InputMethodManager

/**
 * Tells Live whether any screen of the app is in front, and says there what went on without one.
 */
internal class App : Application() {
  override fun onCreate() {
    super.onCreate()
    registerActivityLifecycleCallbacks(Front())
  }

  /** Counts the screens in front: two beside each other can both be. */
  private inner class Front : ActivityLifecycleCallbacks {
    private var count = 0

    override fun onActivityResumed(activity: Activity) {
      count++
      if (count == 1) Live.front(this@App, true)
      Opener.aside(activity)
    }

    override fun onActivityPaused(activity: Activity) {
      if (activity.isInMultiWindowMode) letGo(activity)
      count--
      if (count == 0) Live.front(this@App, false)
    }

    /**
     * Puts the keyboard away when you leave a split screen while you type on it.
     *
     * There Android itself notes whether the keyboard is wanted. If you leave while it's up, that
     * stays noted, also once the split screen is gone: the keyboard then comes up by itself each
     * time something closes over another screen (2027.01.02). Back where you typed, it comes up
     * again. Touching the other half doesn't leave this one.
     */
    private fun letGo(activity: Activity) {
      activity
        .getSystemService(InputMethodManager::class.java)
        .hideSoftInputFromWindow(activity.window.decorView.windowToken, 0)
    }

    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit

    override fun onActivityStarted(activity: Activity) = Unit

    override fun onActivityStopped(activity: Activity) = Unit

    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit

    override fun onActivityDestroyed(activity: Activity) = Unit
  }
}
