package study.pane.sync

private val STROKE = Regex("""/Stamp (\w+)""")

/** Ends the test when something isn't so, and says what's wrong then. */
internal fun expect(isSo: Boolean, wrong: () -> String) {
  if (!isSo) throw AssertionError(wrong())
}

/** Gives every stroke in a file's text. */
internal fun strokes(text: String?): Set<String> =
  STROKE.findAll(text.orEmpty()).map { it.groupValues[1] }.toSortedSet()
