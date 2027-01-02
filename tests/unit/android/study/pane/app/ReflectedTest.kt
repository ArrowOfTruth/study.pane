package study.pane.app

import android.util.Log
import java.io.File
import java.lang.reflect.Field
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method
import java.net.URL
import java.net.URLClassLoader
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.io.TempDir

/**
 * What the app reaches by its name in Google's libraries is there, in the version it's built with.
 */
@Suppress("MissingUseCall") // the made-up libraries are closed after each test (ends)
internal class ReflectedTest {
  @TempDir lateinit var folder: File

  private val made = mutableListOf<URLClassLoader>()

  /** The app's own folder (app.py). */
  private val app = File(checkNotNull(System.getProperty("pane.app")))

  /** The library's own, as the app is built with it. */
  private val theirs = checkNotNull(Reflected::class.java.classLoader)

  /** Lets go of the made-up libraries, or Windows can't clear their folder. */
  @AfterEach
  fun ends() {
    made.forEach(URLClassLoader::close)
  }

  @Test
  fun `each name is in the library, with the type the app takes it for`() {
    val wrong = Reflected.entries.mapNotNull { wrong(it, theirs) }
    assertTrue(wrong.isEmpty()) {
      wrong.joinToString(
        prefix = "Google changed what the app reaches by its name (Reflected.kt):\n",
        separator = "\n",
      )
    }
  }

  @Test
  fun `there are never more of them`() {
    val now = Reflected.entries.size
    assertEquals(MOST, now) {
      if (now > MOST) {
        "The list may only get shorter: do it without reflection, or take another one out."
      } else {
        "There are fewer now. Put $now in MOST, so that it stays so."
      }
    }
  }

  @Test
  fun `a library without the field fails, with the class, the field, and the version`() {
    val said = wrong(Reflected.PAGE_LATER, made(OTHER))
    assertEquals("$VIEW.deferredScrollTarget isn't in $LIBRARY", said)
  }

  @Test
  fun `a library without the class fails, and so does one where the type is another`() {
    val without = wrong(Reflected.PAGE_LATER, made("", name = "Other")).orEmpty()
    assertTrue(without.startsWith("$VIEW.deferredScrollTarget isn't in ")) { without }
    val other = wrong(Reflected.PAGE_LATER, made("private int deferredScrollTarget;"))
    val want = "androidx.pdf.view.DeferredScrollTarget"
    assertEquals("$VIEW.deferredScrollTarget is a int and not a $want in $LIBRARY", other)
  }

  @Test
  fun `R8 leaves each of them as it is`() {
    val rules = rules(File(app, "keep.pro").readText())
    assertTrue(rules.size > 10) { "keep.pro couldn't be read: $rules" }
    val left =
      Reflected.entries.filterNot { its ->
        rules.any { it.keeps(its.type, member = its.field ?: its.method) } &&
          (its.takes == null ||
            its.takes == "boolean" ||
            rules.any { it.keeps(its.takes, member = null) })
      }
    assertEquals(emptyList<Reflected>(), left) { "keep.pro needs a -keep for these" }
  }

  @Test
  fun `a rule of keep-pro that keeps only a part, or only what's in a class, isn't enough`() {
    val said =
      listOf(
        "-keep class a.One { b.Two that; }",
        "-keepclassmembers class a.Other { *; }",
        "-keep class a.more.** { *; }",
      )
    val rules = rules(said.joinToString("\n"))
    assertTrue(rules.any { it.keeps("a.One", member = "that") })
    assertFalse(rules.any { it.keeps("a.One", member = "than") })
    assertFalse(rules.any { it.keeps("a.Other", member = "that") })
    assertTrue(rules.any { it.keeps("a.more.of.It\$Its", member = "that") })
  }

  @Test
  fun `nothing else in the app reaches into a library by a name`() {
    val files = File(app, "kotlin").walk().filter { it.extension == "kt" }.toList()
    assertTrue(files.size > 50) { "the app's code isn't in $app" }
    val reaches =
      Regex(
        """\bgetDeclared\w+|\bget(Method|Field|Constructor)s?\(|\bdeclared\w*(Field|Method)s\b""" +
          """|\bdeclared(Member|Function|Constructor)\w*|\bmember(Propertie|Function|Extension)\w*""" +
          """|\b(for|load)(Name|Class)\(|\.(methods|fields|constructors)\b""",
      )
    val found =
      files
        .mapNotNull { file -> file.name.takeIf { reaches.containsMatchIn(file.readText()) } }
        .sorted()
    // The first only loads whole classes, which InkClassesTest finds in the library. The last asks
    // Android itself to end its animations, and goes on without (still)
    assertEquals(listOf("InkClasses.kt", "Reflected.kt", "WkshtActivity.kt"), found)
  }

  @Test
  fun `one that's missing is written down once, by its name, and the app is told`() {
    val its = Its(anew(Reflected.PAGE_LATER, made(OTHER)))
    heard { wrong ->
      assertEquals(false, its.call(THERE))
      assertTrue(wrong() is NoSuchFieldException)
      Log.wrong = null
      assertEquals(false, its.call(THERE))
      val said = assertThrows<InvocationTargetException> { its.call("field") }.cause
      assertEquals("Google's library has no $VIEW.deferredScrollTarget", said?.message)
      assertNull(wrong())
    }
  }

  @Test
  fun `another class in the place of one is written down, and the one itself isn't`() {
    val its = Its(anew(Reflected.PDF_FILE, made("")))
    heard { wrong ->
      assertEquals(true, its.call(THERE))
      assertNull(wrong())
      assertEquals(false, its.call("isTypeOf", "a"))
      assertTrue(wrong() is ClassCastException)
    }
  }

  /** Does this, with what the app calls an error (Log). */
  private fun heard(does: (wrong: () -> Throwable?) -> Unit) {
    val was = Log.wrong
    Log.wrong = null
    try {
      does { Log.wrong }
    } finally {
      Log.wrong = was
    }
  }

  /** Gives the same one as an app has it that has just started, with this library. */
  private fun anew(one: Reflected, library: URLClassLoader): Any {
    val app = checkNotNull(Reflected::class.java.protectionDomain).codeSource.location
    val loader = Newer(arrayOf(app, *library.urLs), theirs).also(made::add)
    val all = loader.loadClass(Reflected::class.java.name).enumConstants.orEmpty()
    return all.first { "$it" == "$one" }
  }

  /** Has its own list of the names, and its own view of the PDF. The rest is as it is. */
  private class Newer(from: Array<URL>, parent: ClassLoader) : URLClassLoader(from, parent) {
    override fun loadClass(name: String, resolve: Boolean): Class<*> =
      if (name == VIEW || name == Reflected::class.java.name) {
        findLoadedClass(name) ?: findClass(name)
      } else {
        super.loadClass(name, resolve)
      }
  }

  /** Makes a library with only this class in it, and gives what reads it. */
  private fun made(inside: String, name: String = "PdfView"): URLClassLoader {
    val code = File(folder, "androidx/pdf/view/$name.java")
    code.parentFile?.mkdirs()
    code.writeText("package androidx.pdf.view; public class $name { $inside }")
    val tool = File(System.getProperty("java.home"), "bin/javac").path
    val run = ProcessBuilder(tool, "-d", folder.path, code.path).redirectErrorStream(true).start()
    val said = run.inputStream.bufferedReader().readText()
    assertEquals(0, run.waitFor()) { said }
    val jar = File(folder, LIBRARY)
    ZipOutputStream(jar.outputStream()).use { zip ->
      zip.putNextEntry(ZipEntry("androidx/pdf/view/$name.class"))
      zip.write(File(code.parentFile, "$name.class").readBytes())
    }
    return URLClassLoader(arrayOf(jar.toURI().toURL()), null).also(made::add)
  }

  /** One rule of keep.pro that keeps a whole class: what it's called, and what in it. */
  private class Rule(name: String, private val inside: String) {
    private val called =
      Regex(
        Regex("""\*\*|\*|[^*]+""").findAll(name).joinToString("") { part ->
          when (part.value) {
            "**" -> ".*"
            "*" -> "[^.]*"
            else -> Regex.escape(part.value)
          }
        },
      )

    fun keeps(type: String, member: String?): Boolean =
      called.matches(type) &&
        (member == null || inside == "*;" || Regex("""\b${Regex.escape(member)};""") in inside)
  }

  /** -keepclassmembers isn't among them: R8 may then still make one class of two. */
  private fun rules(from: String): List<Rule> =
    Regex("""(?m)^\s*-keep (?:class|interface) (\S+)(?: \{ (.*) \})?$""")
      .findAll(from)
      .map { Rule(name = it.groupValues[1], inside = it.groupValues[2]) }
      .toList()

  /** Says what's wrong with it in this library, or nothing. */
  private fun wrong(its: Reflected, loader: ClassLoader): String? {
    val version = version(its, loader)
    val gives =
      try {
        when (val found = its.look(loader)) {
          is Field -> found.type.name
          is Method -> found.returnType.name
          else -> "class"
        }
      } catch (_: ReflectiveOperationException) {
        return "$its isn't in $version"
      }
    val wants = its.gives ?: "class"
    return if (gives == wants) null else "$its is a $gives and not a $wants in $version"
  }

  /** Gives the name and version of the library it's in: of the file with a class it always has. */
  private fun version(its: Reflected, loader: ClassLoader): String {
    val one = if (its.type.startsWith("androidx.ink.")) INK else VIEW
    val from =
      listOf(loader, theirs).firstNotNullOf { at ->
        runCatching { Class.forName(one, false, at) }.getOrNull()
      }
    val file = File(checkNotNull(from.protectionDomain).codeSource.location.toURI()).name
    return file.replace(Regex("""^\d+\.\d+\."""), "") // where it is among all of them (unpack)
  }

  private companion object {
    /** How many there are. It may only get lower. */
    const val MOST = 50
    const val VIEW = "androidx.pdf.view.PdfView"
    const val INK = "androidx.ink.authoring.InProgressStrokesView"
    const val THERE = "isThere"
    const val OTHER = "private int other;"
    const val LIBRARY = "androidx.pdf.pdf-viewer-9.9.9.jar"
  }
}
