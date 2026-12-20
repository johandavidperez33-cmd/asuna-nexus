package com.asuna.nexus.admin.data

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * La app se actualiza sola: mira la última versión publicada en GitHub Releases (etiqueta "app-v<versionCode>"),
 * la baja por HTTPS y abre el instalador de Android. Android solo la acepta si viene firmada con la misma llave.
 */
object Actualizador {
    private const val ULTIMA = "https://raw.githubusercontent.com/johandavidperez33-cmd/asuna-nexus/main/app/version.json"

    data class Version(val codigo: Int, val nombre: String, val url: String, val notas: String)

    suspend fun buscar(actual: Int): Version? = withContext(Dispatchers.IO) {
        runCatching {
            val c = (URL(ULTIMA).openConnection() as HttpURLConnection).apply {
                connectTimeout = 8_000; readTimeout = 10_000
                useCaches = false
            }
            try {
                if (c.responseCode != 200) return@runCatching null
                val j = JSONObject(c.inputStream.bufferedReader().use { it.readText() })
                val codigo = j.optInt("codigo", 0)
                if (codigo <= actual) return@runCatching null
                val url = j.optString("apk")
                if (!url.startsWith("https://raw.githubusercontent.com/johandavidperez33-cmd/asuna-nexus/")) return@runCatching null
                Version(codigo, j.optString("nombre").ifBlank { "v$codigo" }, url, j.optString("notas").take(600))
            } finally { c.disconnect() }
        }.getOrNull()
    }

    /** Baja el APK (sigue las redirecciones de GitHub). `progreso` va de 0 a 1. */
    suspend fun descargar(ctx: Context, url: String, progreso: (Float) -> Unit): File = withContext(Dispatchers.IO) {
        val dir = File(ctx.cacheDir, "actualizacion").apply { mkdirs(); listFiles()?.forEach { it.delete() } }
        val destino = File(dir, "asuna-nexus.apk")
        var enlace = url
        repeat(5) {
            val c = (URL(enlace).openConnection() as HttpURLConnection).apply { instanceFollowRedirects = false; connectTimeout = 10_000; readTimeout = 30_000 }
            try {
                if (c.responseCode in 300..399) { enlace = c.getHeaderField("Location") ?: error("Sin redirección"); return@repeat }
                if (c.responseCode != 200) error("Descarga falló (${c.responseCode})")
                val total = c.contentLengthLong.takeIf { it > 0 } ?: -1L
                c.inputStream.use { ent -> destino.outputStream().use { sal ->
                    val buf = ByteArray(64 * 1024); var leido = 0L
                    while (true) { val n = ent.read(buf); if (n < 0) break; sal.write(buf, 0, n); leido += n; if (total > 0) progreso(leido.toFloat() / total) }
                } }
                return@withContext destino
            } finally { c.disconnect() }
        }
        error("Demasiadas redirecciones")
    }

    /** Abre el instalador. La primera vez Android pide permitir "instalar apps de esta fuente". */
    fun instalar(ctx: Context, apk: File): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.packageManager.canRequestPackageInstalls()) {
            ctx.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.packageName)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return false
        }
        val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".archivos", apk)
        ctx.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
        return true
    }
}
