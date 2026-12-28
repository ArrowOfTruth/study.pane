package study.pane.app

import android.content.Intent
import android.net.Uri
import java.io.File

/** Sharing files and links from another app: one, several, none, and ones that can't be read. */
internal class Sharing(private val on: Inside) {
  private val context = on.targetContext
  private val added = File(Store.here(context), Rules.ADDED)

  /** Does all of it. */
  fun run() {
    share(Intent.ACTION_SEND) { putExtra(Intent.EXTRA_STREAM, Odd.file("early.pdf")) }
    check(names().isEmpty()) { "it was taken before you signed in" }
    Inside.signIn(context)
    many()
    named()
    links()
    for (how in listOf("secret", "gone", "state", "argument", "never", "empty")) {
      share(Intent.ACTION_SEND) { putExtra(Intent.EXTRA_STREAM, Odd.file("a.pdf", how = how)) }
      check(names().isEmpty()) { "$how: ${names()}" }
    }
    Account.signOut(context)
  }

  private fun share(how: String, what: Intent.() -> Unit) {
    val screen =
      on.open(ShareActivity::class) {
        setAction(how)
        what()
      }
    on.wait("it's taken", screen::isDestroyed)
  }

  /** Gives what was added, by name, and clears it. */
  private fun names(): Set<String> {
    val all = added.walk().filter { it.isFile }.map { it.name }.toSortedSet()
    added.deleteRecursively()
    return all
  }

  private fun many() {
    val files =
      arrayListOf<Uri>(
        Odd.file(ONE),
        Odd.file(ONE),
        Odd.file("none"),
        Odd.file("none"),
        Uri.parse("file:///data/data/study.pane.app/files/x"),
        Uri.parse("content://study.pane.app.files/x"),
      )
    share(Intent.ACTION_SEND_MULTIPLE) { putParcelableArrayListExtra(Intent.EXTRA_STREAM, files) }
    val its = names()
    check(its == setOf("none", "none 2", "one 2.pdf", ONE)) { "$its" }
    share(Intent.ACTION_SEND_MULTIPLE) {}
    check(names().isEmpty())
  }

  /** Names that are too long, missing, or can't be a file's. */
  private fun named() {
    val long = "a".repeat(120)
    val all =
      mapOf(
        Odd.file("$long.pdf") to "${"a".repeat(90)}.pdf",
        Odd.file(long) to "a".repeat(100),
        Odd.file("...") to "shared",
        Odd.file("a:b?.pdf") to "a b .pdf",
        Odd.file("a", how = "silent") to "shared.pdf",
        Odd.file("unknown", how = "nameless") to "shared",
      )
    for ((from, name) in all) {
      share(Intent.ACTION_SEND) { putExtra(Intent.EXTRA_STREAM, from) }
      val its = names()
      check(its == setOf(name)) { "$its, and not $name" }
    }
  }

  private fun links() {
    val link = "Look at https://example.com/a now"
    share(Intent.ACTION_SEND) { putExtra(Intent.EXTRA_TEXT, link) }
    check(names() == setOf("Link.url"))
    share(Intent.ACTION_SEND) {
      putExtra(Intent.EXTRA_TEXT, link).putExtra(Intent.EXTRA_SUBJECT, "A vid")
    }
    check(names() == setOf("A vid.url"))
    share(Intent.ACTION_SEND) { putExtra(Intent.EXTRA_TEXT, "no link") }
    check(names().isEmpty())
  }

  private companion object {
    const val ONE = "one.pdf"
  }
}
