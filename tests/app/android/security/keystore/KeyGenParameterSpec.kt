package android.security.keystore

import java.security.spec.AlgorithmParameterSpec

/** What a key of the device's own storage has to be: its name is all that counts here. */
class KeyGenParameterSpec private constructor(val name: String) : AlgorithmParameterSpec {
  /** Makes one. */
  @Suppress("UnusedParameter") // it has to be made just as Android's is
  class Builder(private val name: String, purposes: Int) {
    /** Says how long it is. */
    fun setKeySize(size: Int): Builder = this

    /** Says how it locks more than one piece. */
    fun setBlockModes(vararg modes: String): Builder = this

    /** Says what fills the last piece. */
    fun setEncryptionPaddings(vararg paddings: String): Builder = this

    /** Makes it. */
    fun build(): KeyGenParameterSpec = KeyGenParameterSpec(name)
  }
}
