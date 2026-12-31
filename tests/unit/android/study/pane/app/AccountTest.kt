package study.pane.app

import android.net.Uri
import android.security.keystore.Keys
import java.security.UnrecoverableKeyException
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource
import study.pane.app.Answers.Companion.pass
import study.pane.app.Answers.Companion.say

/** Signing in: only what was asked for counts, and what's kept is locked. */
internal class AccountTest : Answered() {
  @AfterEach
  fun end() {
    Keys.isBroken = false
    Keys.isUnreadable = false
    Keys.refusal = null
  }

  private fun finish(vararg says: Pair<String, String>): String {
    val back = its.back(*says)
    return wrong { Account.finish(its.context, back) }
  }

  @Test
  fun `signed in, it has a pass, and what's kept can't be read`() {
    assertEquals("Sign in first.", wrong { Account.pass(its.context, refused = null) })
    its.signIn()
    assertTrue(Account.signedIn(its.context))
    assertEquals("a", Account.pass(its.context, refused = null))
    assertEquals("a", Account.now())
    assertFalse("r" == its.saved.getString(TOKEN, null))
    its.next(say(200, pass()))
    assertEquals("a", Account.pass(its.context, refused = "a"))
    assertEquals(listOf("POST /token"), its.asked.toList())
    Account.signOut(its.context)
    assertNull(Account.now())
    assertFalse(Account.signedIn(its.context))
  }

  @Test
  fun `a sign-in for less than the app asks for now isn't one`() {
    its.signIn()
    its.saved.edit().putString("gave", "Files.Read").commit()
    assertFalse(Account.signedIn(its.context))
  }

  @Test
  fun `an answer that nobody asked for is ignored`() {
    val own = Uri.parse("${Answers.BACK}?state=x&code=c")
    assertFalse(Account.answers(its.context, own))
    val real = its.back("code" to "c")
    assertTrue(Account.answers(its.context, real))
    for (other in
      listOf(null, own, Uri.parse("mailto:x"), Uri.parse("https://x.example/?state=x"))) {
      assertFalse(Account.answers(its.context, other), other?.toString())
    }
    Account.finish(its.context, own)
    assertFalse(Account.signedIn(its.context))
    assertEquals(emptyList<String>(), its.asked.toList())
  }

  @Test
  fun `when you don't let it in, it says so`() {
    assertTrue("didn't let the app in" in finish(ERROR to "access_denied"))
    val words = arrayOf(ERROR to "x", "error_description" to "It broke. Trace ID: 1")
    assertEquals("Microsoft didn't sign you in: It broke.", finish(*words))
    assertEquals("Microsoft didn't sign you in: x", finish(ERROR to "x"))
  }

  @ParameterizedTest
  @CsvSource(
    delimiter = '|',
    value =
      [
        "429 | {} | Microsoft's sign-in is busy. Try again in a few minutes.",
        "500 | {} | Microsoft's sign-in is busy. Try again in a few minutes.",
        """400 | {"error": "x"} | Microsoft didn't sign you in: x""",
        """400 | {"error": "invalid_grant"} | Microsoft needs you to sign in again: invalid_grant""",
        "200 | {} | Microsoft's answer had no sign-in in it.",
        """200 | {"access_token": "a"} | Microsoft's answer had no sign-in in it.""",
      ],
  )
  fun `each thing Microsoft can say no with`(status: Int, body: String, said: String) {
    its.next(say(status, body))
    assertEquals(said, finish("code" to "c"))
    assertFalse(Account.signedIn(its.context))
  }

  @Test
  fun `one that's over is forgotten`() {
    its.signIn(seconds = 0)
    assertNull(Account.now(), "it was good for less than it takes to ask")
    its.next(say(400, """{"error": "interaction_required", "error_description": "It is over."}"""))
    val said = wrong { Account.pass(its.context, refused = null) }
    assertEquals("Microsoft needs you to sign in again: It is over.", said)
    assertFalse(Account.signedIn(its.context))
  }

  @ParameterizedTest
  @CsvSource("AAAA AAAA", "AAAAAAAAAAAAAAAA AAAA", "! !")
  fun `what can't be unlocked anymore is forgotten`(locked: String) {
    its.signIn(seconds = 0)
    its.saved.edit().putString(TOKEN, locked).commit()
    val said = wrong { Account.pass(its.context, refused = null) }
    assertTrue("can't be read anymore" in said, said)
    assertFalse(Account.signedIn(its.context))
  }

  @Test
  fun `it signs out also when the key can't be thrown away`() {
    its.signIn()
    Keys.isBroken = true
    Account.signOut(its.context)
    assertFalse(Account.signedIn(its.context))
  }

  @Test
  fun `it signs out also when the key storage can't be opened`() {
    its.signIn()
    Keys.isUnreadable = true
    Account.signOut(its.context)
    assertFalse(Account.signedIn(its.context))
    assertNull(Account.now())
  }

  @Test
  fun `when the sign-in can't be kept safe, it says so and keeps nothing`() {
    Keys.refusal = UnrecoverableKeyException("no key")
    its.next(say(200, pass()))
    val said = finish("code" to "c")
    assertEquals(
      "This device couldn't keep the sign-in safe, so it wasn't kept (no key).",
      said,
    )
    assertFalse(Account.signedIn(its.context))
    assertNull(its.saved.getString(TOKEN, null))
  }

  @Test
  fun `a key storage that isn't ready counts as a sign-in that can't be read`() {
    its.signIn(seconds = 0)
    Keys.refusal = IllegalStateException("not ready")
    val said = wrong { Account.pass(its.context, refused = null) }
    assertTrue("can't be read anymore" in said, said)
    assertFalse(Account.signedIn(its.context))
  }

  private companion object {
    const val ERROR = "error"
    const val TOKEN = "token"
  }
}
