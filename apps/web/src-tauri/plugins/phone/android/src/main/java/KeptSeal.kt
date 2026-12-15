package ai.localix.code.phone

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The key that seals the page's kept secrets (an account's refresh token, `crate::kept` on the
 * Rust side): an AES-256 key made in the Android Keystore on first use, used for AES-GCM and never
 * leaving the Keystore, so the file in the app's folder holds text that only this install on this
 * phone opens. A copy of the folder (a backup, another phone, a rooted read) carries nothing usable;
 * clearing the app's data removes the key with it. The sealed text is Base64 of the 12-byte nonce
 * the Keystore chose followed by the ciphertext and its 16-byte tag.
 */
object KeptSeal {
  private const val STORE = "AndroidKeyStore"
  private const val ALIAS = "localix.kept.v1"
  private const val CIPHER = "AES/GCM/NoPadding"
  private const val NONCE = 12
  private const val TAG_BITS = 128

  /** `plain` sealed by the app's key. */
  fun seal(plain: String): String {
    val cipher = Cipher.getInstance(CIPHER)
    cipher.init(Cipher.ENCRYPT_MODE, key())
    val sealed = cipher.iv + cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
    return Base64.encodeToString(sealed, Base64.NO_WRAP)
  }

  /** A text `seal` gave, opened; throws when it was not sealed by this phone's key or was changed. */
  fun open(sealed: String): String {
    val bytes = Base64.decode(sealed, Base64.NO_WRAP)
    require(bytes.size > NONCE) { "not a sealed text" }
    val cipher = Cipher.getInstance(CIPHER)
    cipher.init(Cipher.DECRYPT_MODE, existing() ?: error("no key on this phone"),
      GCMParameterSpec(TAG_BITS, bytes, 0, NONCE))
    return String(cipher.doFinal(bytes, NONCE, bytes.size - NONCE), Charsets.UTF_8)
  }

  /** The app's key, made the first time it is needed. */
  @Synchronized
  private fun key(): SecretKey = existing() ?: made()

  private fun existing(): SecretKey? {
    val store = KeyStore.getInstance(STORE).apply { load(null) }
    return (store.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.secretKey
  }

  private fun made(): SecretKey {
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE)
    val spec = KeyGenParameterSpec.Builder(ALIAS,
      KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
      // The Keystore picks each nonce, so none is ever used twice by the app's own choice.
      .setRandomizedEncryptionRequired(true)
      .build()
    generator.init(spec)
    return generator.generateKey()
  }
}
