package study.pane.app

import android.app.Activity
import android.app.Application
import android.os.Bundle

/**
 * Tells Live whether any screen of the app is in front, and says there what went on without one.
 *
 * It also begins the device's log, before anything else can go wrong.
 */
internal class App : Application() {
  override fun onCreate() {
    super.onCreate()
    DeviceLog.begin(this)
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
      count--
      if (count == 0) Live.front(this@App, false)
    }

    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {
      DeviceLog.opened()
    }

    override fun onActivityStarted(activity: Activity) = Unit

    override fun onActivityStopped(activity: Activity) = Unit

    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit

    override fun onActivityDestroyed(activity: Activity) = Unit
  }
}
