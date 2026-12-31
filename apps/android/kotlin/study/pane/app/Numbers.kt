package study.pane.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.text.Editable
import android.text.InputFilter
import android.text.InputType
import android.text.TextWatcher
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.LinearLayout

/**
 * The picked color's numbers, to type in: its code, and its red, green, and blue.
 *
 * `pick` hears each color that's typed, and `done` that it's taken with the keyboard's own Done.
 */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Numbers(
  context: Context,
  private val shade: Shade,
  private val pick: (Int) -> Unit,
  private val done: () -> Unit,
) : LinearLayout(context) {
  private val code = box(name = "Hex", type = CODE, longest = 9)
  private val parts =
    listOf("Red", "Green", "Blue").map {
      box(name = it, type = InputType.TYPE_CLASS_NUMBER, longest = 3)
    }
  private val all = parts + code

  /** Whether they're being filled in here, and not typed in. */
  private var isFilling = false

  /** With text this much larger, red, green, and blue have a line of their own. */
  private val isTwo = resources.configuration.fontScale > ONE_LINE

  /** The line with the color itself, and its code. */
  private val first = if (isTwo) line() else this

  init {
    gravity = Gravity.CENTER_VERTICAL
    if (isTwo) orientation = VERTICAL
    val second = if (isTwo) line() else this
    add(to = first, name = "Hex", box = code, share = 1.6f)
    for (box in parts) add(to = second, name = box.contentDescription, box = box, share = 1f)
    for (box in all) listen(box)
  }

  private fun line(): LinearLayout {
    val line = LinearLayout(context)
    line.gravity = Gravity.CENTER_VERTICAL
    addView(line, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
    return line
  }

  /** Puts the color itself in front of its numbers. */
  fun lead(view: View, place: LayoutParams) = first.addView(view, 0, place)

  private fun box(name: String, type: Int, longest: Int): EditText {
    val box = EditText(context)
    box.textSize = 15f
    box.setTextColor(Look.color(context, R.color.text))
    box.gravity = Gravity.CENTER
    box.isSingleLine = true
    box.setPadding(0, Look.px(context, 3f), 0, Look.px(context, 3f))
    box.background =
      Look.shape(
        context = context,
        fill = Look.color(context, R.color.bg),
        edge = Look.color(context, R.color.line),
      )
    box.setSelectAllOnFocus(true)
    box.imeOptions = EditorInfo.IME_ACTION_DONE or EditorInfo.IME_FLAG_NO_EXTRACT_UI
    box.contentDescription = name
    box.inputType = type
    box.filters = arrayOf(InputFilter.LengthFilter(longest))
    return box
  }

  /** Hears what's typed in it. */
  private fun listen(box: EditText) {
    box.addTextChangedListener(Heard(box))
    box.setOnFocusChangeListener { _, hasFocus -> if (!hasFocus) show() } // tidies a half-typed one
    box.setOnEditorActionListener { _, _, event ->
      // The keyboard's own Done, which covers the button
      val isPress = event == null || event.action == KeyEvent.ACTION_DOWN
      if (isPress && read(box) != null) done()
      true
    }
  }

  private fun add(to: LinearLayout, name: CharSequence, box: EditText, share: Float) {
    val label = Look.text(context = context, words = "$name", size = 12f, color = R.color.soft)
    label.gravity = Gravity.CENTER
    val one = Look.column(context)
    one.addView(label, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
    one.addView(box, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
    val place = LayoutParams(0, LayoutParams.WRAP_CONTENT, share)
    val isStart = isTwo && name == parts[0].contentDescription
    place.leftMargin = if (isStart) 0 else Look.px(context, 8f)
    to.addView(one, place)
  }

  /** Gives the color that's in a box, or in the three, or nothing when it's none yet. */
  private fun read(box: EditText): Int? {
    if (box === code) return Shade.of("${box.text}")
    val its = parts.mapNotNull { part -> "${part.text}".toIntOrNull()?.takeIf { it in 0..255 } }
    if (its.size < parts.size) return null
    val (red, green, blue) = its
    return Color.rgb(red, green, blue)
  }

  private inner class Heard(private val box: EditText) : TextWatcher {
    override fun beforeTextChanged(s: CharSequence, start: Int, count: Int, after: Int) {
      // only what it is after that counts
    }

    override fun onTextChanged(s: CharSequence, start: Int, before: Int, count: Int) {
      // the same
    }

    override fun afterTextChanged(s: Editable) {
      if (isFilling) return
      val color = read(box)
      box.setTextColor(Look.color(context, if (color == null) R.color.warn else R.color.text))
      if (color != null) pick(color)
    }
  }

  /** Shows the picked color's, but in the box you type in. */
  fun show() {
    val now = shade.color
    val words = listOf(Color.red(now), Color.green(now), Color.blue(now)).map(Int::toString)
    isFilling = true
    for ((box, text) in all.zip(words + Ink.hex(now))) {
      if (!box.hasFocus()) {
        box.setText(text)
        box.setTextColor(Look.color(context, R.color.text))
      }
    }
    isFilling = false
  }

  /** Lets go of the box you type in, so it shows the picked color too. The keyboard stays. */
  fun leave() {
    all.find { it.hasFocus() }?.clearFocus()
  }

  /** Lets go of the box you type in, and puts the keyboard away. */
  fun close() {
    leave()
    context.getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(windowToken, 0)
  }

  private companion object {
    /** The largest text that has room for all of it on one line. */
    const val ONE_LINE = 1.3f

    const val CODE =
      InputType.TYPE_CLASS_TEXT or
        InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS or
        InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS or
        InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
  }
}
