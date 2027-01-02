package study.pane.app

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Typeface
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import java.io.IOException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.math.max

/**
 * Settings.
 *
 * OneDrive (signing in, how syncing is going, and what else to keep on this device, with how much
 * room it takes), following the vid or book, trying the pen, your colors, and newer versions of the
 * app.
 */
@SuppressLint("SetTextI18n") // the app speaks one language
internal class DriveActivity : Activity() {
  /** What to say instead of how syncing is going. */
  private var note = ""

  /** Why looking for an update didn't work. */
  private var old = ""
  private var isBusy = false
  private var isLooking = false

  /** What the two lists of wkshts show. */
  private var listed: List<String>? = null

  private val over by lazy { Look.column(this) }
  private val pick by lazy {
    Look.pick(this, arrayOf("Mobile + Wi-Fi", "Wi-Fi only")) { which ->
      Net.mobile(this, which == 0)
      afresh()
    }
  }
  private val used by lazy { Look.soft(this, "") }
  private val card by lazy { Look.column(this) }
  private val what by lazy { words("") }
  private val via by lazy { Look.soft(this, "") }
  private val into by lazy { Look.button(this, "Sign in to OneDrive", main = true) { signIn() } }
  private val now by lazy { Look.button(this, "Sync now", main = true) { sync(all = false) } }
  private val out by lazy { Look.button(this, "Sign out", main = false) { signOut() } }
  private val place by lazy { Look.column(this) }
  private val folder by lazy { Look.soft(this, "") }
  private val every by lazy {
    Look.button(this, "Read everything again", main = false) { sync(all = true) }
  }
  private val asks by lazy { Look.column(this) }
  private val kept by lazy { Look.column(this) }
  private val keep by lazy { Look.column(this) }
  private val books by lazy { box(Rules.BOOKS) }
  private val vids by lazy { box(Rules.VIDS) }
  private val room by lazy { Look.soft(this, "") }
  private val colors by lazy { Colors(this) }
  private val follow by lazy { Look.check(this) { follow() } }
  private val wifi by lazy { Look.soft(this, "") }
  private val version by lazy { words("") }
  private val update by lazy {
    Look.button(this, "Check for update", main = false) { update() }
  }

  private val shows = Runnable { runOnUiThread(::show) }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val all = Look.column(this)
    // No line is too long to read
    val side = max(px(16), (resources.displayMetrics.widthPixels - px(WIDEST)) / 2)
    all.setPadding(side, px(12), side, px(24))
    all.addView(top(resources.displayMetrics.widthPixels - 2 * side))
    addSyncing(all)
    addDrive(all)
    addKeeping(all)
    all.addView(colors, under(10))
    addRest(all)
    val scroll = ScrollView(this)
    scroll.overScrollMode = View.OVER_SCROLL_NEVER
    scroll.defaultFocusHighlightEnabled = false // or a key turns the whole screen gray
    scroll.addView(all)
    Look.behind(this, scroll)
    if (!back(intent)) show()
  }

  // ---- its parts

  /**
   * Makes the first line: with larger text the buttons are under the title, if it needs the width.
   */
  private fun top(room: Int): View {
    val top = LinearLayout(this)
    top.gravity = Gravity.CENTER_VERTICAL
    val title = Look.text(context = this, words = "Settings", size = 34f, color = R.color.text)
    title.typeface = Typeface.create("sans-serif-light", Typeface.NORMAL)
    title.isAccessibilityHeading = true
    // The pane's own page there, as on the computer
    val github = Look.button(this, "GitHub", main = false) { Opener.web(this, Update.REPO) }
    github.setCompoundDrawablesRelativeWithIntrinsicBounds(R.drawable.github, 0, 0, 0)
    github.compoundDrawablePadding = px(8)
    val buttons = LinearLayout(this)
    buttons.addView(github, beside())
    buttons.addView(Look.button(this, "Done", main = false) { leave() })
    for (part in listOf(title, buttons)) part.measure(0, 0)
    if (title.measuredWidth + buttons.measuredWidth > room) {
      top.orientation = LinearLayout.VERTICAL
      top.gravity = Gravity.START
      top.addView(title)
    } else {
      top.addView(title, LinearLayout.LayoutParams(0, WRAP, 1f))
    }
    top.addView(buttons)
    return top
  }

  private fun addSyncing(all: LinearLayout) {
    part(over, "Sync over")
    over.addView(pick, under(4))
    over.addView(used, under(6))
    val large = Look.soft(this, "Large, so these always wait for Wi-Fi")
    val small = Look.soft(this, "About 9 MB, over either one")
    val always =
      list(
        Look.row(
          context = this,
          what = words("Books and vids to keep on this device"),
          more = large,
        ),
        Look.row(context = this, what = words("New versions of the app"), more = small),
      )
    over.addView(always, under(10))
    all.addView(over)
    part(card, "Now")
    card.addView(list(Look.row(this, what, via)))
    all.addView(card)
  }

  private fun addDrive(all: LinearLayout) {
    part(all, "OneDrive")
    all.addView(row(into, now, out), under(6))
    place.addView(folder)
    place.addView(
      row(Look.button(this, "Change folder", main = false) { folder() }, every),
      under(6),
    )
    all.addView(place, under(10))
    all.addView(asks)
    all.addView(kept)
  }

  private fun addKeeping(all: LinearLayout) {
    part(keep, "Keep on this device too")
    val more =
      "Wkshts, answers, slides, study guides, and maps are always here. These are extra. " +
        "Without them, a book chapter is fetched when you open it, and a vid plays straight " +
        "from OneDrive, on Wi-Fi."
    keep.addView(Look.soft(this, more))
    keep.addView(list(books, vids), under(8))
    keep.addView(room, under(6))
    all.addView(keep)
  }

  private fun addRest(all: LinearLayout) {
    part(all, "The vid or book on your computer")
    follow.text = "Follow it over Wi-Fi: open its wksht, and turn to its page"
    all.addView(list(follow))
    all.addView(wifi, under(6))

    part(all, "The pen")
    val copy = "Try it on a copy of a wksht. Nothing you write there reaches your wkshts."
    all.addView(Look.soft(this, copy))
    val pen = Look.button(this, "Try the pen", main = false) { Opener.penTest(this) }
    all.addView(row(pen), under(6))

    part(all, "This app")
    all.addView(version)
    all.addView(row(update), under(6))
  }

  private fun px(dp: Int) = Look.px(this, dp.toFloat())

  private fun words(words: String) =
    Look.text(context = this, words = words, size = 15f, color = R.color.text)

  private fun part(to: LinearLayout, name: String) {
    val heading = Look.heading(context = this, words = name, size = 20f, color = R.color.text)
    val place = under(26)
    place.bottomMargin = px(4)
    to.addView(heading, place)
  }

  private fun list(vararg rows: View): LinearLayout {
    val list = Look.list(this)
    for (row in rows) list.addView(row, LinearLayout.LayoutParams(MATCH, WRAP))
    return list
  }

  private fun row(vararg buttons: View): Flow {
    val row = Flow(this, px(8))
    for (button in buttons) row.addView(button)
    return row
  }

  private fun beside(): LinearLayout.LayoutParams {
    val place = LinearLayout.LayoutParams(WRAP, WRAP)
    place.rightMargin = px(8)
    return place
  }

  private fun under(gap: Int): LinearLayout.LayoutParams {
    val place = LinearLayout.LayoutParams(MATCH, WRAP)
    place.topMargin = px(gap)
    return place
  }

  // ---- coming and going

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    back(intent)
  }

  override fun onResume() {
    super.onResume()
    Sync.watch.add(shows)
    Sync.look(this)
    show()
  }

  override fun onPause() {
    Sync.watch.remove(shows)
    super.onPause()
  }

  override fun onDestroy() {
    colors.close()
    super.onDestroy()
  }

  private fun leave() {
    if (isTaskRoot) { // Android closed the app while the browser was in front
      val main = Intent(this, MainActivity::class.java)
      startActivity(main.addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION))
    }
    finish()
  }

  @Suppress("DEPRECATION", "OVERRIDE_DEPRECATION") // the new way shows how it would go, moving
  @SuppressLint("GestureBackNavigation", "MissingSuperCall") // leave() finishes it
  override fun onBackPressed() {
    leave()
  }

  override fun finish() {
    super.finish()
    Opener.still(this)
  }

  // ---- signing in and out

  /** Hears whether the browser came back from Microsoft's page. */
  private fun back(intent: Intent): Boolean {
    val uri = intent.data
    if (uri == null || isBusy || !Account.answers(this, uri)) return false
    isBusy = true
    note = "Signing in."
    show()
    net.execute {
      val wrong = wrong { Account.finish(this, uri) }
      runOnUiThread {
        isBusy = false
        note = wrong
        if (wrong.isEmpty()) Sync.kick(this, all = true)
        show()
      }
    }
    return true
  }

  private fun signIn() {
    // On top of the app, where the browser can do that, so no tab is left behind
    val inApp = Bundle()
    inApp.putBinder("android.support.customtabs.extra.SESSION", null)
    val intent = Intent(Intent.ACTION_VIEW, Account.signIn(this)).putExtras(inApp)
    try {
      startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION))
    } catch (_: ActivityNotFoundException) {
      note = "Signing in needs a web browser, and this device has none turned on."
      show()
    }
  }

  private fun signOut() {
    val missing = Going.missing(this)
    val stays = "Everything on this device stays, and what you write is kept here."
    ask(
      title = "Sign out of OneDrive?",
      words =
        listOf(
            "$missing Nothing syncs until you sign in again. $stays".trim(),
            "To take back the app's access altogether, use account.microsoft.com, under Privacy.",
          )
          .joinToString("\n\n"),
      yes = "Sign out",
    ) {
      Sync.stop()
      Sync.forget(this)
      Account.signOut(this)
      afresh()
    }
  }

  private fun question(title: String, words: String): AlertDialog.Builder =
    AlertDialog.Builder(this).setTitle(title).setMessage(words)

  private fun ask(title: String, words: String, yes: String, then: () -> Unit) {
    Opener.still(
      question(title, words)
        .setPositiveButton(yes) { _, _ -> then() }
        .setNegativeButton("Cancel", null)
        .create(),
    )
  }

  /**
   * Asks which folder of your OneDrive the courses are in.
   *
   * It's found by itself. This is for when it isn't, or you moved it.
   */
  private fun folder() {
    val field = EditText(this)
    field.setText(Sync.where(this))
    field.setSingleLine()
    field.contentDescription = "Folder in OneDrive"
    val room = Look.column(this)
    room.setPadding(px(20), px(8), px(20), 0)
    room.addView(field, LinearLayout.LayoutParams(MATCH, WRAP))
    val words =
      "The folder in OneDrive that has your courses and study.pane in it, from the top, like " +
        "school/courses. Leave it empty to have it looked for."
    Opener.still(
      question("Your courses' folder", words)
        .setView(room)
        .setPositiveButton("Save") { _, _ ->
          Sync.where(this, field.text.toString())
          sync(all = true)
        }
        .setNegativeButton("Cancel", null)
        .create(),
    )
  }

  private fun sync(all: Boolean) {
    Sync.kick(this, all)
    afresh()
  }

  /** Shows how it's going, and not what was said before. */
  private fun afresh() {
    note = ""
    show()
  }

  private fun follow() {
    Follow.want(this, follow.isChecked)
    show()
  }

  // ---- what to keep here

  private fun box(kind: String): CheckBox =
    Look.check(this) { box ->
      (box as CheckBox).isChecked = Sync.wants(this, kind) // it changes once you say yes
      ask(kind)
    }

  private fun name(kind: String) =
    if (kind == Rules.BOOKS) "books and other source files" else "vids"

  private fun ask(kind: String) {
    val name = name(kind)
    val size = Sync.size(this, kind)
    val have = Sync.have(this, kind)
    val free = Sync.free(this)
    val left = free - (size - have)
    when {
      Sync.wants(this, kind) ->
        ask(
          title = "Take the $name off this device?",
          words = "That frees ${Sync.mb(have)}. They stay in OneDrive.",
          yes = "Take them off",
        ) {
          want(kind, on = false)
        }
      size < 0 ->
        tell(
          title = "Not yet",
          words = "How big they are isn't known until the first sync is done.",
        )
      left < Sync.ROOM -> {
        val has = "this device has ${Sync.mb(free)} free"
        tell(
          title = "There isn't enough room",
          words = "The $name take ${Sync.mb(size)}, and $has.",
        )
      }
      else -> {
        val then = "This device has ${Sync.mb(free)} free now, and would have ${Sync.mb(left)} left"
        val how =
          "They download on Wi-Fi only. It goes fastest with this screen open, which keeps the " +
            "device awake, and carries on by itself if it's interrupted."
        ask(
          title = "Download the $name?",
          words = listOf("They take ${Sync.mb(size)}. $then.", how).joinToString("\n\n"),
          yes = "Download",
        ) {
          want(kind, on = true)
        }
      }
    }
  }

  private fun tell(title: String, words: String) {
    Opener.still(question(title, words).setNegativeButton("OK", null).create())
  }

  private fun want(kind: String, on: Boolean) {
    Sync.want(this, kind, on)
    show()
  }

  private fun label(box: CheckBox, kind: String) {
    val size = Sync.size(this, kind)
    val have = Sync.have(this, kind)
    val count = Sync.count(this, kind)
    val isOn = Sync.wants(this, kind)
    box.isChecked = isOn
    box.text = buildString {
      append(Going.capital(name(kind)))
      if (size >= 0) append(": ${Sync.mb(size)}, $count ${if (count == 1) "file" else "files"}")
      if (size >= 0 && isOn) {
        append(if (have >= size) ", all here" else ", ${Sync.mb(have)} here so far")
      }
    }
  }

  // ---- newer versions of the app

  /** Installs the newer version that's here, or looks for one. */
  private fun update() {
    if (isLooking) return
    if (Update.newer(this) != null) {
      Update.ask(this)
      return
    }
    isLooking = true
    old = ""
    show()
    net.execute {
      val wrong = wrong { Update.look(this) }
      runOnUiThread {
        isLooking = false
        old = wrong
        show()
        if (hasWindowFocus()) Update.ask(this)
      }
    }
  }

  private fun version() {
    val newer = Update.newer(this)
    val have = Update.version(this)
    val looked = Update.looked(this)
    val none = if (looked == 0L) "" else "None was newer on ${Kept.time(looked)}. "
    version.text =
      when {
        newer != null -> "Version ${newer.versionName} is ready to install. You have $have."
        isLooking -> "Version $have. Checking for a newer one."
        old.isNotEmpty() -> "Version $have. That check didn't work: $old"
        else -> "Version $have. ${none}Each sync checks too."
      }
    update.text = if (newer != null) "Install update" else "Check for update"
    update.isEnabled = !isLooking
    faint(update)
  }

  // ---- what to show

  private fun show() {
    if (isDestroyed) return
    val isOn = Drive.signedIn(this)
    showSyncing(isOn)
    into.visibility = shown(!isOn)
    into.isEnabled = !isBusy
    for (button in listOf(now, every)) button.isEnabled = !Sync.isRunning
    for (button in listOf(into, now, every)) faint(button)
    for (view in listOf(over, now, place, out)) view.visibility = shown(isOn)
    val where = Sync.where(this)
    folder.text =
      if (where.isEmpty()) {
        "Your courses' folder isn't known yet."
      } else {
        "Your courses are in $where.${Going.list(this)}${Live.going(this)}"
      }
    keep.visibility = shown(isOn && Store.ready(this))
    label(books, Rules.BOOKS)
    label(vids, Rules.VIDS)
    room.text = "Free on this device: ${Sync.mb(Sync.free(this))}"
    follow.isChecked = Follow.wanted(this)
    wifi.text =
      if (Follow.wanted(this)) {
        Going.capital(Follow.going(this))
      } else {
        "Off. While one is open, its wksht has a Follow button."
      }
    version()
    colors.again()
    showWkshts()
    // The tablet drops the connection when it sleeps
    val awake = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
    if (Sync.isRunning) window.addFlags(awake) else window.clearFlags(awake)
  }

  private fun shown(isThere: Boolean) = if (isThere) View.VISIBLE else View.GONE

  private fun faint(button: View) {
    button.alpha = if (button.isEnabled) 1f else 0.5f
  }

  private fun showSyncing(isOn: Boolean) {
    val trouble = Sync.trouble(this)
    what.text =
      when {
        note.isNotEmpty() -> note
        isOn -> Going.now(this)
        trouble.startsWith(Account.AGAIN) -> trouble
        else -> WELCOME
      }
    val last = if (isOn && note.isEmpty()) Going.last(this) else ""
    via.text = last
    via.visibility = shown(last.isNotEmpty())
    val isMobile = Net.mobile(this)
    Look.picked(pick, if (isMobile) 0 else 1)
    val bytes = Net.used(this)
    val month = if (bytes == 0L) "none" else Sync.mb(bytes)
    used.text =
      if (isMobile) {
        "Mobile data counts against your plan. Used this month: $month. While roaming, it waits " +
          "for Wi-Fi."
      } else {
        "Nothing goes over mobile data. What you write waits here until there's Wi-Fi."
      }
  }

  /** Shows the wkshts to choose about, and the ones to put back. */
  private fun showWkshts() {
    val questions = Asks.all(this)
    val open =
      questions
        .keys()
        .asSequence()
        .filter { questions.optJSONObject(it)?.has("pick") == false }
        .toList()
    val all = Kept.all(this)
    // This comes by at every step of a sync, and a button that's made again under your finger
    // loses the tap
    val new = open + all.map { it.file.path }
    if (new == listed) return
    listed = new
    asks.removeAllViews()
    for (path in open) {
      val name = "Choose: ${path.substringAfterLast('/')}"
      val button = Look.button(this, name, main = false) { Opener.choose(this, path) }
      asks.addView(button, under(6))
    }
    kept.removeAllViews()
    if (all.isEmpty()) return
    part(kept, "Replaced wkshts")
    val words =
      "Writing that gave way to another version. Each copy stays here for ${Kept.DAYS} days, and " +
        "you can put it back."
    kept.addView(Look.soft(this, words))
    for (one in all) {
      // with larger text a long name goes on after a dot, not in the middle of a word
      val isLarge = resources.configuration.fontScale > 1
      val file = if (isLarge) one.name.replace(oldValue = ".", newValue = ".\u200B") else one.name
      val name = "$file, ${one.time}"
      val button = Look.button(this, name, main = false) { Opener.kept(this, one) }
      kept.addView(button, under(6))
    }
  }

  private companion object {
    /** How wide a line may be, in dp. */
    const val WIDEST = 720
    const val WRAP = LinearLayout.LayoutParams.WRAP_CONTENT
    const val MATCH = LinearLayout.LayoutParams.MATCH_PARENT
    const val WELCOME =
      "Signing in opens Microsoft's own page. The app never sees your password. It asks to read " +
        "and change your files, because it uploads the wkshts you write on and your progress. " +
        "It only ever looks in your courses' folder, uploads nothing else, and has no way to " +
        "delete anything there."
    val net: ExecutorService = Executors.newSingleThreadExecutor()

    /** Does this, and says in plain words what went wrong, if something did. */
    fun wrong(does: () -> Unit): String =
      try {
        does()
        ""
      } catch (e: IOException) {
        Sync.plain(e)
      }
  }
}
