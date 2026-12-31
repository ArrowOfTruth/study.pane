package study.pane.app

import android.net.ConnectivityManager
import android.net.Network
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CountDownLatch
import java.util.concurrent.FutureTask
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread
import org.json.JSONObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource
import study.pane.app.Answers.Companion.say

/** One whole sync, and what it says when something is in its way. Nothing is ever lost by it. */
internal class PassTest : Answered() {
  private lateinit var there: Online

  @BeforeEach
  fun begin() {
    its.signIn()
    there = Online(its)
    there.files[LIST] = """{"saved": 1}"""
    there.files[WKSHT] = TEXT
  }

  private fun here(path: String) = File(Store.here(its.context), path)

  private fun synced() {
    assertEquals("", its.sync())
  }

  private fun write(path: String, text: String) {
    here(path).makeFolder()
    here(path).writeText(text)
    Sync.changed(its.context, path)
  }

  @Test
  fun `what's there comes, what you write goes, and what's gone goes here too`() {
    synced()
    assertEquals(TEXT, here(WKSHT).readText())
    assertTrue(Store.ready(its.context))
    write(WKSHT, text = "a wksht, written on")
    synced()
    assertEquals("a wksht, written on", there.files[WKSHT])
    assertTrue(Asks.waiting(its.context).isEmpty())
    there.files.remove(WKSHT)
    anew()
    synced()
    assertFalse(here(WKSHT).exists())
    anew()
    synced()
    assertFalse(here(WKSHT).parentFile?.exists() == true)
  }

  /** Begins a sync, and holds it as it asks something with these words in it, until it's told. */
  private fun begins(asks: String, held: CountDownLatch): FutureTask<String> {
    val asked = CountDownLatch(1)
    there.odd[asks] = { line, heads ->
      there.odd -= asks
      asked.countDown()
      held.await()
      checkNotNull(its.always(heads.first()))(line, heads)
    }
    val sync = FutureTask(its::sync)
    thread(block = sync::run)
    asked.await()
    return sync
  }

  /** Lets it go on until it waits in this part of the app, for the lock that the test has. */
  private fun FutureTask<String>.goesOn(held: CountDownLatch, until: Class<*>) {
    held.countDown()
    while (!isDone && !isWaiting(until)) Thread.sleep(5)
    assertFalse(isDone, "it never waited there")
  }

  @Test
  fun `a folder that's still empty as a save puts its file there stays until it has`() {
    synced()
    val place = here(NOTES)
    val part = here("study.pane/a.notes.pdf.tmp").apply { writeText(CLASS) }
    val held = CountDownLatch(1)
    val sync = begins(asks = "/drive/", held = held)
    synchronized(Store.lock) {
      place.makeFolder()
      sync.goesOn(held, until = Pass::class.java)
      Store.put(from = part, to = place)
    }
    assertEquals("", sync.get())
    assertEquals(CLASS, place.readText())
  }

  /** Notes that something waits, as a save does, but with no sync that starts by itself. */
  private fun waits(path: String) {
    Asks.waits(its.context, path, on = true)
  }

  /**
   * Begins to sync a wksht that was written on, and holds it while that goes up, until it's told.
   */
  private fun goesUp(held: CountDownLatch): FutureTask<String> {
    synced()
    here(WKSHT).writeText(WRITTEN)
    waits(WKSHT)
    return begins(asks = UP, held = held)
  }

  /**
   * Holds the app right before it notes that a wksht is in OneDrive, and saves it once more then.
   *
   * The save has all the time it can use. What it can't do until the app goes on comes after that.
   */
  @Test
  fun `a save that comes right as the one before it counts as there still waits`() {
    val held = CountDownLatch(1)
    val sync = goesUp(held)
    val part = here("study.pane/a.wksht.pdf.tmp").apply { writeText(MORE) }
    val save =
      thread(start = false) {
        synchronized(Store.lock) { Store.put(from = part, to = here(WKSHT)) }
      }
    val isIn =
      synchronized(Asks) {
        sync.goesOn(held, until = Asks::class.java)
        save.start()
        while (save.isAlive && save.state != Thread.State.BLOCKED) save.join(5)
        (!save.isAlive).also { if (it) waits(WKSHT) }
      }
    save.join()
    if (!isIn) waits(WKSHT)
    assertEquals("", sync.get())
    assertEquals(MORE, here(WKSHT).readText())
    assertEquals(WRITTEN, there.files[WKSHT])
    assertEquals(setOf(WKSHT), Asks.waiting(its.context))
  }

  /**
   * Holds the app right after it saw that a wksht is still what went to OneDrive, and saves it
   * then.
   *
   * It waits for the save's lock there, which the test has.
   */
  @Test
  fun `a save between the last look at a wksht and the lock still waits`() {
    val held = CountDownLatch(1)
    val sync = goesUp(held)
    val part = here("study.pane/a.wksht.pdf.tmp").apply { writeText(MORE) }
    synchronized(Store.lock) {
      sync.goesOn(held, until = Pass::class.java)
      assertEquals(WRITTEN, there.files[WKSHT])
      Store.put(from = part, to = here(WKSHT))
      waits(WKSHT)
    }
    assertEquals("", sync.get())
    assertEquals(MORE, here(WKSHT).readText())
    assertEquals(WRITTEN, there.files[WKSHT])
    assertEquals(setOf(WKSHT), Asks.waiting(its.context))
  }

  /**
   * Holds the app right before a newer one takes a wksht's place, and saves what's written then.
   *
   * What's kept of the wksht was copied before that, without it. So nothing may be swapped.
   */
  @ParameterizedTest
  @ValueSource(booleans = [true, false])
  fun `a save right before a newer one takes its place stays, and nothing of it is lost`(
    comes: Boolean,
  ) {
    write(WKSHT, text = "$comes$MARK")
    synced()
    if (comes) there.files[WKSHT] = "newer" else there.files.remove(WKSHT)
    anew()
    val held = CountDownLatch(1)
    val sync = begins(asks = if (comes) GET else "/drive/", held = held)
    synchronized(Store.lock) {
      sync.goesOn(held, until = Pass::class.java)
      here(WKSHT).writeText("$comes, and $MORE$MARK")
      waits(WKSHT)
    }
    sync.get()
    assertEquals("$comes, and $MORE$MARK", here(WKSHT).readText())
    assertEquals(emptyList<String>(), Kept.all(its.context).map { it.file.readText() })
    assertTrue(Kept.dir(its.context).list().orEmpty().none { it.endsWith(".tmp") })
    its.sync() // the next one asks which one counts
    assertTrue(Asks.all(its.context).has(WKSHT))
    assertEquals(if (comes) "newer" else null, there.files[WKSHT])
  }

  @Test
  fun `what isn't there yet waits at every moment of a sync`() {
    synced()
    here(WKSHT).writeText(WRITTEN)
    waits(WKSHT)
    val said = ConcurrentLinkedQueue<Set<String>>()
    var isLooking = false
    its.context.asked = {
      if (!isLooking && there.files[WKSHT] != WRITTEN) {
        isLooking = true
        said += Asks.waiting(its.context)
        isLooking = false
      }
    }
    synced()
    assertEquals(setOf(setOf(WKSHT)), said.toSet())
    assertTrue(Asks.waiting(its.context).isEmpty())
  }

  @Test
  fun `a place that waits stops waiting once there's nothing in it anywhere`() {
    synced()
    waits(NOTES)
    assertEquals(setOf(NOTES), Asks.waiting(its.context))
    synced()
    assertTrue(Asks.waiting(its.context).isEmpty())
  }

  /** Says whether the sync waits in this part of the app, for something the test holds. */
  private fun isWaiting(part: Class<*>) =
    Thread.getAllStackTraces().any { (thread, at) ->
      thread.state == Thread.State.BLOCKED &&
        at.firstOrNull()?.className?.startsWith(part.name) == true
    }

  /** Has every folder read again the next time. */
  private fun anew() {
    val known = Known(its.context)
    known.full = 0
    known.write()
  }

  @Test
  fun `an empty OneDrive empties nothing here`() {
    synced()
    there.files.clear()
    anew()
    assertEquals(
      "There was nothing in courses in your OneDrive, so nothing was changed.",
      its.sync(),
    )
    assertEquals(TEXT, here(WKSHT).readText())
  }

  @Test
  fun `a file without a check value, or that comes damaged, is told`() {
    there.lies[WKSHT] = { put("file", value = JSONObject()) }
    assertEquals(
      "1 file couldn't be synced: $WKSHT (OneDrive gave no check value)",
      its.sync(),
    )
    there.lies[WKSHT] = { put("size", value = 1) }
    there.files[OTHER] = ELSE
    there.lies[OTHER] = { put("size", value = 1) }
    anew()
    val said = its.sync()
    assertTrue(said.startsWith("2 files couldn't be synced: "), said)
    assertTrue("$WKSHT (came through damaged)" in said, said)
    assertFalse(here(WKSHT).exists() || Store.ready(its.context))
  }

  @Test
  fun `one that goes away meanwhile, again and again`() {
    there.odd[GET] = say(404)
    assertEquals("Your OneDrive kept changing meanwhile. It's tried again soon.", its.sync())
    there.odd.clear()
    there.odd[GET] = say(400)
    val said = its.sync()
    assertTrue("OneDrive said no (400)" in said, said)
  }

  @Test
  fun `stopped, nothing half there stays, and the next one goes on`() {
    val get: Answer = { line, heads ->
      Sync.stop()
      say(200, TEXT)(line, heads)
    }
    there.odd[GET] = get
    val before = "what went wrong before"
    val saved = its.context.getSharedPreferences("sync", 0)
    saved.edit().putString("trouble", before).commit()
    assertEquals(before, its.sync(), "being told to stop isn't something that went wrong")
    assertFalse(here(WKSHT).exists() || Store.ready(its.context))
    assertEquals(0, its.context.cacheDir.list()?.size)
    there.odd.clear()
    synced()
    assertEquals(TEXT, here(WKSHT).readText())
  }

  @Test
  fun `what it's doing is said while it does it`() {
    there.files[OTHER] = ELSE
    val said = ConcurrentLinkedQueue<String>()
    val tells = Runnable { said += Going.now(its.context) }
    Sync.watch += tells
    try {
      synced()
      write(WKSHT, text = NEW)
      synced()
    } finally {
      Sync.watch -= tells
    }
    val all = said.toList()
    assertTrue(all.first() == "Looking through your OneDrive.", "$all")
    for (n in 0..3) assertTrue("Downloading: $n of 3 files (1 KB in all)." in all, "$all")
    assertTrue("Uploading: 1 of 1." in all, "$all")
    assertEquals("Everything is up to date", Going.now(its.context))
  }

  @Test
  fun `one that can't be fetched now is tried again, and told`() {
    there.odd[GET] = { line, _ -> line.close() }
    assertTrue("can't be reached" in its.sync())
  }

  @Test
  fun `without room nothing comes, and it says how much that takes`() {
    its.context.free = Sync.ROOM
    assertEquals(
      "There isn't enough free space on this device for 1 KB from OneDrive.",
      its.sync(),
    )
    its.context.free = Long.MAX_VALUE
    synced()
    there.files[VID] = FILM
    want(on = true)
    its.context.free = Sync.ROOM
    val said = its.sync()
    assertTrue("the books or vids you chose (1 KB, and this device has 200 MB free)" in said, said)
    assertFalse(here(VID).exists())
    its.context.free = Long.MAX_VALUE
    synced()
    assertEquals(FILM, here(VID).readText())
    assertEquals(listOf(5L, 5L), listOf(Sync.size(its.context, Rules.VIDS), have()))
    want(on = false)
    synced()
    assertFalse(here(VID).exists())
    assertEquals(FILM, there.files[VID])
  }

  private fun have() = Sync.have(its.context, Rules.VIDS)

  private fun want(on: Boolean) {
    val kept = its.context.getSharedPreferences("sync", 0)
    kept.edit().putBoolean("want.vids", on).commit()
    anew()
  }

  @Test
  fun `one you wrote that arrives damaged doesn't count as there`() {
    synced()
    write(WKSHT, text = WRITTEN)
    there.lies[WKSHT] = { put("file", JSONObject("""{"hashes": {"quickXorHash": "x"}}""")) }
    assertEquals("1 file couldn't be synced: $WKSHT (came through damaged)", its.sync())
    assertEquals(setOf(WKSHT), Asks.waiting(its.context))
    assertEquals(WRITTEN, here(WKSHT).readText())
  }

  @ParameterizedTest
  @ValueSource(strings = ["", ".", "..", "a/b"])
  fun `a name that this device can't use`(name: String) {
    there.lies[WKSHT] = { put("name", value = name) }
    assertEquals(
      "OneDrive has a file with a name this device can't use, so nothing was changed.",
      its.sync(),
    )
  }

  @Test
  fun `a folder that goes away while it's read, and one that isn't there at all`() {
    there.odd["kite.101%2Fproduct/children"] = say(404)
    assertEquals(
      "A folder in your OneDrive went away meanwhile, so nothing was changed: kite.101/product",
      its.sync(),
    )
    Sync.where(its.context, "\\other\\place/")
    assertEquals(
      "There's no folder other/place in your OneDrive, so nothing was changed. " +
        "If you moved it, type its new place in Settings.",
      its.sync(),
    )
  }

  @Test
  fun `the courses' folder is found by the list in it, when there's just one`() {
    Sync.where(its.context, "")
    there.odd["/search("] = say(200, """{"value": []}""")
    assertTrue("wasn't found in your OneDrive" in its.sync())
    there.odd["/search("] =
      say(200, """{"value": [{"id": "1", "name": "$NAME"}, {"id": "2", "name": "$NAME"}]}""")
    val top = LIST.substringBeforeLast('/')
    for ((id, place) in listOf("1" to "a", "2" to "b")) {
      val path = "/drive/root:/$place/$top"
      there.odd["/items/$id?"] = say(200, """{"parentReference": {"path": "$path"}}""")
    }
    assertTrue("more than one folder with study.pane in your OneDrive: a, b" in its.sync())
    there.odd["/items/1?"] = say(404)
    val path = "/drive/root:/${Online.HERE}/$top"
    there.odd["/items/2?"] = say(200, """{"parentReference": {"path": "$path"}}""")
    synced()
    assertEquals(Online.HERE, Sync.where(its.context))
  }

  @Test
  fun `without a connection, and with something nobody thought of`() {
    ConnectivityManager.now = null
    assertEquals("This device is offline.", its.sync())
    ConnectivityManager.now = Network()
    synced()
    val state = JSONObject(File(its.context.filesDir, STATE).readText())
    state.optJSONObject("folders")?.put("", JSONObject())
    File(its.context.filesDir, STATE).writeText(state.toString())
    assertTrue(its.sync().startsWith("Syncing stopped: "))
  }

  @Test
  fun `what was damaged here is read again, and what isn't yours never waits`() {
    synced()
    File(its.context.filesDir, STATE).writeText("cut off")
    synced()
    assertEquals(TEXT, here(WKSHT).readText())
    for (path in listOf(null, "kite.101/schedule.md")) Sync.changed(its.context, path)
    assertTrue(Asks.waiting(its.context).isEmpty())
  }

  @Test
  fun `changed on both sides, you choose, and nothing is lost`() {
    synced()
    for ((pick, left) in listOf(MINE to HERE, THEIRS to THERE, "both" to THERE)) {
      there.files[WKSHT] = "%PDF-1.7 $pick there$MARK"
      anew() // before a sync begins by itself, since both would write what's known
      write(WKSHT, text = "%PDF-1.7 $pick here$MARK")
      its.sync()
      val question = checkNotNull(Asks.all(its.context).optJSONObject(WKSHT)) { "no question" }
      assertEquals(1L, JSONObject(Sync.status(its.context)).optLong("asks"))
      assertEquals("%PDF-1.7 $pick here$MARK", here(WKSHT).readText())
      val isTaken =
        Asks.answer(
          context = its.context,
          path = WKSHT,
          pick = pick,
          here = question.getString(HERE),
          there = question.getString(THERE),
        )
      assertTrue(isTaken)
      synced()
      assertEquals("%PDF-1.7 $pick $left$MARK", here(WKSHT).readText())
      assertEquals("%PDF-1.7 $pick $left$MARK", there.files[WKSHT])
      assertEquals(0L, JSONObject(Sync.status(its.context)).optLong("asks"))
    }
    val kept = Kept.all(its.context).map { it.file.readText() }
    assertEquals(setOf("%PDF-1.7 mine there$MARK", "%PDF-1.7 theirs here$MARK"), kept.toSet())
    assertTrue(there.files.values.any { it == "%PDF-1.7 both here$MARK" }, "${there.files}")
  }

  /** Writes class notes here while the computer puts these pages there, and syncs. */
  private fun meets(theirs: String): String {
    synced()
    there.files[NOTES] = theirs
    anew()
    write(NOTES, text = CLASS)
    return its.sync()
  }

  @Test
  fun `empty pages from the computer give way to the class you wrote meanwhile`() {
    assertEquals("", meets(BLANK))
    assertEquals(CLASS, there.files[NOTES])
    assertFalse(Asks.all(its.context).has(NOTES))
  }

  @ParameterizedTest
  @ValueSource(strings = [" ", LONG])
  fun `pages with anything on them don't, and you're asked`(more: String) {
    val theirs = BLANK + if (more == LONG) " ".repeat(50_000) else more
    assertEquals("", meets(theirs))
    val isFetched = its.asked.any { GET in it && "notes" in it }
    assertEquals(more != LONG, isFetched) // so long, they can't be empty
    assertTrue(Asks.all(its.context).has(NOTES))
    assertEquals(listOf(theirs, CLASS), listOf(there.files[NOTES], here(NOTES).readText()))
  }

  @Test
  fun `pages that went away as they were looked at don't either`() {
    there.odd["/items/at.${NOTES.replace(oldValue = "/", newValue = "%2F")}/content"] = say(404)
    assertEquals("", meets(BLANK))
    assertTrue(Asks.all(its.context).has(NOTES))
    assertEquals(CLASS, here(NOTES).readText())
  }

  @Test
  fun `what can't be read now goes on waiting, and goes up the next time`() {
    synced()
    ConnectivityManager.now = null
    write(WKSHT, text = NEW)
    its.sync()
    ConnectivityManager.now = Network()
    RandomAccessFile(here(WKSHT), "rw").use { its ->
      its.channel.lock() // Windows refuses it then, and Linux without the right to read it
      here(WKSHT).setReadable(false)
      assertTrue(this.its.sync().isNotEmpty())
      here(WKSHT).setReadable(true)
    }
    assertEquals(setOf(WKSHT), Asks.waiting(its.context))
    synced()
    assertEquals(NEW, there.files[WKSHT])
    assertTrue(Asks.waiting(its.context).isEmpty())
  }

  @Test
  fun `what you shared leaves here once the computer has it, and no copy stays`() {
    there.files["${SHARED.substringBeforeLast('/')}/b.pdf"] = ELSE // so its folder is there
    synced()
    write(SHARED, text = "%PDF-1.7 shared$MARK")
    synced()
    assertEquals("%PDF-1.7 shared$MARK", there.files.remove(SHARED))
    anew()
    synced()
    assertFalse(here(SHARED).exists())
    assertTrue(Kept.all(its.context).isEmpty())
  }

  @Test
  fun `while large ones come, what you write goes in between`() {
    synced()
    val vids = List(12) { "${VID.substringBeforeLast('/')}/$it.mkv" }
    vids.forEach { there.files[it] = FILM }
    val hasBegun = AtomicBoolean()
    val get: Answer = { line, heads ->
      synchronized(vids) {
        if (hasBegun.compareAndSet(false, true)) write(WKSHT, text = NEW)
      }
      say(200, FILM)(line, heads)
    }
    there.odd["/get/kite.101%2F_untracked"] = get
    its.asked.clear()
    want(on = true)
    synced()
    synced()
    val order = its.asked.filter { "/up/" in it || GET in it }
    val up = order.indexOfFirst { "/up/" in it }
    assertTrue(up in 1..<vids.size, "it went after the vids: $order")
    assertEquals(NEW, there.files[WKSHT])
    for (vid in vids) assertEquals(FILM, here(vid).readText())
  }

  /** Changes something here and there, syncs, and gives the question about it, if there is one. */
  private fun asked(path: String, here: String? = null, there: String? = null): JSONObject? {
    if (there != null) this.there.files[path] = there
    anew()
    if (here != null) write(path, text = here)
    assertEquals("", its.sync())
    return Asks.all(its.context).optJSONObject(path)
  }

  private fun chooses(path: String, pick: String) {
    val question = checkNotNull(Asks.all(its.context).optJSONObject(path)) { "no question" }
    val isTaken =
      Asks.answer(
        context = its.context,
        path = path,
        pick = pick,
        here = question.getString(HERE),
        there = question.getString(THERE),
      )
    assertTrue(isTaken)
    anew()
    synced()
    assertFalse(Asks.all(its.context).has(path))
  }

  @ParameterizedTest
  @ValueSource(strings = ["", CUT, ZEROS])
  fun `a damaged wksht never goes up over a good one, or takes one's place, until you choose`(
    damaged: String,
  ) {
    there.files[WKSHT] = PDF
    synced()
    for (pick in listOf(THEIRS, MINE)) {
      repeat(2) {
        val question = asked(WKSHT, here = damaged)
        assertEquals(HERE, question?.optString(DAMAGED))
        assertEquals(PDF, there.files[WKSHT])
        assertEquals(setOf(WKSHT), Asks.waiting(its.context))
      }
      chooses(WKSHT, pick = pick)
      val left = if (pick == MINE) damaged else PDF
      assertEquals(listOf(left, left), listOf(there.files[WKSHT], here(WKSHT).readText()))
      assertTrue(Asks.waiting(its.context).isEmpty())
      // a wrong choice can be undone
      val kept = Kept.all(its.context).filter { it.isTheirs }.map { it.file.readText() }
      assertEquals(if (pick == MINE) listOf(PDF) else emptyList(), kept)
      val mine = Kept.all(its.context).filter { !it.isTheirs }.map { it.file.readText() }
      assertEquals(if (damaged.isEmpty()) emptyList() else listOf(damaged), mine)
    }
    assertEquals(null, asked(WKSHT, here = PDF)) // whole again, it goes by itself
    for (pick in listOf(MINE, THEIRS)) {
      repeat(2) {
        assertEquals(THERE, asked(WKSHT, there = damaged)?.optString(DAMAGED))
        assertEquals(PDF, here(WKSHT).readText())
      }
      chooses(WKSHT, pick = pick)
      val left = if (pick == THEIRS) damaged else PDF
      assertEquals(listOf(left, left), listOf(there.files[WKSHT], here(WKSHT).readText()))
      val kept = Kept.all(its.context).filter { !it.isTheirs }.map { it.file.readText() }
      assertEquals(pick == THEIRS, PDF in kept)
    }
  }

  @Test
  fun `a damaged one that OneDrive hasn't got waits for you too, and goes up if you say so`() {
    synced()
    for (damaged in listOf("", CUT)) {
      assertEquals("", asked(OTHER, here = damaged)?.optString(THERE))
      assertFalse(OTHER in there.files)
      chooses(OTHER, pick = MINE)
      assertEquals(damaged, there.files.remove(OTHER))
      anew()
      synced()
      assertFalse(here(OTHER).exists())
    }
  }

  @Test
  fun `a damaged list in OneDrive doesn't take the place of the good one here, and a whole one does`() {
    synced()
    val good = here(LIST).readText()
    assertEquals(THERE, asked(LIST, there = """{"saved": """)?.optString(DAMAGED))
    assertEquals(good, here(LIST).readText())
    assertTrue(Asks.waiting(its.context).isEmpty())
    assertEquals(null, asked(LIST, there = """{"saved": 2}"""))
    assertEquals("""{"saved": 2}""", here(LIST).readText())
  }

  @Test
  fun `a page with nothing but zeros is damaged too, and one with zeros in it isn't`() {
    there.files[PAGE] = GUIDE
    synced()
    for (damaged in listOf("", ZEROS, ZEROS.repeat(50_000))) {
      assertEquals(THERE, asked(PAGE, there = damaged)?.optString(DAMAGED))
      assertEquals(GUIDE, here(PAGE).readText())
    }
    val more = "${ZEROS.repeat(50_000)}a"
    assertEquals(null, asked(PAGE, there = more))
    assertEquals(more, here(PAGE).readText())
  }

  @ParameterizedTest
  @ValueSource(strings = ["", """{"items": {"a": """, ZEROS])
  fun `this device's own progress comes back by itself when it's damaged here`(damaged: String) {
    synced()
    val own = "${Store.MINE}${Store.device()}/$KITE.json"
    there.files[own] = "{}" // so its folder is there
    write(own, text = MANY)
    synced()
    assertEquals(null, asked(own, here = damaged))
    assertEquals(listOf(MANY, MANY), listOf(there.files[own], here(own).readText()))
    // damaged there too, it begins anew, and what's marked goes up
    there.files[own] = damaged
    assertEquals(null, asked(own, here = "$damaged "))
    assertEquals("", Store.mine(its.context, KITE))
    synced()
    assertEquals("", Store.mine(its.context, KITE))
    assertEquals(null, asked(own, here = MANY))
    assertEquals(MANY, there.files[own])
  }

  @Test
  fun `one mark never takes the place of all of them`() {
    synced()
    val own = "${Store.MINE}${Store.device()}/$KITE.json"
    write(own, text = "")
    assertThrows(IOException::class.java) { Store.mine(its.context, KITE) }
  }

  private companion object {
    val BLANK = Note.blank("Kites").toString(Charsets.ISO_8859_1)
    const val LONG = "long"
    const val DAMAGED = "damaged"
    const val HERE = "here"
    const val KITE = "kite.101"
    const val MINE = "mine"
    const val THEIRS = "theirs"
    const val END = " %%EOF"
    const val PDF = "%PDF-1.7 a wksht$END"
    const val CUT = "%PDF-1.7 a wk"
    const val ZEROS = "\u0000\u0000\u0000"
    const val MANY = """{"items": {"a": {}, "b": {}}}"""
    const val SHARED = "${Rules.ADDED}android.20261228.101010/a.pdf"
    const val CLASS = "%PDF-1.7 a class$END"
    const val ELSE = "another"
    const val NEW = "written on"
    const val FILM = "a vid"
    const val GET = "/get/"
    const val LIST = Store.SNAPSHOT

    /** What a wksht has that was written on (Store). */
    const val MARK = " /ObjStm$END"
    const val TEXT = "a wksht"
    const val MORE = "written, and more"
    const val NOTES = "kite.101/product/notes/lec/2026.12.28/a.notes.pdf"
    val NAME = LIST.substringAfterLast('/')
    const val STATE = "onedrive.json"
    const val THERE = "there"
    const val UP = "/up/"
    const val WRITTEN = "written"
    const val WKSHT = "kite.101/product/wkshts/lec/ch.03/a.wksht.pdf"
    const val OTHER = "kite.101/product/wkshts/lec/ch.03/b.wksht.pdf"
    const val PAGE = "kite.101/product/study.guides/lec/ch.03/a.study.guide.html"
    const val GUIDE = "<p>A kite needs wind.</p>"
    const val VID = "kite.101/_untracked/source/vids/lec/ch.03/moss/a.mkv"
  }
}
