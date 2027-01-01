package android.system

import java.io.File
import java.io.FileDescriptor
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Android's own calls to the system, for what the disk is waited for: a file, or a folder's names.
 */
@Suppress("UnusedParameter") // asked as Android's is
object Os {
  /** The folders whose names were waited for, in order. */
  val waited: MutableList<File> = CopyOnWriteArrayList()

  /** What was in each file as the disk was waited for. */
  val settled: MutableList<String> = CopyOnWriteArrayList()

  /** A folder that the disk doesn't take the names of. */
  var broken: File? = null

  private val open = ConcurrentHashMap<FileDescriptor, File>()

  /** Opens a file or a folder, which has to be there. */
  @JvmStatic
  fun open(path: String, flags: Int, mode: Int): FileDescriptor {
    val its = File(path)
    if (!its.exists()) throw ErrnoException("open")
    return FileDescriptor().also { open[it] = its }
  }

  /** Waits until the disk has all of it. */
  @JvmStatic
  fun fsync(at: FileDescriptor) {
    val its = open.getValue(at)
    if (its == broken) throw ErrnoException("fsync")
    if (its.isDirectory) waited += its else settled += its.readText(Charsets.ISO_8859_1)
  }

  /** Says in words what a number means. */
  @JvmStatic fun strerror(errno: Int): String = "error $errno"

  /** Lets go of it. */
  @JvmStatic
  fun close(at: FileDescriptor) {
    checkNotNull(open.remove(at))
  }
}
