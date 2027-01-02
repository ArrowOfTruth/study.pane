package study.pane.sync

import java.net.URL
import java.net.URLClassLoader
import java.util.concurrent.ConcurrentHashMap
import org.jetbrains.org.objectweb.asm.ClassReader
import org.jetbrains.org.objectweb.asm.ClassVisitor
import org.jetbrains.org.objectweb.asm.ClassWriter
import org.jetbrains.org.objectweb.asm.Handle
import org.jetbrains.org.objectweb.asm.MethodVisitor
import org.jetbrains.org.objectweb.asm.Opcodes

/**
 * Loads the app's classes, and puts a call to Step around each call that changes something.
 *
 * That's a file, a setting, or what OneDrive has. So the steps are found in the app's own code, as
 * it is, and one that's added later is found too. What isn't known to only look counts as a step. A
 * class is changed once, and loaded like that for every device.
 */
internal class Stepped(urls: Array<URL>, above: ClassLoader?) : URLClassLoader(urls, above) {
  override fun findClass(name: String): Class<*> {
    if (!name.startsWith(APP) || name.removePrefix(APP).substringBefore('$') == "Drive") {
      return super.findClass(name)
    }
    val its =
      changed.getOrPut(name) {
        val from = findResource("${name.replace(oldChar = '.', newChar = '/')}.class")
        changed(from?.readBytes() ?: throw ClassNotFoundException(name))
      }
    return defineClass(name, its, 0, its.size)
  }

  /** One of the app's methods. */
  private class Method(its: MethodVisitor) : MethodVisitor(Opcodes.ASM9, its) {
    private fun tell(whether: String, call: String) {
      visitLdcInsn(call)
      super.visitMethodInsn(Opcodes.INVOKESTATIC, STEP, whether, "(Ljava/lang/String;)V", false)
    }

    override fun visitMethodInsn(
      opcode: Int,
      owner: String,
      name: String,
      descriptor: String,
      isInterface: Boolean,
    ) {
      val does = { super.visitMethodInsn(opcode, owner, name, descriptor, isInterface) }
      if (owner.endsWith("/Executors") && name == "newFixedThreadPool") {
        // one at a time, so that the steps come in the same order each time
        super.visitInsn(Opcodes.POP)
        super.visitInsn(Opcodes.ICONST_1)
      }
      if (!isStep(owner, name)) {
        does()
        return
      }
      val call = said(owner, name)
      tell(whether = "before", call = call)
      does()
      tell(whether = "after", call = call)
    }

    /** One that's handed on, like File::delete, is called from elsewhere, and can't be told. */
    override fun visitInvokeDynamicInsn(
      name: String,
      descriptor: String,
      bootstrap: Handle,
      vararg arguments: Any?,
    ) {
      val handed =
        arguments.filterIsInstance<Handle>().find { isStep(owner = it.owner, name = it.name) }
      check(handed == null) { "a step that's handed on isn't found: ${handed?.name.orEmpty()}" }
      super.visitInvokeDynamicInsn(name, descriptor, bootstrap, *arguments)
    }
  }

  companion object {
    private const val APP = "study.pane.app."
    private const val STEP = "study/pane/sync/Step"
    private const val DRIVE = "study/pane/app/Drive"

    /** Where what changes a file or a setting is. */
    private val OWNERS =
      listOf("java/io/", "java/nio/", "kotlin/io/", "android/system/Os", "$DRIVE.")

    /** What makes one of these changes nothing yet: it's a name, or holds what's read. */
    private val NAMES =
      setOf(
        *arrayOf("java/io/File", "java/io/StringWriter", "java/io/PrintWriter"),
        *arrayOf("java/io/ByteArrayInputStream", "java/io/ByteArrayOutputStream"),
        *arrayOf("java/io/FileInputStream", "java/io/BufferedInputStream"),
      )

    /** What only looks, waits for the disk, or lets go. */
    private val LOOKS =
      ("canonicalFile canonicalPath exists isDirectory isFile lastModified length list listFiles " +
          "name parent parentFile path absoluteFile absolutePath freeSpace totalSpace usableSpace " +
          "toPath toURI read readAllBytes readBytes readLines readText readLine reader " +
          "bufferedReader inputStream relativeTo relativeToOrNull invariantSeparatorsPath " +
          "extension nameWithoutExtension resolve walk walkTopDown filter closeFinally close " +
          "fsync strerror isRegularFile size getLastModifiedTime equals hashCode toString " +
          "compareTo available skip forEachBlock signedIn isOut")
        .split(" ")
        .toSet()

    /** What puts something in a file, and can be ended with half of it there. */
    private val WRITES =
      setOf("writeText", "writeBytes", "appendText", "appendBytes", "copyTo", "copy", "download")

    /** The app's classes as they were changed. */
    private val changed = ConcurrentHashMap<String, ByteArray>()

    /** Says whether this one of them writes what's in a file. */
    fun isWrite(call: String): Boolean = call.substringAfterLast('.') in WRITES

    /** Says whether OneDrive is asked. */
    fun isAsked(call: String): Boolean = call.startsWith("Drive.")

    private fun plain(name: String): String {
      val its = name.substringBefore('$').substringBefore('-')
      val isGetter = its.startsWith("get") && its.length > 3 && its[3].isUpperCase()
      return if (isGetter) its.drop(3).replaceFirstChar(Char::lowercase) else its
    }

    private fun isStep(owner: String, name: String): Boolean =
      when {
        owner == "android/content/SharedPreferences\$Editor" -> name == "commit" || name == "apply"
        owner.endsWith("Exception") || OWNERS.none { "$owner.".startsWith(it) } -> false
        name == "<init>" -> owner !in NAMES && "Reader" !in owner
        else -> plain(name) !in LOOKS && name !in LOOKS
      }

    private fun said(owner: String, name: String): String {
      val its = owner.substringAfterLast('/').substringAfterLast('$').substringBefore("Kt__")
      return "$its.${if (name == "<init>") "new" else plain(name)}"
    }

    private fun changed(its: ByteArray): ByteArray {
      val from = ClassReader(its)
      val to = ClassWriter(from, ClassWriter.COMPUTE_MAXS)
      val through =
        object : ClassVisitor(Opcodes.ASM9, to) {
          override fun visitMethod(
            access: Int,
            name: String,
            descriptor: String,
            signature: String?,
            exceptions: Array<out String>?,
          ): MethodVisitor =
            Method(super.visitMethod(access, name, descriptor, signature, exceptions))
        }
      from.accept(through, 0)
      return to.toByteArray()
    }
  }
}
