package android.app.job

import android.content.ComponentName

/** What Android starts by itself, and when. */
class JobInfo private constructor(private val from: Builder) {
  /** Its number. */
  val id: Int
    get() = from.id

  /** The kind of connection it waits for. */
  val networkType: Int
    get() = from.type

  /** Whether it goes on for long, since you asked for it. */
  val isUserInitiated: Boolean
    get() = from.isLong

  /** How much it brings down, in bytes. */
  val estimatedNetworkDownloadBytes: Long
    get() = from.size

  /** Makes one. */
  @Suppress("UnusedParameter") // it has to be made just as Android's is
  class Builder(
    /** Its number. */
    internal val id: Int,
    its: ComponentName,
  ) {
    /** The kind of connection. */
    internal var type = 0
      private set

    /** Whether it goes on for long. */
    internal var isLong = false
      private set

    /** How much it brings down. */
    internal var size = 0L
      private set

    /** Has it wait for a connection. */
    fun setRequiredNetworkType(type: Int): Builder = apply { this.type = type }

    /** Has it come again. */
    fun setPeriodic(time: Long): Builder = this

    /** Has it last when the device starts again. */
    fun setPersisted(isPersisted: Boolean): Builder = this

    /** Has it wait a while. */
    fun setMinimumLatency(time: Long): Builder = this

    /** Has it go on for long. */
    fun setUserInitiated(isInitiated: Boolean): Builder = apply { isLong = isInitiated }

    /** Says how much it is. */
    fun setEstimatedNetworkBytes(down: Long, up: Long): Builder = apply { size = down }

    /** Makes it. */
    fun build(): JobInfo = JobInfo(this)
  }

  /** Android's own numbers. */
  companion object {
    /** One that's free. */
    const val NETWORK_TYPE_UNMETERED: Int = 2

    /** Any, but not while roaming. */
    const val NETWORK_TYPE_NOT_ROAMING: Int = 3
  }
}
