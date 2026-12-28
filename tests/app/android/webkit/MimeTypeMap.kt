package android.webkit

/** What kind of file goes by which name: here there's only one it knows. */
class MimeTypeMap private constructor() {
  /** Gives the kind, or nothing. */
  fun getMimeTypeFromExtension(end: String): String? = if (end == "png") "image/png" else null

  /** The only one there is. */
  companion object {
    private val its = MimeTypeMap()

    /** Gives the one there is. */
    @JvmStatic fun getSingleton(): MimeTypeMap = its
  }
}
