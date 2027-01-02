package study.pane.app

/** One time that the app ended: when, why in Android's own words, and if it was in front then. */
internal data class Exit(
  val at: Long,
  val reason: String,
  val isFront: Boolean,
  val words: String = "",
)
