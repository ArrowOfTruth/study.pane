package study.pane.sync

import java.io.File

/** The app's rules by themselves. */
internal interface Judge {
  /** Decides what to do with a file: the name of it. */
  fun decide(here: String?, base: String?, there: String?, yours: Boolean, own: Boolean): String

  /** Says what kind of file it is: "up" for what you write, "never" for what never comes. */
  fun kind(path: String): String

  /** Gives the pages for a class's notes. */
  fun blank(head: String): ByteArray

  /** Says whether nothing is written on them. */
  fun empty(file: File): Boolean

  /** Gives a file's check value. */
  fun hash(file: File): String
}
