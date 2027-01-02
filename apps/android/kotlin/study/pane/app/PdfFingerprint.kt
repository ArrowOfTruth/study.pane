package study.pane.app

import androidx.annotation.WorkerThread
import java.io.File
import java.security.MessageDigest

/** Gives the SHA-256 of this, in hex. */
internal fun digest(bytes: ByteArray): String =
  MessageDigest.getInstance("SHA-256").digest(bytes).toHexString()

/**
 * Which file a PDF is: its size, when it was changed, and its SHA-256.
 *
 * Only the size and the SHA-256 tell two apart. Syncing can give the same file another time.
 */
internal data class PdfFingerprint(val size: Long, val time: Long, val sha256: String) {
  companion object {
    private const val BLOCK = 1 shl 16

    /** Reads the whole file, and gives its fingerprint. Never on the main thread. */
    @WorkerThread
    fun of(file: File): PdfFingerprint {
      val digest = MessageDigest.getInstance("SHA-256")
      val time = file.lastModified()
      var size = 0L
      file.forEachBlock(BLOCK) { part, count ->
        digest.update(part, 0, count)
        size += count
      }
      return PdfFingerprint(size = size, time = time, sha256 = digest.digest().toHexString())
    }
  }
}

/** Says whether both are of the same content. */
internal fun PdfFingerprint.isSame(other: PdfFingerprint?): Boolean =
  size == other?.size && sha256 == other.sha256
