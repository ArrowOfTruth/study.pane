package study.pane.app

import android.app.job.JobInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkCapabilities.Companion.CABLE
import android.net.NetworkCapabilities.Companion.HOME
import android.net.NetworkCapabilities.Companion.MOBILE
import android.net.NetworkCapabilities.Companion.WIFI
import java.time.YearMonth
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Which connections it syncs over: what you chose, and nothing large where it may cost. */
internal class NetTest : Answered() {
  private val mobile = NetworkCapabilities(MOBILE, listOf(HOME))

  private fun on(can: NetworkCapabilities?) {
    ConnectivityManager.now = Network(can)
  }

  private fun said(large: Boolean) = wrong { Net.use(its.context, large) }

  @Test
  fun `over Wi-Fi everything goes`() {
    assertTrue(Net.may(its.context, large = true))
    assertEquals("Wi-Fi", Net.name(its.context))
  }

  @Test
  fun `over mobile data everything but what's large`() {
    on(mobile)
    assertTrue(Net.may(its.context, large = false))
    assertEquals("That's large, so it waits for Wi-Fi.", said(large = true))
    assertEquals("mobile data", Net.name(its.context))
    assertEquals(JobInfo.NETWORK_TYPE_NOT_ROAMING, Net.job(its.context))
  }

  @Test
  fun `nothing while roaming`() {
    on(NetworkCapabilities(MOBILE, emptyList()))
    assertEquals("This device is roaming, so syncing waits for Wi-Fi.", said(large = false))
  }

  @Test
  fun `nothing over mobile data once you chose Wi-Fi only`() {
    on(mobile)
    Net.mobile(its.context, on = false)
    assertFalse(Net.may(its.context, large = false))
    assertTrue("may charge for data" in said(large = false))
    assertEquals(JobInfo.NETWORK_TYPE_UNMETERED, Net.job(its.context))
    on(NetworkCapabilities(WIFI, listOf(25))) // free for now
    assertTrue(Net.may(its.context, large = false))
  }

  @Test
  fun `without a connection, or when it just went, it says so`() {
    on(null)
    assertTrue("can't be reached" in said(large = false))
    ConnectivityManager.now = null
    assertTrue("can't be reached" in said(large = false))
    assertEquals("", Net.name(its.context))
    on(NetworkCapabilities(CABLE))
    assertEquals("a cable", Net.name(its.context))
  }

  @Test
  fun `only what may cost something is counted, by the month`() {
    val count = { network: Network?, bytes: Long -> Net.count(its.context, network, bytes) }
    count(null, 5)
    count(Network(), 5)
    count(Network(can = null), 5)
    count(Network(mobile), 0)
    assertEquals(0, Net.used(its.context))
    count(Network(mobile), 5)
    count(Network(mobile), 6)
    assertEquals(11, Net.used(its.context))
    val saved = its.context.getSharedPreferences("sync", 0)
    saved.edit().putString("month", "${YearMonth.now().minusMonths(1)}").commit()
    assertEquals(0, Net.used(its.context))
  }
}
