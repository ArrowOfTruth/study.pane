package study.pane.app

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** How the tests inside the app find the function they call by its name (Its.kt). */
internal class ItsTest {
  @Test
  fun `of two with one name, the one with the types of what's given is called`() {
    val its = Its(Two())
    assertEquals("int 2", its.call("put", 2))
    assertEquals("float 2.0", its.call("put", 2f))
    assertEquals("words a", its.call("put", "a"))
    assertEquals("words nothing", its.call("put", null))
  }

  @Test
  fun `a primitive one takes neither null nor a number of another type`() {
    val its = Its(One())
    assertEquals("long 5", its.call("at", 5L))
    says(fails { its.call("at", 5) }, "no at takes (java.lang.Integer)", "at(long)")
    says(fails { its.call("at", null) }, "no at takes (null)", "at(long)")
  }

  @Test
  fun `when none takes what's given, it says which ones there are`() {
    val said = fails { Its(Two()).call("put", true) }
    says(said, "no put takes (java.lang.Boolean)", "put(int)", "put(float)")
    says(said, "put(java.lang.String)")
    says(fails { Its(Two()).call("take", 1) }, "no take takes", "There are: none")
  }

  @Test
  fun `when two take what's given, it fails and names both`() {
    val said = fails { Its(Both()).call("at", "a") }
    says(said, "at(java.lang.CharSequence)", "at(java.lang.Comparable)")
  }

  @Test
  fun `a subclass's own is called, and not the one it overrides`() {
    assertEquals("narrow a", Its(Narrow()).call("take", "a"))
    assertEquals("narrow", Its(Narrow()).call("gives"))
    assertEquals("narrow's own", Its(Narrow()).call("keeps", "own"))
  }

  private fun fails(call: () -> Any?): String =
    runCatching(call).exceptionOrNull()?.message.orEmpty()

  private fun says(said: String, vararg parts: String) {
    for (part in parts) assertTrue(part in said) { "\"$part\" isn't in: $said" }
  }

  private class Two {
    fun put(at: Int) = "int $at"

    fun put(at: Float) = "float $at"

    fun put(at: String?) = "words ${at ?: "nothing"}"
  }

  private class One {
    fun at(time: Long) = "long $time"
  }

  private class Both {
    fun at(words: CharSequence) = "a sequence $words"

    fun at(other: Comparable<*>) = "a comparable $other"
  }

  private open class Wide<T : Any> {
    open fun take(it: T): String = "wide $it"

    open fun gives(): Any = "wide"

    @Suppress("unused") // called by its name
    private fun keeps(what: String) = "wide's $what"
  }

  private class Narrow : Wide<String>() {
    override fun take(it: String) = "narrow $it"

    override fun gives(): String = "narrow"

    @Suppress("unused") // called by its name
    private fun keeps(what: String) = "narrow's $what"
  }
}
