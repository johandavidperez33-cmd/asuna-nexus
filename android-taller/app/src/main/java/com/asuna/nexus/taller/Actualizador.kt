package com.asuna.nexus.taller

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import org.json.JSONObject

data class Version(val codigo: Int, val nombre: String, val sha256: String, val notas: String)
fun leerVersion(j: JSONObject) = Version(j.getInt("codigo"), j.optString("nombre"), j.getString("sha256").lowercase(), j.optString("notas"))

fun huellaDe(f: File): String {
    val d = MessageDigest.getInstance("SHA-256")
    f.inputStream().use { e -> val b = ByteArray(64 * 1024); while (true) { val n = e.read(b); if (n < 0) break; d.update(b, 0, n) } }
    return d.digest().joinToString("") { "%02x".format(it) }
}

/**
 * Baja la versión nueva del propio servidor, comprueba su huella SHA-256 y la instala. Android además exige que venga
 * firmada con la misma llave: una app falsa no puede reemplazar a esta.
 */
class Actualizador(private val ctx: Context, private val api: Api) {
    private val prefs = ctx.getSharedPreferences("version", Context.MODE_PRIVATE)
    private val archivo = File(ctx.cacheDir, "taller-nuevo.apk")

    /** La versión publicada, si es más nueva que esta. */
    fun buscar(): Version? = leerVersion(api.pedir("version.json")).takeIf { it.codigo > BuildConfig.VERSION_CODE }

    /** Deja el archivo listo y comprobado. Si ya estaba bajado, no lo repite. */
    fun bajar(v: Version, avance: (Float) -> Unit) {
        if (archivo.exists() && huellaDe(archivo) == v.sha256) return
        api.bajar("asuna-taller.apk", archivo, avance)
        if (huellaDe(archivo) != v.sha256) { archivo.delete(); throw IOException("La descarga llegó dañada") }
        prefs.edit().putString("notas", v.notas).apply()
    }

    val puedeInstalar get() = ctx.packageManager.canRequestPackageInstalls()
    fun pedirPermiso(): Intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${ctx.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    /** Desde Android 12 no pregunta nada; en los anteriores Android pide confirmar. Al instalarse, la app se cierra. */
    fun instalar() {
        val instalador = ctx.packageManager.packageInstaller
        instalador.mySessions.forEach { runCatching { instalador.abandonSession(it.sessionId) } }
        val p = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(ctx.packageName)
            setSize(archivo.length())
            if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = instalador.createSession(p)
        try {
            instalador.openSession(id).use { s ->
                s.openWrite("taller", 0, archivo.length()).use { salida -> archivo.inputStream().use { it.copyTo(salida) }; s.fsync(salida) }
                val aviso = PendingIntent.getBroadcast(ctx, 1, Intent(ctx, AlInstalar::class.java), PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0))
                s.commit(aviso.intentSender)
            }
        } catch (e: Exception) { runCatching { instalador.abandonSession(id) }; throw e }
    }

    /** La primera vez que se abre una versión nueva devuelve qué trae; después, null. */
    fun recienActualizada(): String? {
        val antes = prefs.getInt("vista", 0)
        if (antes == BuildConfig.VERSION_CODE) return null
        prefs.edit().putInt("vista", BuildConfig.VERSION_CODE).apply()
        archivo.delete()
        return if (antes in 1 until BuildConfig.VERSION_CODE) prefs.getString("notas", "").orEmpty() else null
    }

    companion object {
        /** Lo pone la pantalla mientras está visible: sin ella, Android no deja abrir la confirmación. */
        @Volatile var alConfirmar: ((Intent) -> Unit)? = null
        @Volatile var alFallar: ((String) -> Unit)? = null
    }
}

class AlInstalar : BroadcastReceiver() {
    override fun onReceive(ctx: Context, i: Intent) {
        when (i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION") val confirmar = if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java) else i.getParcelableExtra(Intent.EXTRA_INTENT)
                confirmar?.let { Actualizador.alConfirmar?.invoke(it) }
            }
            PackageInstaller.STATUS_SUCCESS, PackageInstaller.STATUS_FAILURE_ABORTED -> Unit
            else -> Actualizador.alFallar?.invoke("No se pudo actualizar la app. Se intentará otra vez.")
        }
    }
}

/** Si la app se cierra sola 3 veces al abrir, la siguiente abre un modo simple que solo busca el arreglo. */
class Arranque(ctx: Context) {
    private val prefs = ctx.getSharedPreferences("arranque", Context.MODE_PRIVATE)
    val roto get() = prefs.getInt("fallos", 0) >= 3
    fun empieza() { prefs.edit().putInt("fallos", prefs.getInt("fallos", 0) + 1).commit() }
    fun bien() = prefs.edit().putInt("fallos", 0).apply()
}
