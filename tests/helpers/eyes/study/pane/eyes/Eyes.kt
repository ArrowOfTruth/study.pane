package study.pane.eyes

import android.app.UiAutomation
import android.graphics.Point
import android.graphics.Rect
import android.os.Build
import android.view.Display
import android.view.accessibility.AccessibilityNodeInfo
import java.io.File
import java.lang.reflect.Method
import java.util.concurrent.TimeoutException
import kotlin.system.exitProcess

/**
 * What's on the virtual tablet's screen, as a screen reader would read it.
 *
 * One program reads it over and over (tablet.py). Android's own "uiautomator dump" says the same,
 * but starts anew and waits a full second each time: that was most of what the tests waited for. It
 * uses the same parts of Android, which aren't for apps, so it finds them by name.
 */
internal class Eyes {
  private val shell: Class<*> = Class.forName("$CORE.UiAutomationShellWrapper")
  private val dumps: Method =
    Class.forName("$CORE.AccessibilityNodeInfoDumper")
      .getMethod(
        "dumpWindowToFile",
        AccessibilityNodeInfo::class.java,
        File::class.java,
        Int::class.java,
        Int::class.java,
        Int::class.java,
      )
  private val screens: Any =
    checkNotNull(
      Class.forName("android.hardware.display.DisplayManagerGlobal")
        .getMethod("getInstance")
        .invoke(null),
    )
  private val file = File("/data/local/tmp/eyes.xml")
  private val reads = connected()

  private fun connected(): UiAutomation {
    val on = shell.getConstructor().newInstance()
    shell.getMethod("connect").invoke(on)
    shell.getMethod("setCompressedLayoutHierarchy", Boolean::class.java).invoke(on, false)
    return checkNotNull(shell.getMethod("getUiAutomation").invoke(on) as? UiAutomation)
  }

  /** Gives the screen as it is now, or nothing when there's none. */
  fun look(): ByteArray {
    // Or it repeats what it saw before
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) reads.clearCache()
    try {
      reads.waitForIdle(STILL, LONGEST)
    } catch (e: TimeoutException) {
      System.err.println("Something on it keeps changing, so it's as it is now: $e")
    }
    val top = reads.rootInActiveWindow ?: return ByteArray(0)
    val find = screens.javaClass.getMethod("getRealDisplay", Int::class.java)
    val display = checkNotNull(find.invoke(screens, Display.DEFAULT_DISPLAY) as? Display)
    val size = Point()
    @Suppress("DEPRECATION") // what's newer needs a window, and this has none
    display.getRealSize(size)
    file.delete()
    dumps.invoke(null, top, file, display.rotation, size.x, size.y)
    return if (file.exists()) file.readBytes() else ByteArray(0)
  }

  /** Gives everything Android has of the screen, also what look leaves out, and why it does. */
  fun all(): String = buildString { add(reads.rootInActiveWindow, "screen", 0) }

  private fun StringBuilder.add(node: AccessibilityNodeInfo?, before: String, deep: Int) {
    append(" ".repeat(deep)).append(before).append(' ')
    if (node == null) {
      append("can't be had\n")
      return
    }
    val at = Rect()
    node.getBoundsInScreen(at)
    if (!node.isVisibleToUser) append("OUT OF SIGHT ")
    append("""${node.className} ${at.toShortString()} "${node.text ?: node.contentDescription}"""")
    append('\n')
    repeat(node.childCount) { add(node.getChild(it), "$it", deep + 1) }
  }

  private companion object {
    const val CORE = "com.android.uiautomator.core"

    /** How long nothing has to change, and how long to wait for that, in ms. */
    const val STILL = 120L
    const val LONGEST = 2000L
  }
}

/**
 * Gives one answer to each line it's sent, and then a line with "end".
 *
 * The screen, or nothing, and for "all" everything Android has of it.
 */
fun main() {
  val eyes = Eyes()
  while (true) {
    val asks = readlnOrNull() ?: break
    @Suppress("TooGenericExceptionCaught") // whatever went wrong, the next look may go well
    val says =
      try {
        if (asks == "all") eyes.all().toByteArray() else eyes.look()
      } catch (e: Exception) {
        System.err.println(e)
        ByteArray(0)
      }
    System.out.write(says)
    System.out.write("\nend\n".toByteArray())
    System.out.flush()
  }
  exitProcess(0)
}
