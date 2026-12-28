package study.pane.app

import org.json.JSONArray
import org.json.JSONObject

/** Gives the objects in a list, if there is one. */
internal fun JSONArray?.objects(): List<JSONObject> =
  if (this == null) emptyList() else (0 until length()).mapNotNull(::optJSONObject)
