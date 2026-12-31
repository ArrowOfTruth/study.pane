package study.pane.app

import android.content.Intent
import android.net.Uri
import android.widget.TextView
import java.io.File

/** Settings: what's asked before anything large, and what each answer does. */
internal class Setting(private val on: Inside) {
  private val context = on.targetContext
  private lateinit var screen: DriveActivity

  /** Does all of it. */
  fun run() {
    Inside.signIn(context)
    screen = on.open(DriveActivity::class)
    over()
    follows()
    keeps()
    finds()
    colorless()
    updates()
    comes()
    out()
    on.close(screen)
    on.main { Its(screen).call("show") } // a sync that's done says so, though it's closed
  }

  private fun says(words: String) {
    on.wait(words) { on.find(screen.window.decorView, words) != null }
  }

  /** Your colors come from the computer's list: one that can't be read gives none. */
  private fun colorless() {
    val list = File(Store.here(context), Store.SNAPSHOT)
    list.parentFile?.mkdirs()
    val had = list.takeIf(File::isFile)?.readBytes()
    list.writeText("{}")
    val page =
      Class.forName("study.pane.app.Colors\$Page")
        .declaredConstructors
        .first()
        .apply { isAccessible = true }
        .newInstance(Its(screen).lazy<Colors>("colors"), screen)
    check(Its(page).ask<String>("snapshot") == "{}")
    check(list.setReadable(false))
    check(Its(page).ask<String>("snapshot") == "")
    check(list.setReadable(true))
    if (had == null) list.delete() else list.writeBytes(had)
  }

  private fun over() {
    on.press("Wi-Fi only")
    says("Nothing goes over mobile data. What you write waits here until there's Wi-Fi.")
    on.press("Mobile + Wi-Fi")
    on.wait("mobile data is used") { Net.mobile(context) }
  }

  private fun follows() {
    val isWanted = Follow.wanted(context)
    repeat(2) {
      on.press("Follow it over Wi-Fi: open its wksht, and turn to its page")
      if (!Follow.wanted(context)) {
        says("Off. While one is open, its wksht has a Follow button.")
      }
    }
    check(Follow.wanted(context) == isWanted)
  }

  /** Has OneDrive have this much of them, and gives what the box says then. */
  private fun books(size: Long, count: Int, have: Long): String {
    Sync.sizes(context = context, kind = Rules.BOOKS, size = size, count = count, have = have)
    return on.main {
      Its(screen).call("show")
      val box by Its(screen).get<Lazy<TextView>>("books\$delegate")
      box.text.toString()
    }
  }

  /** Books and vids: how large they are isn't known, too large, and just right. */
  private fun keeps() {
    val ask = { on.main<Unit> { Its(screen).call("ask", Rules.BOOKS) } }
    check(books(size = -1, count = 0, have = 0) == NAME)
    ask()
    on.press("OK") // not yet
    check("1 file" in books(size = 1L shl 50, count = 1, have = 0))
    ask()
    on.press("OK") // there isn't enough room
    check(!Sync.wants(context, Rules.BOOKS))
    check(books(size = 2_000_000, count = 2, have = 0) == "$NAME: 2.0 MB, 2 files")
    ask()
    on.press("Download")
    on.wait("they're wanted") { Sync.wants(context, Rules.BOOKS) }
    check(books(size = 2_000_000, count = 2, have = 1_000_000).endsWith("1.0 MB here so far"))
    check(books(size = 2_000_000, count = 2, have = 2_000_000).endsWith("all here"))
    ask()
    on.press("Cancel")
    ask()
    on.press("Take them off")
    on.wait("they aren't wanted") { !Sync.wants(context, Rules.BOOKS) }
  }

  /** Where the courses are, typed by hand. */
  private fun finds() {
    val was = Sync.where(context)
    Sync.where(context, "")
    on.main { Its(screen).call("show") }
    says("Your courses' folder isn't known yet.")
    Sync.where(context, "school/courses")
    on.press("Change folder")
    on.press("Save")
    on.wait("the folder is kept") { Sync.where(context) == "school/courses" }
    Sync.where(context, was)
  }

  /** Two presses look once, and it says when that didn't work. */
  private fun updates() {
    on.main { repeat(2) { Its(screen).call("update") } }
    on.wait("it looked") { !Its(screen).get<Boolean>("isLooking") }
    check(Its(screen).get<String>("old").isNotEmpty()) { "nobody answers, and it doesn't say so" }
  }

  /** What the browser comes back with, also when it isn't an answer. */
  private fun comes() {
    for (uri in listOf(null, Uri.parse("https://example.com/"))) {
      on.main { Its(screen).call("onNewIntent", Intent().setData(uri)) }
    }
    check(Its(screen).get<String>("note").isEmpty())
  }

  /** Signing out says how much isn't in OneDrive yet. */
  private fun out() {
    val all = listOf(Inside.WKSHT, Inside.WKSHT.replace(oldValue = "part.01", newValue = "part.02"))
    val had = Asks.waiting(context)
    for (path in had) Asks.waits(context, path, on = false)
    for (path in listOf("") + all) {
      if (path.isNotEmpty()) Asks.waits(context, path, on = true)
      on.main { Its(screen).call("signOut") }
      if (path != all.last()) on.press("Cancel")
    }
    on.press("Sign out")
    on.wait("it's signed out") { !Drive.signedIn(context) }
    for (path in all) Asks.waits(context, path, on = path in had)
  }

  private companion object {
    const val NAME = "Books and other source files"
  }
}
