package com.asuna.nexus.taller

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Guarda el permiso de este teléfono, cifrado con una llave del chip seguro. La clave del taller y la cuenta de Claude nunca se guardan. */
class Boveda(contexto: Context) {
    private val prefs = contexto.getSharedPreferences("boveda", Context.MODE_PRIVATE)
    private val alias = "asuna_taller"

    val tieneSesion: Boolean get() = prefs.contains("dato")

    private fun llave(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(alias, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return gen.generateKey()
    }

    fun guardar(token: String) {
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, llave()) }
        val dato = c.doFinal(token.toByteArray())
        prefs.edit()
            .putString("iv", Base64.encodeToString(c.iv, Base64.NO_WRAP))
            .putString("dato", Base64.encodeToString(dato, Base64.NO_WRAP))
            .apply()
    }

    fun leer(): String? {
        val iv = prefs.getString("iv", null) ?: return null
        val dato = prefs.getString("dato", null) ?: return null
        return runCatching {
            val c = Cipher.getInstance("AES/GCM/NoPadding")
            c.init(Cipher.DECRYPT_MODE, llave(), GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)))
            String(c.doFinal(Base64.decode(dato, Base64.NO_WRAP)))
        }.getOrNull()
    }

    fun borrar() = prefs.edit().clear().apply()
}
