package study.pane.app

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource

/** Which typed text is a color. */
internal class ShadeTest {
  @ParameterizedTest
  @ValueSource(strings = ["#FF3636", "ff3636", "0xFF3636", " #ff3636 "])
  fun `a color's code can be typed in any of these ways`(text: String) {
    assertEquals("#FF3636", Shade.of(text)?.let(Ink::hex))
  }

  @ParameterizedTest
  @ValueSource(strings = ["f33", "#F33"])
  fun `so can its short form`(text: String) {
    assertEquals("#FF3333", Shade.of(text)?.let(Ink::hex))
  }

  @ParameterizedTest
  @ValueSource(strings = ["", "#", "#FF", "#FF36", "#FF363", "#FF36366", "#GG3636"])
  fun `a half-typed one is none yet`(text: String) {
    assertNull(Shade.of(text))
  }
}
