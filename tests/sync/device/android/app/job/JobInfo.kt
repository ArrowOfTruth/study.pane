package android.app.job

import android.content.ComponentName

/** What Android starts by itself, and when. */
class JobInfo private constructor() {
  /** The kind of connection it waits for. */
  val networkType: Int = 0

  /** Makes one. */
  @Suppress("UnusedParameter") // it has to be made just as Android's is
  class Builder(id: Int, its: ComponentName) {
    /** Has it wait for a connection. */
    fun setRequiredNetworkType(type: Int): Builder = this

    /** Has it come again. */
    fun setPeriodic(time: Long): Builder = this

    /** Has it last when the device starts again. */
    fun setPersisted(isPersisted: Boolean): Builder = this

    /** Has it wait a while. */
    fun setMinimumLatency(time: Long): Builder = this

    /** Has it go on for long. */
    fun setUserInitiated(isInitiated: Boolean): Builder = this

    /** Says how much it is. */
    fun setEstimatedNetworkBytes(down: Long, up: Long): Builder = this

    /** Makes it. */
    fun build(): JobInfo = JobInfo()
  }

  /** Android's own numbers. */
  companion object {
    /** One that's free. */
    const val NETWORK_TYPE_UNMETERED: Int = 2

    /** Any, but not while roaming. */
    const val NETWORK_TYPE_NOT_ROAMING: Int = 3
  }
}
