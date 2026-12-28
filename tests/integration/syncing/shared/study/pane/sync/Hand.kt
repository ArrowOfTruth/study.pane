package study.pane.sync

/** What you do on a device with the pen, and what you mark done. */
internal interface Hand {
  /** The wksht that's open. */
  val current: String?

  /** Opens a wksht, or closes the one that's open. */
  fun open(path: String?)

  /**
   * Writes on a wksht, or on a page of notes that may not be there yet.
   *
   * Fails: its first save doesn't work, and the next one does.
   */
  fun write(path: String, more: String, fails: Boolean = false)

  /**
   * Writes on it as [write] does, but its save doesn't get into its place.
   *
   * There's no next one: the app is ended after this.
   */
  fun writeUnsaved(path: String, more: String)

  /** Has the pen at work, without a stroke yet, or puts it down for a while. */
  fun busy(on: Boolean)

  /** Does something with no sync putting a file in its place meanwhile. */
  fun undisturbed(does: () -> Unit)

  /** Marks something done. */
  fun progress(course: String, text: String)
}
