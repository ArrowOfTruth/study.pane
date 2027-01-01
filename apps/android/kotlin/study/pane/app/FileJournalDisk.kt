package study.pane.app

import androidx.annotation.WorkerThread
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.nio.file.Files
import java.nio.file.NoSuchFileException
import java.nio.file.StandardCopyOption
import java.nio.file.StandardOpenOption

/**
 * The real disk.
 *
 * settleNames waits until the disk has the names of a folder's files too. Without that, one that
 * was just moved there can be gone after a crash, though what's in it was confirmed. Android has
 * its own way to do it (Store.settleNames).
 */
@WorkerThread
internal open class FileJournalDisk(private val settleNames: (File) -> Unit) : JournalDisk {
  override fun read(file: File): ByteArray? =
    try {
      Files.readAllBytes(file.toPath())
    } catch (_: NoSuchFileException) {
      null
    }

  override fun append(file: File, at: Long, bytes: ByteArray): Boolean {
    try {
      FileChannel.open(file.toPath(), StandardOpenOption.WRITE).use { out ->
        if (out.size() < at) return false
        // What's there beyond it is the rest of one that failed: what comes after that isn't read
        out.truncate(at)
        out.position(at)
        fill(out, bytes)
        out.force(false)
      }
    } catch (_: NoSuchFileException) {
      return false
    }
    return true
  }

  override fun replace(file: File, bytes: ByteArray) {
    val folder = checkNotNull(file.absoluteFile.parentFile)
    Files.createDirectories(folder.toPath())
    val part = File(file.path + PART)
    FileChannel.open(
        part.toPath(),
        StandardOpenOption.WRITE,
        StandardOpenOption.CREATE,
        StandardOpenOption.TRUNCATE_EXISTING,
      )
      .use { out ->
        fill(out, bytes)
        out.force(true)
      }
    move(from = part, to = file)
  }

  override fun delete(file: File) {
    Files.deleteIfExists(file.toPath())
  }

  override fun move(from: File, to: File) {
    Files.move(
      from.toPath(),
      to.toPath(),
      StandardCopyOption.REPLACE_EXISTING,
      StandardCopyOption.ATOMIC_MOVE,
    )
    to.absoluteFile.parentFile?.let(settleNames)
  }

  /** Writes all of it. A disk that's full can take only a part, and then it fails. */
  @Throws(IOException::class)
  protected open fun fill(out: FileChannel, bytes: ByteArray) {
    val left = ByteBuffer.wrap(bytes)
    while (left.hasRemaining()) out.write(left)
  }

  companion object {
    /** What the name ends in of a file that isn't whole yet. */
    const val PART: String = ".tmp"
  }
}
