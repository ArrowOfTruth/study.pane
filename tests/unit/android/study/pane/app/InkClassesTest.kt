package study.pane.app

import androidx.ink.geometry.Vec
import java.io.DataInputStream
import java.io.File
import java.net.URLClassLoader
import java.util.zip.ZipFile
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** The ink library's classes that two threads can't load at once, in whatever version it is. */
internal class InkClassesTest {
  /** What a class needs while it's loaded: the one above it, and what its static part uses. */
  private data class Needs(val above: String?, val used: Set<String>)

  /** The libraries that the app is built with are all in one folder. */
  private val jars: File
    get() {
      val domain = checkNotNull(Vec::class.java.protectionDomain) { "it's from nowhere" }
      val from = checkNotNull(domain.codeSource) { "it's from nowhere" }
      return File(checkNotNull(from.location).toURI()).resolveSibling(".")
    }

  private val all: Map<String, Needs> =
    jars.walk().filter { it.extension == "jar" }.flatMap(::classes).toMap()

  private fun classes(jar: File): List<Pair<String, Needs>> =
    ZipFile(jar).use { zip ->
      zip
        .stream()
        .filter { it.name.startsWith("androidx/ink/") && it.name.endsWith(".class") }
        .toList()
        .map { DataInputStream(zip.getInputStream(it).buffered()).use(::read) }
    }

  /** Reads only what's needed of a class file, as Java's documentation lays it out. */
  private fun read(from: DataInputStream): Pair<String, Needs> {
    from.skipNBytes(8)
    val pool = Pool(from)
    from.skipNBytes(2)
    val name = checkNotNull(pool.name(from.readUnsignedShort()))
    val above = pool.name(from.readUnsignedShort())
    repeat(from.readUnsignedShort()) { from.skipNBytes(2) }
    var code = ByteArray(0)
    repeat(2) { // its fields, and then its methods
      repeat(from.readUnsignedShort()) {
        from.skipNBytes(2)
        val isFirst = pool.text(from.readUnsignedShort()) == "<clinit>"
        from.skipNBytes(2)
        repeat(from.readUnsignedShort()) {
          val isCode = pool.text(from.readUnsignedShort()) == "Code"
          val bytes = ByteArray(from.readInt())
          from.readFully(bytes)
          if (isFirst && isCode) code = bytes
        }
      }
    }
    return name to Needs(above, pool.used(code))
  }

  /** The names in a class file, by their number. */
  private class Pool(from: DataInputStream) {
    private val texts = mutableMapOf<Int, String>()
    private val to = mutableMapOf<Int, Int>()

    init {
      val count = from.readUnsignedShort()
      val ends = generateSequence(1) { at -> at + read(from, at) }.first { it >= count }
      check(ends == count) { "its names end at $ends, and not at $count" }
    }

    /** Reads the one of this number, and gives how many it counts as. */
    private fun read(from: DataInputStream, at: Int): Int {
      val kind = from.readUnsignedByte()
      when (kind) {
        1 -> texts[at] = from.readUTF()
        7 -> to[at] = from.readUnsignedShort()
        9,
        10,
        11 -> {
          to[at] = -from.readUnsignedShort() // by way of its class
          from.skipNBytes(2)
        }
        8,
        16,
        19,
        20 -> from.skipNBytes(2)
        15 -> from.skipNBytes(3)
        5,
        6 -> from.skipNBytes(8)
        else -> from.skipNBytes(4)
      }
      return if (kind == 5 || kind == 6) 2 else 1
    }

    fun text(at: Int) = texts[at]

    fun name(at: Int): String? = to[at]?.let { texts[if (it < 0) to.getValue(-it) else it] }

    /** Gives each class that's made there, or of which something static is used. */
    fun used(code: ByteArray): Set<String> =
      (0 until code.size - 2)
        .filter { code[it].toInt() and 0xff in listOf(0xbb, 0xb8, 0xb2) }
        .mapNotNull {
          name((code[it + 1].toUByte().toInt() shl 8) + code[it + 2].toUByte().toInt())
        }
        .toSet()
  }

  private fun above(name: String) = generateSequence(all[name]?.above) { all[it]?.above }

  private fun needs(name: String): Set<String> {
    val found = mutableSetOf<String>()
    val left = ArrayDeque(listOf(name))
    while (left.isNotEmpty()) {
      val its = all[left.removeFirst()] ?: continue
      left += (its.used + setOfNotNull(its.above)).filter(found::add)
    }
    return found
  }

  @Test
  fun `each that needs one below it is loaded before anyone writes`() {
    assertTrue(all.size > 100) { "only ${all.size} of its classes are found" }
    val found = all.keys.filter { name -> needs(name).any { it != name && name in above(it) } }
    assertEquals(
      InkClasses.together,
      found.map { it.replace(oldChar = '/', newChar = '.') }.sorted(),
    )
  }

  /**
   * A start of the app, in which nothing is loaded yet. Two threads can load in it at once.
   *
   * The first begins with one of them. As it comes to the one below, the second begins with that
   * one, and the first goes on once the second has it. So they always meet, not only now and then.
   */
  private class Start(name: String, private val below: String) :
    URLClassLoader(
      (InkClassesTest::class.java.classLoader as URLClassLoader).urLs,
      getSystemClassLoader().parent,
    ) {
    private val second = Thread { Class.forName(below, true, this) }
    private val first = Thread {
      Class.forName(name, true, this)
      if (second.state == Thread.State.NEW) second.start()
    }

    /** Does what the app does before anyone can write. */
    fun ahead() {
      val its = loadClass(InkClasses::class.java.name)
      its.getMethod("load").invoke(its.getField("INSTANCE").get(null))
    }

    /** Says whether both are done. If not, they wait for each other for good. */
    fun ends(): Boolean {
      for (one in listOf(first, second)) one.isDaemon = true
      first.start()
      first.join(LONG)
      if (!first.isAlive) second.join(LONG)
      return !first.isAlive && !second.isAlive
    }

    override fun loadClass(name: String, resolve: Boolean): Class<*> {
      if (name == below && Thread.currentThread() == first && isLoading()) {
        second.start()
        while (findLoadedClass(below) == null) Thread.onSpinWait()
        Thread.sleep(SHORT) // it goes on to the one above it, which the first has
      }
      return super.loadClass(name, resolve)
    }

    private fun isLoading() =
      second.state == Thread.State.NEW && first.stackTrace.any { it.methodName == "<clinit>" }

    private companion object {
      const val LONG = 3000L
      const val SHORT = 100L

      init {
        registerAsParallelCapable()
      }
    }
  }

  @Test
  fun `two threads that begin with them at once both go on`() {
    val stood = mutableListOf<String>()
    for (above in InkClasses.together) {
      val name = above.replace(oldChar = '.', newChar = '/')
      for (below in needs(name).filter { name in above(it) }) {
        val later = below.replace(oldChar = '/', newChar = '.')
        Start(name = above, below = later).use { start ->
          start.ahead()
          if (!start.ends()) stood += below
        }
      }
    }
    assertEquals(emptyList<String>(), stood)
  }
}
