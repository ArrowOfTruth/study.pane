package study.pane.app

/** What a part of the app keeps to itself, for the tests that put it in a state of their own. */
internal class Its(private val of: Any) {
  private val kinds = generateSequence<Class<*>>(of.javaClass) { it.superclass }

  /** Calls one of its own functions. */
  fun call(name: String, vararg with: Any?): Any? {
    val its =
      kinds
        .flatMap { it.declaredMethods.asSequence() }
        .firstOrNull { it.name == name && takes(wants = it.parameterTypes, given = with) }
    return checkNotNull(its) { "no $name" }.apply { isAccessible = true }.invoke(of, *with)
  }

  /** Calls one of its own functions that gives something. */
  inline fun <reified T : Any> ask(name: String, vararg with: Any?): T =
    checkNotNull(call(name, *with) as? T) { "nothing like that from $name" }

  /** Puts something in one of its own places. */
  fun set(name: String, to: Any?) {
    place(name).set(of, to)
  }

  /** Gives what's in one of its own places, or nothing. */
  fun find(name: String): Any? = place(name).get(of)

  /** Gives what's made the first time it's needed. */
  inline fun <reified T : Any> lazy(name: String): T =
    checkNotNull(get<Lazy<*>>("$name\$delegate").value as? T) { "nothing like that in $name" }

  /** Gives what's in one of its own places. */
  inline fun <reified T : Any> get(name: String): T =
    checkNotNull(find(name) as? T) { "nothing like that in $name" }

  private fun place(name: String) =
    checkNotNull(
        kinds.flatMap { it.declaredFields.asSequence() }.firstOrNull { it.name == name },
      ) {
        "no $name"
      }
      .apply { isAccessible = true }

  /** Says whether a function that wants these takes what's given. */
  private fun takes(wants: Array<Class<*>>, given: Array<out Any?>) =
    wants.size == given.size &&
      wants.zip(given).all { (kind, its) ->
        its == null || kind.isPrimitive || kind.isAssignableFrom(its.javaClass)
      }
}
