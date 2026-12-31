package study.pane.app

import java.io.File
import kotlin.math.abs

/**
 * Android makes the screen again in the middle of a save, as when the language is changed.
 *
 * The new one opens the file only once the save of the one before it is in there. What's written on
 * it then goes into that same file, and no second one comes.
 */
internal class Anew(private val on: Inside) {
  private var its = Penned(on)
  private val file = File(Store.here(on.targetContext), Inside.WKSHT)
  private val folder = checkNotNull(file.parentFile)
  private val were = files()
  private val drawn = mutableListOf<Float>()

  /** Does all of it. */
  fun run() {
    writes()
    saves()
    again(step = null, time = 0)
    for (step in listOf(Held.Step.APPLY, Held.Step.WRITE)) {
      for (time in listOf(0L, 300L, 2000L)) again(step, time)
    }
    language()
    on.close(its.screen)
  }

  /** Another language: Android leaves the screen as it is, and what's just being written too. */
  private fun language() {
    val was = its.screen.resources.configuration.locales
    on.asks("shell cmd locale set-app-locales ${on.targetContext.packageName} --locales fr-FR")
    try {
      on.wait("another language") { its.screen.resources.configuration.locales != was }
      check(!its.screen.isDestroyed && !its.screen.isChangingConfigurations) { "it's made again" }
    } finally {
      on.asks("shell cmd locale set-app-locales ${on.targetContext.packageName} --locales ''")
    }
  }

  private fun files() = folder.list().orEmpty().toSet()

  /** With this step held up. Without one the save begins as the screen goes. */
  private fun again(step: Held.Step?, time: Long) {
    val held = Held(on, its)
    val at = if (step == null) "as it was saved" else "during $step, for $time ms"
    writes()
    held.hold(step, time)
    if (step != null) {
      on.main { its.desk.saves.save() }
      held.comes(step)
    }
    val old = its
    its = Penned(on, on.opens(WkshtActivity::class) { on.main(old.screen::recreate) })
    on.wait("the save of the one before") { old.desk.saves.isDone() }
    writes()
    saves()
    val more = files() - were
    check(more.isEmpty()) { "made again $at: there's a second one: $more" }
    val there = Held.written(file).map { (_, place) -> place.top }
    val isSo = there.size == drawn.size && there.zip(drawn).all { (one, y) -> abs(one - y) < NEAR }
    check(isSo) { "made again $at: there's $there, and not $drawn" }
    check(its.all().size == drawn.size) { "not all of it is on the screen: ${its.places()}" }
  }

  private fun writes() {
    val y = TOP + drawn.size * APART
    its.write(its.stroke(x = 300f, y = y))
    drawn += y
  }

  private fun saves() {
    on.main { its.desk.saves.save() }
    on.wait("it's saved") { its.desk.saves.isDone() && !its.sheet.isChanged() }
    its.rests()
  }

  private companion object {
    const val TOP = 110f
    const val APART = 30f
    const val NEAR = 5f
  }
}
