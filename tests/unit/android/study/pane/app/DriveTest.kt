package study.pane.app

import android.net.ConnectivityManager
import android.os.SystemClock
import java.io.File
import java.io.RandomAccessFile
import java.net.SocketException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource
import study.pane.app.Answers.Companion.pass
import study.pane.app.Answers.Companion.say

/** What the app does with everything OneDrive can answer, also when that makes no sense. */
internal class DriveTest : Answered() {
  /** Where a file goes up. */
  private val to: Answer
    get() = say(200, """{"uploadUrl": "${its.at}/up"}""")

  @BeforeEach
  fun begin() {
    its.signIn()
  }

  /** Has the clock as it was, and nothing wait for it in the next test. */
  @AfterEach
  fun end() {
    SystemClock.ahead = 0
    Drive::class.java.getDeclaredField("hold").apply { isAccessible = true }.setLong(Drive, 0)
  }

  private fun file(text: String): File = folder.resolve("f").toFile().apply { writeText(text) }

  private fun up(was: Drive.Item?, text: String = "text", stop: Boolean = false) =
    Drive.upload(context = its.context, path = "a/f", was = was, from = file(text)) { stop }

  private fun item(tag: String = "t") =
    Drive.Item(
      name = "f",
      id = "i",
      hash = "h",
      tag = tag,
      isFolder = false,
      isFile = true,
      size = 4,
      time = 0,
    )

  @ParameterizedTest
  @CsvSource(
    delimiter = '|',
    value =
      [
        "404 | {} | That folder isn't in your OneDrive.",
        "409 | {} | It changed in OneDrive meanwhile.",
        "412 | {} | It changed in OneDrive meanwhile.",
        "507 | {} | Your OneDrive is full, so nothing more can be uploaded.",
        "400 | {} | OneDrive said no (400).",
        """400 | {"error": {"message": "It broke.\nmore", "code": "c"}} | OneDrive said no (400, It broke.).""",
        """400 | {"error": {"code": "c"}} | OneDrive said no (400, c).""",
        "503 | {} | OneDrive asked the app to wait. It's tried again after that.",
        "400 | <html> | OneDrive said no (400).",
      ],
  )
  fun `each thing it can say no with`(status: Int, body: String, said: String) {
    its.next(say(status, body))
    assertEquals(said, wrong { Drive.at(its.context, "a/f") })
  }

  @Test
  fun `when it has trouble of its own, it's asked again later`() {
    its.next(say(500))
    val trouble = assertThrows(Drive.Trouble::class.java) { Drive.item(its.context, "i") }
    assertEquals(0, trouble.wait)
    its.next(say(410))
    assertThrows(Drive.Over::class.java) { Drive.item(its.context, "i") }
  }

  @Test
  fun `nothing is asked while it wants to be left alone`() {
    // Long enough for the slowest computer, and the clock goes on by itself
    its.next(say(429, "{}", "Retry-After" to "600"))
    assertEquals(600, assertThrows(Drive.Trouble::class.java) { Drive.item(its.context, "i") }.wait)
    val before = its.asked.size
    assertTrue("wait" in wrong { Drive.item(its.context, "i") })
    assertTrue("left alone" in wrong { Drive.live(its.context) })
    assertEquals(before, its.asked.size)
    SystemClock.ahead += TimeUnit.SECONDS.toMillis(600)
    its.next(say(429, "{}", "Retry-After" to "soon"))
    assertEquals(0, assertThrows(Drive.Trouble::class.java) { Drive.item(its.context, "i") }.wait)
  }

  @Test
  fun `a pass that's refused is asked for once more`() {
    its.next(say(401), say(200, pass()), say(200, """{"id": "i", "file": {"hashes": {}}}"""))
    val one = Drive.item(its.context, "i")
    assertEquals(listOf("i", "", true, false), listOf(one.id, one.hash, one.isFile, one.isFolder))
    assertEquals(listOf("GET", "POST", "GET"), its.asked.map { it.substringBefore(' ') })
  }

  @Test
  fun `an answer that makes no sense changes nothing`() {
    its.next(say(200))
    assertTrue("had no list" in wrong { Drive.list(its.context, "i") })
    its.next(say(200, """{"value": [], "@odata.nextLink": "https://x.example/"}"""))
    assertTrue("somewhere else" in wrong { Drive.list(its.context, "i") })
    its.next(say(200, "<html>"))
    assertTrue("This Wi-Fi may need you" in wrong { Drive.list(its.context, "i") })
    its.next(say(200))
    assertTrue(ELSEWHERE in wrong { Drive.live(its.context) })
    its.next(say(302, ""))
    assertTrue(ELSEWHERE in wrong { Drive.address(its.context, "i") })
    its.next(say(302, "", LOCATION to "http://x.example/"))
    assertTrue(ELSEWHERE in wrong { Drive.address(its.context, "i") })
  }

  @Test
  fun `the live line's address is only asked for with a pass that's good`() {
    its.next(say(401))
    assertEquals("the sign-in is over", wrong { Drive.live(its.context) })
    its.next(say(404))
    assertThrows(Drive.Missing::class.java) { Drive.live(its.context) }
    its.next(say(200, """{"notificationUrl": "https://x.example/"}"""))
    assertEquals("https://x.example/", Drive.live(its.context).optString("notificationUrl"))
  }

  @Test
  fun `what changed, and when that's too much`() {
    val changed = mutableSetOf<String>()
    val more = """"@odata.nextLink": "${its.at}/more""""
    its.next(
      say(200, """{"value": [{"id": "a", "parentReference": {"id": "b"}}], $more}"""),
      say(200, """{"value": [{"id": "c"}], "@odata.deltaLink": "mark"}"""),
    )
    assertEquals("mark", Drive.since(its.context, mark = "", changed = changed))
    assertEquals(setOf("a", "b", "c"), changed)
    repeat(20) { its.next(say(200, "{$more}")) }
    assertThrows(Drive.Over::class.java) {
      Drive.since(its.context, mark = "${its.at}/mark", changed = changed)
    }
  }

  @Test
  fun `where a file with a name is, when some of what's found has gone`() {
    val found =
      listOf("other", "x", "x", "x").mapIndexed { i, name ->
        """{"id": "$i", "name": "$name"}"""
      }
    its.next(
      say(200, """{"value": $found}"""),
      say(404),
      say(200),
      say(200, """{"parentReference": {"path": "/drive/root:/a%20b"}}"""),
    )
    assertEquals(listOf("a b/x"), Drive.named(its.context, "x"))
  }

  @Test
  fun `a file that comes down, that's refused, and that's stopped`() {
    val to = folder.resolve("to").toFile()
    val go = say(302, "", LOCATION to "${its.at}/f")
    val get = { stop: Boolean ->
      Drive.download(context = its.context, id = "i", to = to, large = true) { stop }
    }
    its.next(go, say(200, "text"))
    get(false)
    assertEquals("text", to.readText())
    its.next(go, say(200, "text"))
    get(true)
    assertEquals("", to.readText())
    its.next(go, say(404))
    assertThrows(Drive.Missing::class.java) { get(false) }
    its.next(say(302, "", LOCATION to "http://127.0.0.1:1/f"))
    assertTrue(ELSEWHERE in wrong { get(false) })
  }

  @Test
  fun `a file that goes up in its place`() {
    its.next(to, say(201, THERE))
    assertEquals("h", up(item()).hash)
    its.next(to, say(200, """{"id": "i"}"""), say(200, """{"id": "i", "eTag": "new"}"""))
    assertEquals("new", up(item()).tag)
  }

  @Test
  fun `a large one goes up in pieces, each only after the one before it`() {
    val large = folder.resolve("large").toFile()
    RandomAccessFile(large, "rw").use { it.setLength(PIECE + 1) }
    val up = {
      Drive.upload(context = its.context, path = "a/f", was = item(), from = large) { false }
    }
    its.next(to, say(202), say(201, THERE))
    assertEquals("h", up().hash)
    assertEquals(listOf("PUT /up", "PUT /up"), its.asked.toList().takeLast(2))
    its.next(to, say(200)) // it can't have all of it yet
    assertTrue("said no" in wrong(up))
    assertEquals(TAKEN_BACK, its.asked.last())
  }

  @Test
  fun `one that can't go up is taken back, and what's there stays`() {
    assertEquals("the file is empty", wrong { up(item(), "") })
    assertTrue("which version" in wrong { up(item(tag = "")) })
    for (status in listOf(409, 412)) {
      its.next(to, say(status))
      assertThrows(Drive.Changed::class.java) { up(item()) }
    }
    its.next(to, say(507), say(200))
    assertTrue("full" in wrong { up(item()) })
    assertEquals(TAKEN_BACK, its.asked.last())
    its.next(to, { line, _ -> line.close() })
    assertTrue("can't be reached" in wrong { up(item()) })
    its.next(to, say(200))
    assertEquals("Stopped.", wrong { up(item(), stop = true) })
    assertEquals(TAKEN_BACK, its.asked.last())
  }

  @Test
  fun `a folder that isn't there is made, unless another device just did`() {
    val done = say(200, THERE)
    val upNew = { path: String ->
      Drive.upload(context = its.context, path = path, was = null, from = file("text")) { false }
    }
    for (answer in listOf(say(201), say(409))) {
      its.next(say(404), say(200, """{"id": "up"}"""), answer, say(200, """{"id": "new"}"""))
      its.next(to, done)
      assertEquals("i", upNew("a/b/f").id)
    }
    its.next(say(404))
    assertEquals("That folder isn't in your OneDrive.", wrong { upNew("a/f") })
  }

  @Test
  fun `without a connection it says so`() {
    ConnectivityManager.now = null
    assertTrue("can't be reached" in wrong { Drive.item(its.context, "i") })
  }

  @Test
  fun `a name that isn't found, or no answer in time, is said as no connection`() {
    for (why in listOf(UnknownHostException("no such name"), SocketTimeoutException("no answer"))) {
      ConnectivityManager.now = Failing { why }
      val trouble = assertThrows(Drive.Trouble::class.java) { Drive.item(its.context, "i") }
      assertEquals(OFFLINE, trouble.message)
      assertEquals(why, trouble.cause)
    }
  }

  @Test
  fun `a file that can't be found where OneDrive points says there's no connection`() {
    val to = folder.resolve("to").toFile()
    val why = UnknownHostException("no such name")
    ConnectivityManager.now = Failing { url -> why.takeIf { "/elsewhere" in url.path } }
    its.next(say(302, "", LOCATION to "${its.at}/elsewhere"))
    val said = wrong {
      Drive.download(context = its.context, id = "i", to = to, large = true) { false }
    }
    assertEquals(OFFLINE, said)
    assertFalse(to.exists())
  }

  @Test
  fun `why a file couldn't go up is said, also when it can't be taken back`() {
    var sent = 0
    val gone = SocketException("gone")
    // the file goes to /up, and then it's asked there to forget it
    ConnectivityManager.now = Failing { url -> gone.takeIf { url.path == "/up" && ++sent > 1 } }
    its.next(to, say(507))
    assertEquals("Your OneDrive is full, so nothing more can be uploaded.", wrong { up(item()) })
    assertEquals(2, sent)
  }

  @Test
  fun `a trouble that's copied to show where it came from says and asks the same`() {
    val trouble = Drive.Trouble("Wait.", wait = 600)
    val copy = trouble.copyForStackTraceRecovery()
    assertEquals("Wait.", copy.message)
    assertEquals(600, copy.wait)
    assertEquals(trouble, copy.cause)
  }

  @Test
  fun `only this computer can stand in for Microsoft`() {
    assertEquals(its.at, Drive.server(its.context, "real"))
    its.saved.edit().putString("test.server", "https://x.example").commit()
    assertEquals("real", Drive.server(its.context, "real"))
    its.saved.edit().putString("test.server", its.at).commit()
  }

  private companion object {
    const val LOCATION = "Location"
    const val TAKEN_BACK = "DELETE /up"
    const val OFFLINE = "Microsoft can't be reached. Check that this device is online."
    const val THERE = """{"id": "i", "file": {"hashes": {"quickXorHash": "h"}}}"""
    const val ELSEWHERE = "where the file goes"

    /** How large a piece is, in bytes. */
    const val PIECE = 32 * 327_680L
  }
}
