package com.asuna.nexus.admin.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Bóveda: guarda la dirección del servidor y el token de renovación, cifrado con una llave AES-256
 * del Android Keystore (la llave no sale del chip seguro, así que copiar el archivo no sirve de nada).
 * La entrada a la app se protege aparte con la huella (BiometricPrompt) y el bloqueo por inactividad.
 *
 * Por qué la llave no exige huella en cada uso: el servidor cambia el token de renovación cada vez que
 * se usa (rotación), y hay que poder guardarlo de nuevo sin pedir la huella cada 15 minutos.
 * No se guarda la clave del panel, ni claves SSH, ni credenciales del bot.
 */
class Boveda(contexto: Context) {
    private val prefs = contexto.getSharedPreferences("boveda", Context.MODE_PRIVATE)
    private val alias = "asuna_nexus_boveda"

    val servidor: String? get() = prefs.getString("servidor", null)
    val tieneSesion: Boolean get() = prefs.contains("dato") && servidor != null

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

    fun guardar(servidor: String, renovacion: String) {
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, llave()) }
        val dato = c.doFinal(renovacion.toByteArray())
        prefs.edit()
            .putString("servidor", servidor)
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

    fun borrar() {
        prefs.edit().clear().apply()
        runCatching { KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry(alias) }
    }
}
