package com.asuna.nexus.taller

import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.biometric.BiometricManager.Authenticators
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : FragmentActivity() {
    private val estado: Estado by viewModels()
    private val arranque by lazy { Arranque(this) }
    private var seguro = false
    private var salio = 0L

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // El código y las respuestas no salen en la vista de apps recientes.
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false) else window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
        // En modo seguro no se toca nada de la app normal: puede ser justo lo que está fallando.
        seguro = arranque.roto
        if (seguro) return modoSeguro()
        arranque.empieza()
        enableEdgeToEdge()
        setContent { App(estado, ::pedirHuella) }
        lifecycleScope.launch { delay(8_000); arranque.bien() }
    }

    override fun onStart() {
        super.onStart()
        ponerAvisos(true)
        if (seguro) return
        if (salio > 0 && SystemClock.elapsedRealtime() - salio > 60_000) estado.bloquear()
        estado.conectar()
    }

    override fun onStop() {
        super.onStop()
        ponerAvisos(false)
        if (seguro) return
        arranque.bien()
        salio = SystemClock.elapsedRealtime()
        if (isChangingConfigurations) return
        estado.pausarVoz()
        estado.desconectar()
        estado.instalarAlSalir()
    }

    /** Con la app a la vista, Android puede pedir confirmar una actualización o avisar de que falló. */
    private fun ponerAvisos(visible: Boolean) {
        Actualizador.alConfirmar = if (visible) { i -> runCatching { startActivity(i) } } else null
        Actualizador.alFallar = if (visible) { t -> runOnUiThread { if (seguro) mensaje?.text = t else estado.aviso = t } } else null
    }

    private fun pedirHuella() {
        val puede = (if (Build.VERSION.SDK_INT >= 30) Authenticators.BIOMETRIC_STRONG else Authenticators.BIOMETRIC_WEAK) or Authenticators.DEVICE_CREDENTIAL
        if (androidx.biometric.BiometricManager.from(this).canAuthenticate(puede) != androidx.biometric.BiometricManager.BIOMETRIC_SUCCESS)
            return estado.olvidar("Activa la huella o el bloqueo de pantalla del teléfono para usar el taller.")
        BiometricPrompt(this, ContextCompat.getMainExecutor(this), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = estado.desbloquear()
        }).authenticate(BiometricPrompt.PromptInfo.Builder().setTitle("Taller de Asuna").setSubtitle("Pon tu huella para entrar").setAllowedAuthenticators(puede).build())
    }

    // ── Modo seguro: si una versión nueva se cierra sola al abrir, desde aquí se baja la siguiente ──

    private var mensaje: TextView? = null

    private fun modoSeguro() {
        val dp = resources.displayMetrics.density
        val dice = TextView(this).apply { text = "La app se cerró varias veces al abrir. Busca un arreglo o intenta abrirla otra vez."; textSize = 17f; setTextColor(Color.WHITE); gravity = Gravity.CENTER; setPadding(0, 0, 0, (24 * dp).toInt()) }
        mensaje = dice
        val buscar = Button(this).apply { text = "Buscar arreglo" }
        buscar.setOnClickListener {
            buscar.isEnabled = false
            dice.text = "Buscando…"
            lifecycleScope.launch {
                dice.text = try {
                    withContext(Dispatchers.IO) {
                        val a = Actualizador(applicationContext, Api())
                        val v = a.buscar()
                        when {
                            v == null -> "Todavía no hay una versión más nueva."
                            !a.puedeInstalar -> { startActivity(a.pedirPermiso()); "Activa «Permitir de esta fuente» y toca Buscar arreglo otra vez." }
                            else -> { a.bajar(v) {}; a.instalar(); "Instalando la versión ${v.nombre}…" }
                        }
                    }
                } catch (e: Exception) { "No se pudo: revisa tu internet e intenta otra vez." }
                buscar.isEnabled = true
            }
        }
        val abrir = Button(this).apply { text = "Intentar abrir otra vez"; setOnClickListener { arranque.bien(); recreate() } }
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setBackgroundColor(Color.rgb(20, 14, 30))
            (28 * dp).toInt().let { setPadding(it, it, it, it) }
            addView(dice); addView(buscar); addView(abrir)
        })
    }
}
