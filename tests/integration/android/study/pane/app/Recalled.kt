package study.pane.app

/**
 * Home and the app's icon, with the main screen under the wksht, as it is on a tablet.
 *
 * It's a class of its own so that the list of tests names it in one line, as it does the others.
 */
internal class Recalled(private val on: Inside) {
  fun run() {
    val main = on.open(MainActivity::class)
    Meantime(on).recalled()
    on.close(main)
  }
}
