package study.pane.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.drawable.Drawable
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.accessibility.AccessibilityNodeInfo

/** A tool's picture in a bar, to press. */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Tool(context: Context, icon: Drawable) : View(context) {
  private val icon = icon.mutate()

  /** Its color, when it's neither off nor filled in. */
  var ink: Int = R.color.text

  /**
   * Whether it looks off, and says so to a screen reader.
   *
   * It still takes a tap: Android throws one away on a button that's really off, also when what's
   * pressed just before it is about to turn it on.
   */
  var isOff: Boolean = false
    set(value) {
      if (field == value) return
      field = value
      invalidate()
    }

  /** Whether it's pressed, and the finger is still on it. */
  private var isHeld = false

  init {
    accessibilityDelegate = Look.Button
  }

  override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
    super.onInitializeAccessibilityNodeInfo(info)
    info.isEnabled = !isOff
  }

  /**
   * Counts every tap.
   *
   * When the tablet was busy for a moment, two taps come at once, and Android then ends the second
   * press along with the first, so that tap would do nothing.
   */
  @SuppressLint("ClickableViewAccessibility") // the click itself is still Android's
  override fun onTouchEvent(event: MotionEvent): Boolean {
    val action = event.actionMasked
    if (action == MotionEvent.ACTION_DOWN) isHeld = true
    if (action == MotionEvent.ACTION_CANCEL || !isOver(event)) isHeld = false
    if (action == MotionEvent.ACTION_UP && isHeld) {
      isHeld = false
      if (!isPressed) isPressed = true
    }
    return super.onTouchEvent(event)
  }

  private fun isOver(event: MotionEvent): Boolean {
    val far = ViewConfiguration.get(context).scaledTouchSlop.toFloat()
    return event.x in -far..width + far && event.y in -far..height + far
  }

  override fun onDraw(canvas: Canvas) {
    val size = Look.px(context, 22f)
    val left = (width - size) / 2
    val top = (height - size) / 2
    icon.setBounds(left, top, left + size, top + size)
    val color =
      when {
        isSelected -> R.color.card
        isOff -> R.color.soft
        else -> ink
      }
    icon.setTint(Look.color(context, color))
    icon.alpha = if (isOff) 120 else 255
    icon.draw(canvas)
  }
}
