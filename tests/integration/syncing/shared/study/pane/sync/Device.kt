package study.pane.sync

import java.io.File

/**
 * One device with the app on it.
 *
 * Each has its own copy of the app's classes, so what one keeps in memory is its own.
 */
internal interface Device : Hand, Judge {
  /** Syncs once, and gives what it said went wrong. */
  fun sync(): String

  /** Gives what you have to choose about. */
  fun asks(): Map<String, Question>

  /** Chooses, and says whether it counts. */
  fun answer(path: String, pick: String, question: Question): Boolean

  /** Gives how many files wait to go to OneDrive. */
  fun waiting(): Int

  /** Gives every file here, and what's in it. */
  fun files(): Map<String, String>

  /** Gives the replaced ones that are kept. */
  fun kept(): Map<String, String>

  /** Gives those that couldn't get into their place yet. */
  fun unsaved(): Map<String, String>

  /** Calls what the finder of steps is tried on (Stepped). */
  fun sample(file: File)

  /** The two versions you're asked about, by their check values. */
  data class Question(val here: String, val there: String)
}
