package study.pane.app

/** Makes a stroke as the journal has it: one short line, and by its color no two are the same. */
internal fun written(
  number: Int,
  page: Int = 0,
  pen: JournaledMark.Pen? = null,
): JournaledMark.Ink {
  val from = JournaledMark.Point(x = 10f + number, y = 20.25f, command = 0)
  val to = JournaledMark.Point(x = 30f + number, y = 40.5f, command = 1)
  return JournaledMark.Ink(
    page = page,
    bounds = JournaledMark.Box(left = from.x, top = from.y, right = to.x, bottom = to.y),
    paths = listOf(JournaledMark.Path(color = number, width = 1.5f, points = listOf(from, to))),
    pen = pen,
  )
}

/** Gives the number of the stroke that this is. */
internal fun JournaledMark.number(): Int =
  when (this) {
    is JournaledMark.Ink -> paths.first().color
    is JournaledMark.Highlight -> color
  }

/** Makes the fingerprint of a PDF with this in it. */
internal fun fingerprint(pdf: ByteArray): PdfFingerprint =
  PdfFingerprint(size = pdf.size.toLong(), time = 1_800_000_000_000, sha256 = digest(pdf))

/** Makes how a pen made a stroke, where that it's known is all that counts. */
internal fun quickPen(): JournaledMark.Pen =
  JournaledMark.Pen(brush = "pen", color = 1, size = 1f, epsilon = 1f, inputs = emptyList())
