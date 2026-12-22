package com.asuna.nexus.admin.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID

/** Error de la API con su código HTTP y el mensaje (en español) que manda el servidor. */
class ErrorApi(val codigo: Int, mensaje: String) : IOException(mensaje)

/**
 * Cliente de la API de administración de Asuna Nexus.
 * Sin librerías extra: HttpURLConnection + org.json (vienen en Android) → APK más chico.
 * El token de acceso dura pocos minutos y vive solo en memoria. Si vence, se renueva con el token
 * de renovación (que la Bóveda guarda cifrado con la huella).
 */
class Api(private val base: String, private var renovacion: String?, private val alRotar: (String) -> Unit) {
    @Volatile private var token: String? = null
    private val candado = Mutex()

    companion object {
        fun normalizar(url: String): String {
            val u = url.trim().trimEnd('/')
            require(u.startsWith("https://")) { "La dirección debe empezar con https://" }
            return u
        }

        /** Primer ingreso con la clave: devuelve la Api lista y el token de renovación para guardar. */
        suspend fun entrar(base: String, clave: String, dispositivo: String): Pair<Api, String> {
            val r = pedirCrudo(base, "POST", "/v1/sesion", null, JSONObject().put("clave", clave).put("dispositivo", dispositivo))
            val ren = r.getString("renovacion")
            val api = Api(base, ren) { }
            api.token = r.getString("token")
            return api to ren
        }

        private suspend fun pedirCrudo(base: String, metodo: String, ruta: String, token: String?, cuerpo: JSONObject?, extra: Map<String, String> = emptyMap()): JSONObject =
            withContext(Dispatchers.IO) {
                val c = (URL(base + ruta).openConnection() as HttpURLConnection).apply {
                    requestMethod = if (metodo == "PATCH") "POST" else metodo
                    if (metodo == "PATCH") setRequestProperty("X-HTTP-Method-Override", "PATCH")
                    connectTimeout = 10_000
                    readTimeout = 30_000
                    setRequestProperty("Accept", "application/json")
                    token?.let { setRequestProperty("Authorization", "Bearer $it") }
                    extra.forEach { (k, v) -> setRequestProperty(k, v) }
                }
                try {
                    if (cuerpo != null) {
                        c.doOutput = true
                        c.setRequestProperty("Content-Type", "application/json")
                        c.outputStream.use { it.write(cuerpo.toString().toByteArray()) }
                    }
                    val codigo = c.responseCode
                    val texto = (if (codigo in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use(BufferedReader::readText) ?: "{}"
                    val json = if (texto.trimStart().startsWith("[")) JSONObject().put("lista", JSONArray(texto)) else JSONObject(texto.ifBlank { "{}" })
                    if (codigo !in 200..299) throw ErrorApi(codigo, json.optString("error", "Error $codigo"))
                    json
                } finally {
                    c.disconnect()
                }
            }
    }

    /** Pide un token nuevo usando el de renovación. Si el servidor lo revocó, hay que volver a entrar. */
    private suspend fun renovar() {
        val ren = renovacion ?: throw ErrorApi(401, "Entra con la clave")
        val r = pedirCrudo(base, "POST", "/v1/sesion/renovar", null, JSONObject().put("renovacion", ren))
        token = r.getString("token")
        renovacion = r.getString("renovacion")
        alRotar(renovacion!!)
    }

    suspend fun pedir(metodo: String, ruta: String, cuerpo: JSONObject? = null, extra: Map<String, String> = emptyMap()): JSONObject {
        if (token == null) candado.withLock { if (token == null) renovar() }
        val idem = if (metodo != "GET") mapOf("Idempotency-Key" to UUID.randomUUID().toString()) else emptyMap()
        val usado = token
        return try {
            pedirCrudo(base, metodo, ruta, usado, cuerpo, extra + idem)
        } catch (e: ErrorApi) {
            if (e.codigo != 401) throw e
            // Si otra petición ya lo renovó mientras esperaba, se usa ese: renovar de más agota el límite del servidor.
            candado.withLock { if (token == null || token == usado) { token = null; renovar() } }
            pedirCrudo(base, metodo, ruta, token, cuerpo, extra + idem)
        }
    }

    fun cerrar() { token = null }

    /**
     * Eventos en vivo (SSE). Lee línea por línea sin guardar nada viejo: solo entrega cada evento.
     * Se corta solo cuando la corrutina se cancela (al salir de la pantalla o cerrar la app).
     */
    suspend fun escucharEventos(alEvento: (String, JSONObject) -> Unit) = withContext(Dispatchers.IO) {
        if (token == null) candado.withLock { if (token == null) renovar() }
        val c = (URL("$base/v1/eventos").openConnection() as HttpURLConnection).apply {
            connectTimeout = 10_000
            readTimeout = 60_000
            setRequestProperty("Accept", "text/event-stream")
            setRequestProperty("Authorization", "Bearer $token")
        }
        try {
            if (c.responseCode == 401) { token = null; throw ErrorApi(401, "Sesión vencida") }
            if (c.responseCode != 200) throw ErrorApi(c.responseCode, "No se pudo abrir el canal en vivo")
            c.inputStream.bufferedReader().use { lector ->
                var evento = "message"
                while (true) {
                    currentCoroutineContext().ensureActive()
                    val linea = lector.readLine() ?: break
                    when {
                        linea.startsWith("event: ") -> evento = linea.substring(7)
                        linea.startsWith("data: ") -> runCatching { JSONObject(linea.substring(6)) }.getOrNull()?.let { alEvento(evento, it) }
                        linea.isEmpty() -> evento = "message"
                    }
                }
            }
        } finally {
            c.disconnect()
        }
    }
}
