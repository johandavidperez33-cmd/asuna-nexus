package com.asuna.nexus.taller

import java.io.BufferedReader
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import org.json.JSONObject

class ErrorApi(val codigo: Int, mensaje: String) : Exception(mensaje)

fun enUrl(s: String): String = URLEncoder.encode(s, "UTF-8").replace("+", "%20")

/** Habla solo con el taller del servidor, siempre por HTTPS. */
class Api(private val base: String = "https://asunabot.com/taller") {
    @Volatile var token: String? = null
    @Volatile private var flujo: HttpURLConnection? = null

    private fun abrir(ruta: String, metodo: String, espera: Int = 45_000): HttpURLConnection = (URL("$base/$ruta").openConnection() as HttpURLConnection).apply {
        requestMethod = metodo
        connectTimeout = 15_000
        readTimeout = espera
        instanceFollowRedirects = false
        token?.let { setRequestProperty("Authorization", "Bearer $it") }
    }

    private fun revisar(c: HttpURLConnection) {
        val codigo = c.responseCode
        if (codigo in 200..299) return
        val texto = c.errorStream?.use { it.bufferedReader().readText() }.orEmpty()
        val aviso = runCatching { JSONObject(texto).getString("error") }.getOrNull()
        throw ErrorApi(codigo, aviso ?: if (codigo >= 500) "El servidor del taller no responde" else "Error $codigo")
    }

    private fun leer(c: HttpURLConnection): JSONObject { revisar(c); return JSONObject(c.inputStream.use { it.bufferedReader().readText() }) }

    fun pedir(ruta: String, cuerpo: JSONObject? = null, espera: Int = 45_000): JSONObject {
        val c = abrir(ruta, if (cuerpo == null) "GET" else "POST", espera)
        try {
            if (cuerpo != null) {
                val b = cuerpo.toString().toByteArray()
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.setFixedLengthStreamingMode(b.size)
                c.outputStream.use { it.write(b) }
            }
            return leer(c)
        } finally { c.disconnect() }
    }

    /** Sube un archivo por partes, sin cargarlo entero en memoria. `seguir` dice si el Owner no lo canceló. */
    fun subir(nombre: String, entrada: InputStream, largo: Long, seguir: () -> Boolean, avance: (Float) -> Unit): JSONObject {
        val c = abrir("adjunto?nombre=${enUrl(nombre)}", "POST", 120_000)
        try {
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/octet-stream")
            c.setFixedLengthStreamingMode(largo)
            c.outputStream.use { copiar(entrada, it::write, largo, seguir, avance) }
            return leer(c)
        } finally { c.disconnect() }
    }

    fun bajar(ruta: String, destino: File, avance: (Float) -> Unit) {
        val c = abrir(ruta, "GET", 60_000)
        try {
            revisar(c)
            destino.outputStream().use { s -> c.inputStream.use { copiar(it, s::write, c.contentLengthLong, { true }, avance) } }
        } finally { c.disconnect() }
    }

    fun traer(ruta: String): ByteArray {
        val c = abrir(ruta, "GET")
        try { revisar(c); return c.inputStream.use { it.readBytes() } } finally { c.disconnect() }
    }

    /** Se queda leyendo hasta que se corte. El servidor da señales cada 20 s: 45 s de silencio es una conexión muerta. */
    fun escuchar(desde: Long, alRecibir: (tipo: String, datos: JSONObject) -> Unit) {
        val c = abrir("eventos?desde=$desde", "GET")
        flujo = c
        try {
            revisar(c)
            c.inputStream.bufferedReader().use { leerFlujo(it, alRecibir) }
        } finally { if (flujo === c) flujo = null; c.disconnect() }
        throw IOException("Conexión cerrada")
    }

    /** Lo que corta la conexión en vivo de este momento, y nunca una que se abra después. */
    fun corte(): () -> Unit { val c = flujo; return { c?.disconnect() } }
}

private fun copiar(de: InputStream, a: (ByteArray, Int, Int) -> Unit, largo: Long, seguir: () -> Boolean, avance: (Float) -> Unit) {
    val b = ByteArray(64 * 1024)
    var hecho = 0L
    while (true) {
        val n = de.read(b)
        if (n < 0) return
        if (!seguir()) throw IOException("Cancelado")
        a(b, 0, n)
        hecho += n
        if (largo > 0) avance((hecho.toFloat() / largo).coerceAtMost(1f))
    }
}

internal fun leerFlujo(entrada: BufferedReader, alRecibir: (String, JSONObject) -> Unit) {
    var tipo = ""
    while (true) {
        val l = entrada.readLine() ?: return
        when {
            l.startsWith("event: ") -> tipo = l.substring(7)
            l.startsWith("data: ") -> alRecibir(tipo, JSONObject(l.substring(6)))
        }
    }
}
