package android.security.keystore

import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.security.InvalidParameterException
import java.security.Key
import java.security.KeyStoreException
import java.security.KeyStoreSpi
import java.security.Provider
import java.security.SecureRandom
import java.security.cert.Certificate
import java.security.spec.AlgorithmParameterSpec
import java.util.Collections
import java.util.Date
import java.util.Enumeration
import javax.crypto.KeyGeneratorSpi
import javax.crypto.SecretKey
import javax.crypto.spec.SecretKeySpec

/** The device's own secure storage, in memory. */
@Suppress("Deprecation") // the newer way needs a class that Android's own Java hasn't
class Keys : Provider("AndroidKeyStore", 1.0, "keys in memory") {
  init {
    put("KeyStore.AndroidKeyStore", Store::class.java.name)
    put("KeyGenerator.AES", Maker::class.java.name)
  }

  /** Makes a key, and keeps it. */
  class Maker : KeyGeneratorSpi() {
    private var name = ""

    override fun engineInit(random: SecureRandom) {
      throw InvalidParameterException("a key here needs a name")
    }

    override fun engineInit(size: Int, random: SecureRandom) {
      engineInit(random)
    }

    override fun engineInit(its: AlgorithmParameterSpec, random: SecureRandom) {
      name = (its as KeyGenParameterSpec).name
    }

    override fun engineGenerateKey(): SecretKey =
      SecretKeySpec(ByteArray(32).also(SecureRandom()::nextBytes), "AES").also { all[name] = it }
  }

  /** Where they are. Only what the app asks for is there. */
  class Store : KeyStoreSpi() {
    override fun engineGetKey(name: String, password: CharArray?): Key? {
      refusal?.let { throw it }
      return all[name]
    }

    override fun engineDeleteEntry(name: String) {
      if (isBroken) throw KeyStoreException("the storage is broken")
      all.remove(name)
    }

    override fun engineLoad(from: InputStream?, password: CharArray?) {
      // they're there already
      if (isUnreadable) throw IOException("the storage can't be opened")
    }

    override fun engineAliases(): Enumeration<String> = Collections.enumeration(all.keys)

    override fun engineContainsAlias(name: String): Boolean = name in all

    override fun engineSize(): Int = all.size

    override fun engineIsKeyEntry(name: String): Boolean = name in all

    override fun engineIsCertificateEntry(name: String): Boolean = false

    override fun engineGetCertificateChain(name: String): Array<Certificate>? = null

    override fun engineGetCertificate(name: String): Certificate? = null

    override fun engineGetCertificateAlias(its: Certificate): String? = null

    override fun engineGetCreationDate(name: String): Date? = null

    override fun engineSetKeyEntry(
      name: String,
      key: Key,
      password: CharArray?,
      chain: Array<Certificate>?,
    ): Unit = no()

    override fun engineSetKeyEntry(name: String, key: ByteArray, chain: Array<Certificate>?): Unit =
      no()

    override fun engineSetCertificateEntry(name: String, its: Certificate): Unit = no()

    override fun engineStore(to: OutputStream?, password: CharArray?): Unit = no()

    private fun no(): Nothing = throw KeyStoreException("nothing is put here from outside")
  }

  /** What's in it. */
  companion object {
    private val all = mutableMapOf<String, Key>()

    /** Whether nothing can be taken out of it. */
    @Volatile var isBroken: Boolean = false

    /** Whether it can't be opened at all. */
    @Volatile var isUnreadable: Boolean = false

    /** What it throws in place of giving a key, or nothing. */
    @Volatile var refusal: Exception? = null
  }
}
