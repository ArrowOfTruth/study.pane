package study.pane.app

import java.io.File

/** As if it were new in the app: some calls that the finder of steps has to tell apart. */
internal object Sample {
  /** One only looks, one writes, and one is of a kind that the app never used. */
  fun does(file: File) {
    if (file.exists()) return
    file.writeText("sample")
    check(file.setReadOnly())
  }
}
