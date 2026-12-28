package study.pane.app

import java.io.IOException
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.fail

/** Gives what's said when something doesn't work. */
internal fun wrong(what: () -> Any): String =
  assertThrows(IOException::class.java) { fail<Unit>("it gave ${what()}") }.message.orEmpty()
