package study.pane.app

import java.io.File
import java.io.RandomAccessFile

/** Does something while a file that's there can't be read. */
internal fun <T> unreadable(file: File, then: () -> T): T =
  RandomAccessFile(file, "rw").use { its ->
    its.channel.lock() // Windows refuses it then, and Linux without the right to read it
    file.setReadable(false)
    try {
      then()
    } finally {
      file.setReadable(true)
    }
  }
