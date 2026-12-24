package com.asuna.nexus.taller

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.util.Locale

private val IDIOMAS = listOf("es-CO", "es-US", "es-ES")
/** Palabras del taller que el dictado suele confundir (Android 13 o más nuevo las tiene en cuenta). */
private val PALABRAS = arrayListOf(
    "Asuna", "Asuna Nexus", "sub-bot", "sub-bots", "Owner", "Baileys", "WhatsApp", "Claude", "comando", "menú", "sticker", "stickers", "plugin", "plugins",
    "skill", "skills", "servidor", "reiniciar", "GitHub", "commit", "TypeScript", "banner", "APK", "Caddy", "ffmpeg", "base de datos", "economía", "waifu", "gacha",
)

/** Qué hacer cuando el reconocedor de voz falla. */
enum class Salida { SEGUIR, REHACER, SIN_RED, OTRO_IDIOMA, PARAR }
fun salidaDe(error: Int): Salida = when (error) {
    SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> Salida.SEGUIR
    SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT, SpeechRecognizer.ERROR_SERVER -> Salida.SIN_RED
    SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED, SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE -> Salida.OTRO_IDIOMA
    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS, SpeechRecognizer.ERROR_TOO_MANY_REQUESTS -> Salida.PARAR
    else -> Salida.REHACER
}

private val RENGLON = Regex("""[ ,.]*\b(?:nueva línea|nuevo renglón|punto y aparte)\b[ ,.]*""", RegexOption.IGNORE_CASE)
/** Pega lo dictado a lo que ya había: espacios, mayúsculas al empezar y "nueva línea" o "punto y aparte" como salto. */
fun juntar(antes: String, nuevo: String): String {
    var r = antes.trimEnd(' ')
    nuevo.trim().split(RENGLON).forEachIndexed { i, parte ->
        if (i > 0) r += "\n"
        if (parte.isBlank()) return@forEachIndexed
        val inicio = r.isEmpty() || r.last() in ".?!\n"
        val p = parte.trim().let { if (inicio) it.replaceFirstChar(Char::uppercase) else it }
        r += if (r.isEmpty() || r.last() == '\n' || p[0] in ",.;:?!") p else " $p"
    }
    return r
}

/**
 * Dicta sin cortarse. El reconocedor de Android se detiene en cada pausa: aquí se vuelve a encender solo hasta que el Owner termine.
 * Usa el mejor reconocedor del teléfono; si falla la red, prueba el que funciona sin internet. Mientras oye, calla la música.
 */
class Dictado(private val ctx: Context, private val avisar: (String) -> Unit) {
    var oyendo by mutableStateOf(false); internal set
    var nivel by mutableFloatStateOf(0f); internal set
    internal var firme by mutableStateOf("")
    private var provisional by mutableStateOf("")
    val texto get() = juntar(firme, provisional)

    private val reloj = Handler(Looper.getMainLooper())
    private val audio = ctx.getSystemService(AudioManager::class.java)
    private val foco = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
        .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()).build()
    private var motor: SpeechRecognizer? = null
    private var ronda = 0
    private var seguido = Build.VERSION.SDK_INT >= 33
    private var sinRed = false
    private var idioma = 0
    private var callado = 0
    private var fallos = 0
    private var ultimaVoz = 0L
    private var alCallar: (() -> Unit)? = null
    private var alTerminar: ((String) -> Unit)? = null

    val permitido get() = ctx.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    /** `alCallar` avisa cuando el Owner ya habló y lleva 2 segundos y medio en silencio (manos libres). */
    fun empezar(alCallar: (() -> Unit)? = null) {
        if (oyendo) return
        val normal = SpeechRecognizer.isRecognitionAvailable(ctx)
        if (!normal && !enTelefono()) return avisar("Este teléfono no tiene dictado. Instala o activa la app de Google.")
        sinRed = !normal
        firme = ""; provisional = ""; nivel = 0f; idioma = 0; callado = 0; fallos = 0
        this.alCallar = alCallar
        oyendo = true
        audio.requestAudioFocus(foco)
        escuchar()
        reloj.postDelayed(vigia, 500)
    }

    /** Espera un momento lo último que se dijo y entrega todo el texto. */
    fun terminar(alTerminar: (String) -> Unit) {
        if (!oyendo || this.alTerminar != null) return
        this.alTerminar = alTerminar
        runCatching { motor?.stopListening() }
        reloj.postDelayed({ if (this.alTerminar === alTerminar) cerrar() }, 1_500)
    }

    /** Apaga el micrófono ya mismo y devuelve lo que alcanzó a oír. */
    fun soltar(): String {
        val t = if (oyendo) texto else ""
        alTerminar = null
        cerrar()
        return t
    }

    private fun cerrar() {
        val fin = alTerminar
        val t = texto
        reloj.removeCallbacksAndMessages(null)
        alTerminar = null; alCallar = null
        soltarMotor()
        if (oyendo) audio.abandonAudioFocusRequest(foco)
        oyendo = false; nivel = 0f; firme = ""; provisional = ""
        fin?.invoke(t)
    }

    private fun soltarMotor() { ronda++; motor?.runCatching { cancel(); destroy() }; motor = null }

    private val vigia = object : Runnable {
        override fun run() {
            val avisoSilencio = alCallar
            if (avisoSilencio != null && alTerminar == null && texto.isNotBlank() && SystemClock.elapsedRealtime() - ultimaVoz > 2_500) avisoSilencio()
            if (oyendo) reloj.postDelayed(this, 250)
        }
    }

    private fun enTelefono() = Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(ctx)

    private fun escuchar() {
        if (!oyendo) return
        val m = motor ?: (if (sinRed && enTelefono() && Build.VERSION.SDK_INT >= 31) SpeechRecognizer.createOnDeviceSpeechRecognizer(ctx) else SpeechRecognizer.createSpeechRecognizer(ctx)).also { motor = it }
        m.setRecognitionListener(Oido(++ronda))
        m.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, IDIOMAS[idioma])
            putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, ctx.packageName)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 5_000)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 5_000)
            if (Build.VERSION.SDK_INT >= 33) {
                putExtra(RecognizerIntent.EXTRA_ENABLE_FORMATTING, RecognizerIntent.FORMATTING_OPTIMIZE_QUALITY)
                putStringArrayListExtra(RecognizerIntent.EXTRA_BIASING_STRINGS, PALABRAS)
                if (seguido) putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS)
            }
        })
    }

    private fun seguir(espera: Long = 0) {
        if (alTerminar != null) return cerrar()
        val r = ronda
        reloj.postDelayed({ if (oyendo && r == ronda) escuchar() }, espera)
    }

    private fun parar(motivo: String) {
        avisar(motivo)
        // Lo que alcanzó a decir no se pierde.
        if (alTerminar == null) alAbortar?.let { a -> val t = texto; cerrar(); a(t) } ?: cerrar() else cerrar()
    }
    /** Recibe lo dictado cuando el micrófono se apaga por un problema. */
    var alAbortar: ((String) -> Unit)? = null

    private inner class Oido(private val mia: Int) : RecognitionListener {
        private fun oir(b: Bundle?) = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
        private fun vale() = mia == ronda && oyendo
        private fun confirmar(t: String) {
            if (t.isNotBlank()) { callado = 0; fallos = 0; ultimaVoz = SystemClock.elapsedRealtime() }
            firme = juntar(firme, t.ifBlank { provisional })
            provisional = ""
        }

        override fun onPartialResults(b: Bundle?) { if (vale()) oir(b).takeIf { it.isNotBlank() }?.let { provisional = it; callado = 0; ultimaVoz = SystemClock.elapsedRealtime() } }
        override fun onSegmentResults(b: Bundle) { if (vale()) confirmar(oir(b)) }
        override fun onEndOfSegmentedSession() { if (vale()) { confirmar(""); seguir() } }
        override fun onResults(b: Bundle?) { if (vale()) { confirmar(oir(b)); seguir() } }
        override fun onRmsChanged(db: Float) { if (vale()) nivel = ((db + 2f) / 12f).coerceIn(0f, 1f) }
        override fun onBeginningOfSpeech() { if (vale()) ultimaVoz = SystemClock.elapsedRealtime() }
        override fun onReadyForSpeech(b: Bundle?) = Unit
        override fun onBufferReceived(b: ByteArray?) = Unit
        override fun onEndOfSpeech() = Unit
        override fun onEvent(t: Int, b: Bundle?) = Unit

        override fun onError(e: Int) {
            if (!vale()) return
            confirmar("")
            if (alTerminar != null) return cerrar()
            when (salidaDe(e)) {
                Salida.SEGUIR -> if (++callado >= 8) parar("Apagué el micrófono porque no oí nada.") else seguir(100)
                Salida.REHACER -> {
                    // Algunos teléfonos no soportan el dictado seguido: se pasa al normal, que se reenciende en cada pausa.
                    seguido = false
                    soltarMotor()
                    if (++fallos > 4) parar("El dictado del teléfono falló. Intenta otra vez.") else seguir(300L * fallos)
                }
                Salida.SIN_RED -> if (!sinRed && enTelefono()) { sinRed = true; soltarMotor(); seguir(100) } else parar("El dictado necesita internet y no respondió.")
                Salida.OTRO_IDIOMA -> if (idioma < IDIOMAS.lastIndex) { idioma++; seguir(100) } else parar("Tu teléfono no tiene el español para dictar. Descárgalo en los ajustes de la app de Google.")
                Salida.PARAR -> parar(if (e == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) "Dale permiso de micrófono al Taller en los ajustes del teléfono." else "Demasiados dictados seguidos. Espera un momento.")
            }
        }
    }
}

private val NO_SE_LEE = Regex("""https?://\S+|[*_#`>|]|[\p{So}\p{Cs}\uFE0F\u200D]""")
/** Lo que se puede oír de una respuesta: sin código, enlaces, símbolos ni emojis. */
fun paraVoz(texto: String, max: Int = 900): String {
    val partes = partes(texto)
    val queda = when {
        partes.any { it is Parte.WhatsApp || it is Parte.Vista } -> "Mira la vista previa en la pantalla."
        partes.any { it is Parte.Codigo } -> "El código está en la pantalla."
        else -> null
    }
    val limpio = partes.filterIsInstance<Parte.Texto>().joinToString(". ") { it.texto }.replace(NO_SE_LEE, " ").replace(Regex("""\s*\n+\s*"""), ". ").replace(Regex("""([.:?!,])[. ]*\. """), "$1 ").replace(Regex(" +"), " ").trim()
    val corto = if (limpio.length <= max) limpio else limpio.take(max).substringBeforeLast(' ') + "… El resto está en la pantalla."
    return if (queda != null && limpio.length <= max) "$corto. $queda".replace("..", ".").removePrefix(". ") else corto
}

/** Lee en voz alta con la voz del teléfono. */
class Voz(private val ctx: Context) {
    var hablando by mutableStateOf(false); internal set
    private var tts: TextToSpeech? = null
    private var listo = false
    private var turno = 0
    private var alTerminar: (() -> Unit)? = null
    private val reloj = Handler(Looper.getMainLooper())

    fun decir(texto: String, alTerminar: () -> Unit = {}) {
        callar()
        if (texto.isBlank()) return alTerminar()
        this.alTerminar = alTerminar
        hablando = true
        val id = "${++turno}"
        if (listo) hablar(texto, id)
        else if (tts == null) tts = TextToSpeech(ctx) { estado -> reloj.post { listo = estado == TextToSpeech.SUCCESS; if (listo) { preparar(); hablar(texto, id) } else { tts = null; fin(id) } } }
    }

    fun callar() { alTerminar = null; turno++; hablando = false; tts?.stop() }
    fun cerrar() { callar(); tts?.shutdown(); tts = null; listo = false }

    private fun preparar() {
        IDIOMAS.firstOrNull { (tts?.setLanguage(Locale.forLanguageTag(it)) ?: -2) >= TextToSpeech.LANG_AVAILABLE }
        tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String?) = Unit
            override fun onDone(id: String?) { reloj.post { fin(id) } }
            @Deprecated("Lo exige Android") override fun onError(id: String?) { reloj.post { fin(id) } }
        })
    }

    private fun hablar(texto: String, id: String) { if (id == "$turno" && tts?.speak(texto, TextToSpeech.QUEUE_FLUSH, null, id) != TextToSpeech.SUCCESS) fin(id) }
    private fun fin(id: String?) { if (id == "$turno") { hablando = false; alTerminar.also { alTerminar = null }?.invoke() } }
}
