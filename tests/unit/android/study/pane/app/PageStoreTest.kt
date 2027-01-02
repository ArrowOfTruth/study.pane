package study.pane.app

import androidx.pdf.PdfDocument
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import java.lang.reflect.Proxy
import kotlin.coroutines.Continuation
import kotlin.coroutines.intrinsics.COROUTINE_SUSPENDED
import kotlin.coroutines.resume
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** A page is as it was read last, and not as the read that took longest found it. */
internal class PageStoreTest {
  /** The reads that wait for their answer, in order. */
  private val asked = ArrayDeque<Continuation<List<KeyedPdfAnnotation>>>()

  /** A PDF whose pages are read only when the test says so. */
  private val document =
    Proxy.newProxyInstance(javaClass.classLoader, arrayOf(PdfDocument::class.java)) { _, method, its
      ->
      if (method.name.startsWith("isFeatureSupported")) {
        true
      } else {
        check(method.name == "getAnnotationsForPage") { "nobody asks for ${method.name}" }
        @Suppress("UNCHECKED_CAST") // as the library declares it
        asked += its.last() as Continuation<List<KeyedPdfAnnotation>>
        COROUTINE_SUSPENDED
      }
    } as PdfDocument

  private var late = 0
  private val store = PageStore(document, late = { late++ })
  private val before = listOf(mark("a"))
  private val after = listOf(mark("a"), mark("b"))

  private fun mark(key: String) =
    KeyedPdfAnnotation(key, stroke(box(left = 1f, top = 1f, right = 2f, bottom = 2f)))

  @Test
  fun `a page is read once until it's to be read again`() = runBlocking {
    val first = async(start = CoroutineStart.UNDISPATCHED) { store.getAnnotationsForPage(0) }
    asked.removeFirst().resume(before)
    assertEquals(before, first.await())
    assertEquals(before, store.getAnnotationsForPage(0))
    assertEquals(before.single(), store.getAnnotation(0, "a"))
    store.clear()
    val next = async(start = CoroutineStart.UNDISPATCHED) { store.getAnnotationsForPage(0) }
    asked.removeFirst().resume(after)
    assertEquals(after, next.await())
    assertEquals(0, late)
  }

  @Test
  fun `a read that ends after the page was to be read again doesn't take its place`() =
    runBlocking {
      val held = async(start = CoroutineStart.UNDISPATCHED) { store.getAnnotationsForPage(0) }
      store.clear()
      val next = async(start = CoroutineStart.UNDISPATCHED) { store.getAnnotationsForPage(0) }
      val slow = asked.removeFirst()
      asked.removeFirst().resume(after)
      assertEquals(after, next.await())
      assertEquals(0, late)
      slow.resume(before)
      assertEquals(after, held.await())
      assertEquals(1, late)
      assertEquals(after, store.getAnnotationsForPage(0))
      assertEquals(emptyList<Any>(), asked.toList())
    }
}
