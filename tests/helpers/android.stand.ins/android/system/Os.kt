package android.system

import java.io.File
import java.io.FileDescriptor
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList

/** Android's own calls to the system, for a folder whose names the disk is waited for. */
@Suppress("UnusedParameter") // asked as Android's is
object Os {
  /** The folders whose names were waited for, in order. */
  val waited: MutableList<File> = CopyOnWriteArrayList()

  private val open = ConcurrentHashMap<FileDescriptor, File>()

  /** Opens a folder, which has to be there. */
  @JvmStatic
  fun open(path: String, flags: Int, mode: Int): FileDescriptor {
    val folder = File(path)
    if (!folder.isDirectory) throw ErrnoException("open")
    return FileDescriptor().also { open[it] = folder }
  }

  /** Waits until the disk has all of it. */
  @JvmStatic
  fun fsync(at: FileDescriptor) {
    waited += open.getValue(at)
  }

  /** Lets go of it. */
  @JvmStatic
  fun close(at: FileDescriptor) {
    checkNotNull(open.remove(at))
  }
}
