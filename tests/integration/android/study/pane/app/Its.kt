package study.pane.app

import java.lang.reflect.Method

/** What a part of the app keeps to itself, for the tests that put it in a state of their own. */
internal class Its(private val of: Any) {
  private val kinds = generateSequence<Class<*>>(of.javaClass) { it.superclass }

  /** Calls one of its own functions: the one whose parameters have the types of what's given. */
  fun call(name: String, vararg with: Any?): Any? =
    function(name, given = with).apply { isAccessible = true }.invoke(of, *with)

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

  /**
   * Gives the one function of this name that takes what's given.
   *
   * A class's own hides the one it overrides, also by the bridge that the compiler makes where the
   * two don't have the same types. What the compiler makes is never the one.
   */
  private fun function(name: String, given: Array<out Any?>): Method {
    val named =
      kinds
        .flatMap { kind ->
          kind.declaredMethods.filter { it.name == name }.sortedBy { it.isBridge }
        }
        .distinctBy { it.parameterTypes.toList() }
        .filterNot { it.isBridge || it.isSynthetic }
        .toList()
    val fit = named.filter { takes(wants = it.parameterTypes, given = given) }
    return checkNotNull(fit.singleOrNull()) {
      val types = given.joinToString { it?.run { javaClass.name } ?: "null" }
      if (fit.isEmpty()) {
        "no $name takes ($types). There are: ${listed(named)}"
      } else {
        "more than one $name takes ($types): ${listed(fit)}"
      }
    }
  }

  /** Says whether a function that wants these takes what's given: a primitive one, only its own. */
  private fun takes(wants: Array<Class<*>>, given: Array<out Any?>) =
    wants.size == given.size &&
      wants.zip(given).all { (kind, its) ->
        if (its == null) !kind.isPrimitive else kind.kotlin.javaObjectType.isInstance(its)
      }

  /** Names each function with the types of its parameters. */
  private fun listed(them: List<Method>) =
    them
      .joinToString { one -> "${one.name}(${one.parameterTypes.joinToString { it.name }})" }
      .ifEmpty { "none" }
}
