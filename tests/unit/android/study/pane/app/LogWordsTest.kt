package study.pane.app

import java.io.IOException
import java.time.ZoneOffset
import java.time.ZonedDateTime
import org.json.JSONException
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource

/** What's in a line of the log, and what never is. */
internal class LogWordsTest {
  private val at = ZonedDateTime.of(2027, 3, 9, 9, 13, 5, 0, ZoneOffset.ofHours(-5))

  private fun line(kind: String, words: String) =
    LogWords.line(at = at, version = "2027.03.05", kind = kind, words = words)

  @Test
  fun `a line has when, the version, what kind it is, and its words`() {
    assertEquals(
      "2027.03.09 09:13:05 -0500 | 2027.03.05 | save failed | kite.101/a.wksht.pdf: no room",
      line(kind = "save failed", words = "kite.101/a.wksht.pdf: no room"),
    )
  }

  @Test
  fun `it's one line, and no longer than a line may be`() {
    val words = listOf("one", "\ttwo", "three ").joinToString("\r\n") + "a word ".repeat(1000)
    val its = line(kind = "crash", words = words)
    assertTrue("| one two three a word" in its, its)
    assertEquals(1, its.lines().size)
    assertEquals(2000, its.length)
  }

  /** What's made up here has the form of each of the app's own secrets. */
  @ParameterizedTest
  @ValueSource(
    strings =
      [
        "PUT https://up.example.com/rup/SECRET1x?tempauth=SECRET2 failed",
        "https://SECRET1x:SECRET2@example.test/drive",
        "the answer was refresh_token=SECRET1x&scope=all",
        """{"access_token":"SECRET1x"}""",
        "Authorization: Bearer SECRET1x",
        "the password: SECRET1x",
        "M.C5SECRET_BAY.0.U.-CabcdEFGH1234abcdEFGH1234",
        "eyJ0eXAiOiJKV1QiLCJhSECRET1.eyJhdWQiOiIwMDAwMDAw",
        "signed in as SECRET1x@example.test",
      ],
  )
  fun `a key, a sign-in, and an account's name are left out`(words: String) {
    val its = LogWords.clean(words)
    assertFalse("SECRET" in its, its)
  }

  @Test
  fun `so is a key that's only digits and letters up to f`() {
    val key = "0123456789abcdef".repeat(4)
    assertEquals("the link's (left out) is old", LogWords.clean("the link's $key is old"))
  }

  @Test
  fun `a wksht's place and the system's own words stay`() {
    val words = "kite.101/product/wkshts/lec/ch.18/kite.101.ch.18.lark.wksht.pdf: ENOSPC (No space)"
    assertEquals(words, LogWords.clean(words))
  }

  @Test
  fun `an error that the app doesn't know is told by its kind and its place, without its words`() {
    val its = LogWords.where(IllegalStateException(TYPED, JSONException(TYPED)))
    assertTrue(its.startsWith("IllegalStateException at study.pane.app.LogWordsTest."), its)
    assertTrue("(LogWordsTest.kt:" in its, its)
    assertTrue("; from JSONException at " in its, its)
    assertFalse(TYPED in its, its)
  }

  @Test
  fun `an error that leads to itself ends too`() {
    val one = IllegalStateException("one")
    one.initCause(IllegalStateException(one))
    assertEquals(4, LogWords.where(one).split("; from ").size)
    assertEquals(LogWords.where(one), LogWords.why(one))
  }

  @Test
  fun `the disk's own error is quoted, and nothing that only came with one`() {
    val full = IOException("write failed: ENOSPC (No space left on device)")
    assertEquals(
      "IOException: write failed: ENOSPC (No space left on device)",
      LogWords.why(full),
    )
    val typed = LogWords.why(IOException(TYPED, JSONException(TYPED)))
    assertFalse(TYPED in typed, typed)
  }

  private companion object {
    const val TYPED = "what I typed"
  }
}
