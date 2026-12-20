package com.asuna.nexus.admin

import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.MotionEvent
import android.view.WindowManager
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.asuna.nexus.admin.data.EstadoApp
import com.asuna.nexus.admin.ui.AppNexus

/**
 * Pantalla única de la app. Seguridad:
 * - FLAG_SECURE: no se pueden hacer capturas ni se ve el contenido en "recientes".
 * - Al volver del fondo o tras 5 minutos sin tocar la pantalla, se bloquea y pide la huella.
 */
class MainActivity : FragmentActivity() {
    private val estado: EstadoApp by viewModels()
    private var ultimoToque = SystemClock.elapsedRealtime()
    private val inactividadMs = 5 * 60_000L

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
        enableEdgeToEdge()
        setContent { AppNexus(estado, alPedirHuella = ::pedirHuella) }
    }

    override fun dispatchTouchEvent(ev: MotionEvent?): Boolean {
        val ahora = SystemClock.elapsedRealtime()
        if (ahora - ultimoToque > inactividadMs) estado.bloquear()
        ultimoToque = ahora
        return super.dispatchTouchEvent(ev)
    }

    override fun onStop() {
        super.onStop()
        // En segundo plano no se mantiene ninguna conexión con el servidor.
        if (!isChangingConfigurations) estado.bloquear()
    }

    private fun autenticadores(): Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) BIOMETRIC_STRONG or DEVICE_CREDENTIAL else BIOMETRIC_WEAK or DEVICE_CREDENTIAL

    private fun pedirHuella() {
        val tipos = autenticadores()
        if (BiometricManager.from(this).canAuthenticate(tipos) != BiometricManager.BIOMETRIC_SUCCESS) {
            // Teléfono sin huella ni bloqueo: por seguridad se pide la clave del panel otra vez.
            estado.salir("Activa la huella o el bloqueo de pantalla para guardar la sesión.")
            return
        }
        val prompt = BiometricPrompt(this, ContextCompat.getMainExecutor(this), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                ultimoToque = SystemClock.elapsedRealtime()
                estado.desbloquear()
            }
        })
        prompt.authenticate(
            BiometricPrompt.PromptInfo.Builder()
                .setTitle("Asuna Nexus")
                .setSubtitle("Pon tu huella para entrar")
                .setAllowedAuthenticators(tipos)
                .build()
        )
    }
}
