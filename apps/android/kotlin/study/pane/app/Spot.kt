package study.pane.app

/** Where you are in the PDF: how large the pages are, and how far they're moved, in pixels. */
internal data class Spot(val zoom: Float, val x: Int, val y: Int)
