package study.pane.app

/**
 * Loads the classes of the ink library that two threads can't load at once.
 *
 * Each needs one below it while it's loaded, and that one needs it. If one thread begins with the
 * first and another with the second, each waits for the other for good, and the app stands still.
 * It can, as the first stroke is told to the journal while the library puts it on its page. So one
 * thread loads them before anyone can write. InkClassesTest finds the ones there are.
 */
internal object InkClasses {
  val together: List<String> =
    listOf(
      "androidx.ink.brush.color.colorspace.Adaptation",
      "androidx.ink.geometry.AffineTransform",
      "androidx.ink.geometry.Vec",
    )

  fun load() {
    for (name in together) Class.forName(name)
  }
}
