package study.pane.app

import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.system.Os
import java.io.File
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import study.pane.app.Answers.Companion.say

/** What isn't on this device: it's fetched as it's opened, when it comes through whole. */
internal class LentTest : Answered() {
  private val go: Answer
    get() = say(302, "", "Location" to "${its.at}/f")

  @BeforeEach
  fun begin() {
    its.signIn()
    val file = folder.resolve("f").toFile().apply { writeText("text") }
    val item =
      Drive.Item(
        name = "a.pdf",
        id = "i",
        hash = Hash.of(file),
        tag = "t",
        isFolder = false,
        isFile = true,
        size = 4,
        time = 0,
      )
    assertEquals("[]", Lent.far(its.context, on = true))
    assertNull(Lent.seen(its.context, BOOK))
    Lent.tell(its.context, mapOf(BOOK to item, VID to item, WKSHT to item))
  }

  private fun lend(path: String = BOOK) = Lent.lend(its.context, path)

  @Test
  fun `only books and vids are, and the page hears which`() {
    assertEquals("""["$BOOK","$VID"]""", Lent.far(its.context, on = true))
    assertEquals("[]", Lent.far(its.context, on = false))
    assertEquals("That file isn't on this device yet.", wrong { lend(WKSHT) })
    File(its.context.filesDir, "onedrive.far.json").writeText("no JSON")
    assertNull(Lent.seen(its.context, BOOK))
  }

  @Test
  fun `it's fetched once, and never without a sign-in`() {
    its.next(go, say(200, "text"))
    Os.settled.clear()
    assertEquals("text", lend().readText())
    assertTrue("text" in Os.settled) // or an empty one could be there after a crash
    assertEquals("text", lend().readText())
    assertEquals(2, its.asked.size)
    Account.signOut(its.context)
    assertEquals("Sign in to OneDrive first, in Settings.", wrong { lend() })
  }

  @Test
  fun `damaged or changed, it isn't opened`() {
    for (other in listOf("longer text", "tex2")) {
      its.next(go, say(200, other))
      assertTrue("came through damaged" in wrong { lend() })
      its.sync() // after the one that looks again, which would take the next answer
    }
  }

  @Test
  fun `a vid never comes over mobile data`() {
    ConnectivityManager.now =
      Network(NetworkCapabilities(NetworkCapabilities.MOBILE, listOf(NetworkCapabilities.HOME)))
    assertTrue("may charge for data" in wrong { lend(VID) })
    its.next(go, say(200, "text"))
    assertEquals("text", lend(BOOK).readText())
  }

  @Test
  fun `OneDrive's version of a wksht, only the one that's asked about`() {
    val hash = checkNotNull(Lent.seen(its.context, BOOK)).optString("hash")
    val theirs = { Lent.theirs(its.context, WKSHT, hash) }
    val file = """{"hashes": {"quickXorHash": "$hash"}}"""
    its.next(say(200, """{"id": "i", "name": "w.pdf", "size": 4, "file": $file}"""))
    its.next(go, say(200, "text"))
    assertEquals("text", theirs().readText())
    for (answer in listOf(say(404), say(200))) {
      its.next(answer)
      assertTrue("changed in OneDrive again" in wrong(theirs))
      its.sync()
    }
    ConnectivityManager.now = Network(NetworkCapabilities(NetworkCapabilities.MOBILE, emptyList()))
    assertTrue("compare them on Wi-Fi" in wrong(theirs))
  }

  private companion object {
    const val BOOK = "kite.101/source/reading/hale/chapters/ch.03.pdf"
    const val VID = "kite.101/_untracked/source/vids/lec/ch.03/x/v.mkv"
    const val WKSHT = "kite.101/product/wkshts/lec/ch.03/w.wksht.pdf"
  }
}
