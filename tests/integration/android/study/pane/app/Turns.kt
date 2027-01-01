package study.pane.app

import java.io.File
import java.util.concurrent.CompletableFuture

/** Several threads ask the computer for something at once: each gets it before it goes on. */
internal class Turns(private val on: Inside) {
  /** Does all of it. */
  fun run() {
    val files = List(MANY) { File(on.targetContext.filesDir, "turn.$it") }
    files.forEach(File::delete)
    val all = files.map { file ->
      CompletableFuture.supplyAsync {
        on.asks("shell touch $file")
        file.exists()
      }
    }
    val got = all.map { it.get() }
    files.forEach(File::delete)
    check(got.all { it }) { "not all had what they asked for: $got" }
  }

  private companion object {
    const val MANY = 4
  }
}
