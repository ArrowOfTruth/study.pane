package android.os

import java.io.File

/** Stands in for an open file. */
class ParcelFileDescriptor private constructor(internal val file: File) {
  /** How one is opened. */
  companion object {
    /** To read it only. */
    const val MODE_READ_ONLY: Int = 0x10000000

    /** Opens it. */
    @JvmStatic
    @Suppress("UNUSED_PARAMETER") // it's only ever read here
    fun open(file: File, mode: Int): ParcelFileDescriptor = ParcelFileDescriptor(file)
  }
}
