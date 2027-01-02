package study.pane.app

import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.SystemClock
import java.io.FileNotFoundException
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONObject
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource

/** When it syncs, what's left to Android to start, and how all that is said. */
internal class SyncTest : Answered() {
  private lateinit var there: Online

  /** Has it sync once, with a wksht and a vid there. */
  private fun begin() {
    its.signIn()
    there = Online(its)
    there.files[Store.SNAPSHOT] = "{}"
    there.files[WKSHT] = "a wksht"
    there.files[VID] = "a vid"
    assertEquals("", its.sync())
  }

  /** Gives what each of Android's jobs waits for, by its number. */
  private fun jobs() = JobScheduler.waiting.mapValues { (_, job) -> job.networkType }

  /** Writes on the wksht, and waits until the sync that it starts is over. */
  private fun write(text: String) {
    Store.file(its.context, WKSHT)?.writeText(text)
    Sync.changed(its.context, WKSHT)
    its.sync()
  }

  /**
   * Waits until the sync that was just started is over, if one was. It asks nothing of its own.
   *
   * Syncs go one at a time, in the order they came, so the job of a device that isn't signed in is
   * done only after those before it. Sync.isQueued and Sync.isRunning can't tell: both are false
   * for a moment while one starts.
   */
  private fun over() {
    val done = CountDownLatch(1)
    Sync.job(Answers.Disk(folder.resolve("signed out").toFile()), done::countDown)
    check(done.await(20, TimeUnit.SECONDS)) { "it's still syncing" }
  }

  /** One that a test started last still writes in the folder, which goes after the test. */
  @AfterEach fun leaveNothingRunning() = over()

  @Test
  fun `what you wrote without a connection goes as soon as there's one, over what you chose`() {
    begin()
    ConnectivityManager.now = null
    write(NEW)
    assertEquals(mapOf(SOON to ANY, HOURLY to ANY), jobs())
    assertTrue(Sync.more(its.context, SOON), "Android wouldn't try it again")
    assertFalse(Sync.more(its.context, HOURLY), "that one comes again by itself")
    Net.mobile(its.context, on = false)
    assertEquals(mapOf(SOON to FREE, HOURLY to FREE), jobs())
    ConnectivityManager.now = Network()
    Sync.kick(its.context, all = false)
    assertEquals("", its.sync())
    assertEquals(NEW, there.files[WKSHT])
    assertEquals(mapOf(HOURLY to FREE), jobs())
    assertFalse(Sync.more(its.context, SOON))
  }

  @Test
  fun `a vid you want waits for Wi-Fi, and the rest doesn't`() {
    begin()
    val mobile = NetworkCapabilities(NetworkCapabilities.MOBILE, listOf(NetworkCapabilities.HOME))
    ConnectivityManager.now = Network(mobile)
    Sync.want(its.context, Rules.VIDS, on = true)
    val big = checkNotNull(JobScheduler.waiting[BIG]) { "Android isn't asked for a long download" }
    assertTrue(big.isUserInitiated && big.networkType == FREE)
    assertEquals(5, big.estimatedNetworkDownloadBytes)
    write(NEW)
    assertEquals(NEW, there.files[WKSHT])
    assertNull(Store.file(its.context, VID))
    assertEquals(FREE, jobs()[LARGE])
    assertTrue(Sync.more(its.context, LARGE))
    ConnectivityManager.now = Network()
    Sync.kick(its.context, all = false)
    its.sync()
    assertEquals("a vid", Store.file(its.context, VID)?.readText())
    assertNull(jobs()[LARGE])
    assertFalse(Sync.more(its.context, LARGE))
  }

  @Test
  fun `one you no longer want is asked of nobody, and once you're signed out nothing is`() {
    begin()
    Sync.want(its.context, Rules.BOOKS, on = false)
    assertNull(JobScheduler.waiting[BIG])
    write(NEW)
    assertFalse(jobs().isEmpty())
    Sync.forget(its.context)
    assertTrue(jobs().isEmpty(), "${jobs()}")
  }

  @Test
  fun `a choice counts from then on, and one about versions that are gone does nothing`() {
    begin()
    val mine = Asks.question(here = "a", there = "b")
    Asks.take(its.context, mapOf(WKSHT to mine))
    ConnectivityManager.now = null
    Asks.waits(its.context, WKSHT, on = true)
    val says = { what: String -> JSONObject(Sync.status(its.context)).optLong(what) }
    val asks = { says("asks") }
    val picks = { there: String ->
      Sync.answer(context = its.context, path = WKSHT, pick = "mine", here = "a", there = there)
    }
    its.sync()
    assertEquals(1, asks())
    assertEquals(0, says("waiting"), "it waits for you, and not to go to OneDrive")
    assertFalse(picks("c"))
    assertEquals(1, asks())
    assertTrue(picks("b"))
    assertEquals(0, asks())
    assertEquals(1, says("waiting"), "once you've chosen, it goes as any other")
  }

  @Test
  fun `in front, it looks for news at most once a minute`() {
    begin()
    val looks = { minutes: Long ->
      its.asked.clear()
      SystemClock.ahead = TimeUnit.MINUTES.toMillis(minutes)
      Sync.look(its.context)
      over()
      its.asked.isNotEmpty()
    }
    assertFalse(looks(0))
    assertTrue(looks(2))
  }

  @Test
  fun `a fault that isn't about OneDrive is told with its name`() {
    assertEquals("no room", Sync.plain(IOException("no room")))
    assertEquals(Drive.Missing().message, Sync.plain(Drive.Missing()))
    val why = FileNotFoundException("a.pdf")
    assertEquals("That didn't work: $why", Sync.plain(why))
  }

  @ParameterizedTest
  @CsvSource(
    "1, 1 KB",
    "999999, 999 KB",
    "1500000, 1.5 MB",
    "10000000, 10 MB",
    "1500000000, 1.5 GB",
  )
  fun `a size is said as Android says it`(size: Long, said: String) {
    assertEquals(said, Sync.mb(size))
  }

  private companion object {
    const val ANY = JobInfo.NETWORK_TYPE_NOT_ROAMING
    const val FREE = JobInfo.NETWORK_TYPE_UNMETERED

    // The numbers of its jobs (Sync)
    const val SOON = 1
    const val HOURLY = 2
    const val BIG = 3
    const val LARGE = 4
    const val NEW = "written on"
    const val VID = "kite.101/_untracked/source/vids/lec/ch.03/moss/a.mkv"
    const val WKSHT = "kite.101/product/wkshts/lec/ch.03/a.wksht.pdf"
  }
}
