package app.windm.desktop

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * WinDM's small secrets on Android (a download's browser cookies, the proxy login): AES-256-GCM with a key that
 * lives in the Android Keystore and never leaves it, so the files in the app's folder are useless when copied off
 * the device. The Android counterpart of Windows DPAPI in `secure.rs`.
 *
 * Output: 12-byte IV, then the ciphertext with its 16-byte tag. Called from Rust through [MainActivity.protect] /
 * [MainActivity.unprotect].
 */
object SecureStore {
  private const val ALIAS = "windm_secrets_v1"
  private const val TRANSFORMATION = "AES/GCM/NoPadding"
  private const val IV_BYTES = 12
  private const val TAG_BITS = 128

  @Synchronized
  private fun key(): SecretKey {
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (ks.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
    val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    gen.init(
      KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build()
    )
    return gen.generateKey()
  }

  fun encrypt(data: ByteArray): ByteArray? = try {
    val cipher = Cipher.getInstance(TRANSFORMATION)
    cipher.init(Cipher.ENCRYPT_MODE, key())
    val iv = cipher.iv
    if (iv.size != IV_BYTES) null else iv + cipher.doFinal(data)
  } catch (_: Exception) {
    null
  }

  fun decrypt(blob: ByteArray): ByteArray? = try {
    if (blob.size < IV_BYTES + TAG_BITS / 8) {
      null
    } else {
      val cipher = Cipher.getInstance(TRANSFORMATION)
      cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(TAG_BITS, blob, 0, IV_BYTES))
      cipher.doFinal(blob, IV_BYTES, blob.size - IV_BYTES)
    }
  } catch (_: Exception) {
    null
  }
}
