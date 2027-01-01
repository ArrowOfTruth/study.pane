package study.pane.app

import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.system.Os
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.CountDownLatch
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import study.pane.app.Answers.Companion.say

/** Newer versions of the app: only one that's newer, and exactly what was said, is kept. */
internal class UpdateTest : Answered() {
  @BeforeEach
  fun begin() {
    PackageManager.mine =
      PackageInfo(packageName = its.context.packageName, versionName = "1.0", longVersionCode = 1)
  }

  @AfterEach
  fun end() {
    PackageManager.mine = null
  }

  private fun version(of: Long, app: String, size: Int = app.length): Answer {
    val sum = MessageDigest.getInstance("SHA-256").digest(app.toByteArray()).toHexString()
    return say(200, """{"version": $of, "size": $size, "sha256": "$sum"}""")
  }

  private fun look() = Update.look(its.context)

  @Test
  fun `a newer one is fetched once, and goes when it's installed`() {
    assertNull(Update.newer(its.context))
    val app = NEXT
    its.next(version(2, app), say(200, app))
    look()
    assertEquals(Update.Newer("2.0", 2), Update.newer(its.context))
    its.next(version(2, app))
    look()
    assertEquals(3, its.asked.size)
    PackageManager.mine = PackageInfo(its.context.packageName, null, 2)
    assertNull(Update.newer(its.context))
    assertEquals("?", Update.version(its.context))
    its.next(version(2, app))
    look()
    assertFalse(File(its.context.filesDir, Update.OURS).exists())
  }

  @Test
  fun `it was only looked for once the disk has what came, and its name`() {
    val app = NEXT
    Os.settled.clear()
    Os.broken = File(its.context.filesDir, Update.OURS).parentFile
    its.next(version(2, app), say(200, app))
    try {
      assertEquals("the disk didn't take it", wrong(::look))
    } finally {
      Os.broken = null
    }
    assertEquals(listOf(app), Os.settled.toList())
    assertEquals(0, Update.looked(its.context))
  }

  @Test
  fun `while one is fetched, the screens can ask which one is here`() {
    val app = NEXT
    val asked = CountDownLatch(1)
    val held = CountDownLatch(1)
    val slow: Answer = { line, heads ->
      asked.countDown()
      held.await()
      say(200, app)(line, heads)
    }
    its.next(version(2, app), slow)
    val job = thread { look() }
    asked.await()
    val one = FutureTask { Update.newer(its.context) }
    thread { one.run() }
    try {
      assertNull(one.get(10, TimeUnit.SECONDS))
    } finally {
      held.countDown()
    }
    job.join()
    assertEquals(Update.Newer("2.0", 2), Update.newer(its.context))
  }

  @Test
  fun `one that's damaged isn't kept, nor another app`() {
    val app = NEXT
    its.next(version(2, app), say(200, "cut"))
    assertTrue("came through damaged" in wrong(::look))
    its.next(version(2, app), say(200, app.reversed()))
    assertTrue("came through damaged" in wrong(::look))
    for (other in listOf("other.app 2.0 2", "no app")) {
      its.next(version(2, other), say(200, other))
      look()
      assertNull(Update.newer(its.context))
    }
    PackageManager.mine = null
    assertEquals(0, Update.code(its.context))
    assertEquals("?", Update.version(its.context))
  }

  @Test
  fun `what GitHub can say that's no version`() {
    its.next(say(404))
    assertEquals("GitHub has no newer version to give now (404).", wrong(::look))
    its.next(say(200, "<html>"))
    assertEquals("GitHub's answer couldn't be read.", wrong(::look))
    its.next(say(200, "x".repeat(20_000)))
    assertEquals("GitHub's answer is too big.", wrong(::look))
    val gone: Answer = { line, _ -> line.close() }
    its.next(gone, gone) // Java asks once more by itself
    assertEquals("GitHub can't be reached now. Try again later.", wrong(::look))
    ConnectivityManager.now = null
    assertEquals("This device is offline.", wrong(::look))
  }

  @Test
  fun `a sync looks at most every half hour, and says nothing when that doesn't work`() {
    its.next(say(404))
    Update.quietly(its.context)
    assertEquals(0, Update.looked(its.context))
    its.next(version(1, "x"))
    Update.quietly(its.context)
    assertTrue(Update.looked(its.context) > 0)
    Update.quietly(its.context)
    assertEquals(2, its.asked.size)
  }

  private companion object {
    const val NEXT = "study.pane.app 2.0 2"
  }
}
