package study.pane.app

import java.io.File
import org.json.JSONObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test

/**
 * The tablet's rules for what to do with a file, by the table that the computer's are held to too.
 *
 * It's integration/syncing/shared/decide.cases.json. That it has every case of both is tested with
 * the computer's side (unit/pane/sync.cases.ts).
 */
internal class SyncCasesTest {
  @Test
  fun `the tablet decides every case as the table says`() {
    val app = File(checkNotNull(System.getProperty("pane.app")))
    val table = app.resolve("../../tests/integration/syncing/shared/decide.cases.json")
    val rows =
      JSONObject(table.readText()).getJSONArray("rows").objects().filter {
        it.optString("only") != "computer"
      }
    assertFalse(rows.isEmpty(), "no rows were read")
    assertEquals(emptyList<String>(), rows.mapNotNull(::wrong))
  }

  /** Says what's decided for a row's case when that isn't what it says. */
  private fun wrong(row: JSONObject): String? {
    val files = row.getString("files")
    val (here, base, there) = files.split(" ").map { it.takeIf { one -> one != "-" } }
    val isYours = row.getString("yours").toBoolean()
    val isOwn = row.getString("own").toBoolean()
    val act = Rules.decide(here = here, base = base, there = there, yours = isYours, own = isOwn)
    val does = act.name.lowercase()
    val says = row.getString("do")
    val case = "$files, yours $isYours, own $isOwn"
    return "$case: $does, and the table says $says".takeIf { does != says }
  }
}
