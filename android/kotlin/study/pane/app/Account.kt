package study.pane.app

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import androidx.core.content.edit
import androidx.core.net.toUri
import java.io.IOException
import java.net.HttpURLConnection
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Signing in to OneDrive.
 *
 * Microsoft's own page opens in the browser, and comes back to the app with a code that only this
 * app can use. What it's traded for is kept locked with a key that never leaves this device's own
 * secure storage.
 */
internal object Account {
  /**
   * The app's name at Microsoft, where it's registered for free.
   *
   * It's not a secret: every app that signs in shows its own.
   */
  private const val ID = "4207a0e2-a0a3-4e2b-8bf5-628398b72dfc"
  private const val BACK = "msal$ID://auth"
  private const val MAY = "Files.ReadWrite offline_access"
  private const val LOGIN = "https://login.microsoftonline.com/consumers/oauth2/v2.0"

  /** What's said when the sign-in is over. */
  const val AGAIN: String = "Microsoft needs you to sign in again"

  private const val STORE = "AndroidKeyStore"
  private const val KEY = "onedrive"
  private const val TOKEN = "token"
  private const val GAVE = "gave"
  private const val STATE = "state"
  private const val PROOF = "proof"
  private const val CODE = "code"
  private const val REFRESH = "refresh_token"
  private const val LOCK = "AES/GCM/NoPadding"
  private const val TAG_BITS = 128
  private const val PLAIN = Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP

  /** How long a pass is good when Microsoft doesn't say, and how long before that it's renewed. */
  private const val HOUR = 3600L
  private const val EARLY = 300L

  /** Lets the app in for about an hour. It's kept in memory only. */
  private var pass: String? = null
  private var until = 0L

  private fun saved(context: Context): SharedPreferences =
    context.getSharedPreferences(KEY, Context.MODE_PRIVATE)

  /**
   * Says whether you're signed in, and to all the app asks for now.
   *
   * Until 2026.12.23 it was only reading.
   */
  fun signedIn(context: Context): Boolean =
    saved(context).run { contains(TOKEN) && getString(GAVE, "") == MAY }

  /** Gives Microsoft's page to sign in on. */
  fun signIn(context: Context): Uri {
    val state = random()
    val proof = random()
    // the app may be closed while the browser is in front
    saved(context).edit(commit = true) {
      putString(STATE, state)
      putString(PROOF, proof)
    }
    val hash = MessageDigest.getInstance("SHA-256").digest(proof.toByteArray(Charsets.US_ASCII))
    return "${Drive.server(context, LOGIN)}/authorize"
      .toUri()
      .buildUpon()
      .appendQueryParameter("client_id", ID)
      .appendQueryParameter("response_type", CODE)
      .appendQueryParameter("redirect_uri", BACK)
      .appendQueryParameter("response_mode", "query")
      .appendQueryParameter("scope", MAY)
      .appendQueryParameter(STATE, state)
      .appendQueryParameter("code_challenge", Base64.encodeToString(hash, PLAIN))
      .appendQueryParameter("code_challenge_method", "S256")
      .appendQueryParameter("prompt", "select_account")
      .build()
  }

  /**
   * Says whether this is the answer to the last signIn().
   *
   * Any app can send one, so one that wasn't asked for is ignored.
   */
  fun answers(context: Context, uri: Uri?): Boolean {
    val state = saved(context).getString(STATE, null)
    if (uri == null || state == null) return false
    val isOurs = uri.isHierarchical && uri.toString().startsWith(BACK)
    return isOurs && uri.getQueryParameter(STATE) == state
  }

  /** Finishes signing in with the answer. */
  @Synchronized
  fun finish(context: Context, uri: Uri) {
    if (!answers(context, uri)) return
    val proof = saved(context).getString(PROOF, null).orEmpty()
    saved(context).edit(commit = true) {
      remove(STATE)
      remove(PROOF)
    } // it's good once
    val code = uri.getQueryParameter(CODE)
    if (code == null) {
      val no = uri.getQueryParameter("error")
      val why = Microsoft.first(words = uri.getQueryParameter("error_description"), or = no)
      throw Drive.Trouble(
        if (no == "access_denied") {
          "You didn't let the app in, so nothing changed."
        } else {
          "Microsoft didn't sign you in: $why"
        },
      )
    }
    trade(
      context,
      "grant_type" to "authorization_code",
      CODE to code,
      "redirect_uri" to BACK,
      "code_verifier" to proof,
    )
  }

  /** Forgets the sign-in on this device. */
  @Synchronized
  fun signOut(context: Context) {
    pass = null
    saved(context).edit(commit = true) {
      for (key in listOf(TOKEN, GAVE, STATE, PROOF)) remove(key)
    }
    try {
      keys().deleteEntry(KEY)
    } catch (e: GeneralSecurityException) {
      Log.i("pane", "nothing is locked with the key anymore", e)
    } catch (e: IOException) {
      Log.i("pane", "nothing is locked with the key anymore", e)
    }
  }

  /** Trades a code, or the token from last time, for a new pass. */
  private fun trade(context: Context, vararg with: Pair<String, String>) {
    val asks = listOf("client_id" to ID, "scope" to MAY) + with
    val answer =
      Microsoft.ask(
        context,
        null,
        Microsoft.Question(
          how = "POST",
          address = "${Drive.server(context, LOGIN)}/token",
          type = "application/x-www-form-urlencoded",
          body =
            asks
              .joinToString("&") { (name, value) -> "$name=${Uri.encode(value)}" }
              .toByteArray(Charsets.US_ASCII),
        ),
      )
    if (answer.status != HttpURLConnection.HTTP_OK) throw refused(context, answer)
    keep(context, answer.body.optString(REFRESH))
    val good = answer.body.optLong("expires_in", HOUR) - EARLY
    val new = answer.body.optString("access_token")
    pass = new
    until = System.currentTimeMillis() + good * 1000
    if (new.isEmpty() || !signedIn(context)) {
      throw Drive.Trouble("Microsoft's answer had no sign-in in it.")
    }
  }

  private fun refused(context: Context, answer: Microsoft.Answer): Drive.Trouble {
    val status = answer.status
    if (status == Drive.BUSY || status >= HttpURLConnection.HTTP_INTERNAL_ERROR) {
      return Drive.Trouble("Microsoft's sign-in is busy. Try again in a few minutes.")
    }
    val error = answer.body.optString("error")
    val isOver = error in listOf("invalid_grant", "interaction_required", "consent_required")
    if (isOver) signOut(context)
    val why = Microsoft.first(words = answer.body.optString("error_description"), or = error)
    return Drive.Trouble((if (isOver) AGAIN else "Microsoft didn't sign you in") + ": $why")
  }

  private fun keep(context: Context, token: String) {
    if (token.isEmpty()) return
    val locked =
      try {
        lock(token)
      } catch (e: GeneralSecurityException) {
        val why = "This device couldn't keep the sign-in safe, so it wasn't kept"
        throw IOException("$why (${e.message.orEmpty()}).", e)
      }
    saved(context).edit(commit = true) {
      putString(TOKEN, locked)
      putString(GAVE, MAY)
    }
  }

  /** Gives the pass, if there is one that's good now. It asks nobody. */
  @Synchronized fun now(): String? = pass.takeIf { System.currentTimeMillis() < until }

  /** Gives the pass to send. Tell it which one was refused, to get another. */
  @Synchronized
  fun pass(context: Context, refused: String?): String {
    now()
      ?.takeIf { it != refused }
      ?.let {
        return it
      }
    val locked = saved(context).getString(TOKEN, null) ?: throw Drive.Trouble("Sign in first.")
    val token = unlock(locked)
    if (token == null) {
      signOut(context)
      throw Drive.Trouble("$AGAIN: the sign-in kept on this device can't be read anymore.")
    }
    trade(context, "grant_type" to REFRESH, REFRESH to token)
    return pass.orEmpty()
  }

  private fun random(): String {
    val bytes = ByteArray(32)
    SecureRandom().nextBytes(bytes)
    return Base64.encodeToString(bytes, PLAIN)
  }

  private fun keys(): KeyStore = KeyStore.getInstance(STORE).apply { load(null) }

  private fun key(): SecretKey {
    val has = keys().getKey(KEY, null)
    if (has != null) return has as SecretKey
    val purposes = KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
    val maker = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE)
    maker.init(
      KeyGenParameterSpec.Builder(KEY, purposes)
        .setKeySize(256)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .build(),
    )
    return maker.generateKey()
  }

  private fun lock(token: String): String {
    val cipher = Cipher.getInstance(LOCK)
    cipher.init(Cipher.ENCRYPT_MODE, key())
    val parts = listOf(cipher.iv, cipher.doFinal(token.toByteArray()))
    return parts.joinToString(" ") { Base64.encodeToString(it, Base64.NO_WRAP) }
  }

  /** Gives the token, or nothing when it can't be read anymore. */
  private fun unlock(locked: String): String? {
    val wrong =
      try {
        val start = Base64.decode(locked.substringBefore(' '), Base64.DEFAULT)
        val words = Base64.decode(locked.substringAfter(' '), Base64.DEFAULT)
        val cipher = Cipher.getInstance(LOCK)
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(TAG_BITS, start))
        return cipher.doFinal(words).decodeToString()
      } catch (e: GeneralSecurityException) {
        e
      } catch (e: IllegalArgumentException) {
        e
      } catch (e: IllegalStateException) {
        e
      }
    Log.w("pane", "the sign-in can't be read", wrong)
    return null
  }
}
