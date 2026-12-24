package com.asuna.nexus.taller

import android.content.Context
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.Density
import org.json.JSONArray
import org.json.JSONObject

/** `barra` es el color de las gráficas y botones; `sobre`, el texto encima de él. */
data class Paleta(
    val id: String, val nombre: String, val fondo: Color, val carta: Color, val borde: Color, val barra: Color, val sobre: Color, val acento: Color, val hondo: Color,
    val texto: Color, val suave: Color,
)
val PALETAS = listOf(
    Paleta("asuna", "Asuna", Color(0xFF07040C), Color(0xFF150C24), Color(0xFF3C2560), Color(0xFF9D4EDD), Color.White, Color(0xFFC77DFF), Color(0xFF5A189A), Color(0xFFF3ECFF), Color(0xFFB8A6D6)),
    Paleta("matrix", "Matrix", Color(0xFF030805), Color(0xFF0A1610), Color(0xFF1E4430), Color(0xFF2E9E5B), Color(0xFF02110A), Color(0xFF6EE7A0), Color(0xFF14532D), Color(0xFFE6F7EC), Color(0xFF9CC2AB)),
    Paleta("oceano", "Océano", Color(0xFF040812), Color(0xFF0B1626), Color(0xFF1F3B60), Color(0xFF3B82F6), Color(0xFF030A17), Color(0xFF7DB4FF), Color(0xFF1E3A8A), Color(0xFFEAF2FF), Color(0xFFA3B8D6)),
    Paleta("carmesi", "Carmesí", Color(0xFF0B0406), Color(0xFF1D0B11), Color(0xFF572032), Color(0xFFE11D48), Color.White, Color(0xFFFF8FA6), Color(0xFF881337), Color(0xFFFFEEF1), Color(0xFFD6A8B3)),
    Paleta("negro", "Negro puro", Color(0xFF000000), Color(0xFF0D0D0D), Color(0xFF333333), Color(0xFF9D4EDD), Color.White, Color(0xFFD0D0D0), Color(0xFF262626), Color(0xFFF5F5F5), Color(0xFFABABAB)),
)
val Verde = Color(0xFF22C55E)
val Ambar = Color(0xFFF59E0B)
val Rojo = Color(0xFFF87171)

data class Rapido(val nombre: String, val pedido: String)
val RAPIDOS = listOf(
    Rapido("¿Cómo está el bot?", "¿Cómo está el bot? Revisa el servicio, la memoria y los sub-bots, y dímelo en pocas líneas. No cambies nada."),
    Rapido("Revisa errores", "Revisa los errores del bot de las últimas 24 horas y dime cuáles importan. No cambies nada."),
    Rapido("Reiniciar", "Reinicia el bot de Asuna y comprueba que volvió bien."),
)

enum class Pestana(val nombre: String) { CHAT("Chat"), CODIGO("Cambios y código"), BOT("Tu bot"), EQUIPO("Equipo de Claude"), CONSUMO("Consumo") }

/** Cómo quiere el Owner su app. Se guarda en el teléfono. */
data class Apariencia(
    val tema: String = "asuna", val letra: Float = 1f, val mono: Boolean = false, val pestanas: List<Pestana> = Pestana.entries, val rapidos: List<Rapido> = RAPIDOS,
    val leer: Boolean = false, val sola: Boolean = true,
) {
    val paleta get() = PALETAS.firstOrNull { it.id == tema } ?: PALETAS[0]

    fun aJson(): JSONObject = JSONObject().put("tema", tema).put("letra", letra.toDouble()).put("mono", mono).put("leer", leer).put("sola", sola)
        .put("pestanas", JSONArray(pestanas.map { it.name })).put("rapidos", JSONArray(rapidos.map { JSONObject().put("nombre", it.nombre).put("pedido", it.pedido) }))

    companion object {
        /** Lo dañado o desconocido vuelve a lo normal; el Chat siempre está. */
        fun de(texto: String?): Apariencia = runCatching {
            val j = JSONObject(texto!!)
            val p = j.getJSONArray("pestanas").textos().mapNotNull { n -> Pestana.entries.firstOrNull { it.name == n } }.distinct()
            Apariencia(
                j.getString("tema"), j.getDouble("letra").toFloat().coerceIn(0.8f, 1.5f), j.getBoolean("mono"), if (Pestana.CHAT in p) p else listOf(Pestana.CHAT) + p,
                j.getJSONArray("rapidos").lista { Rapido(it.getString("nombre"), it.getString("pedido")) }, j.getBoolean("leer"), j.getBoolean("sola"),
            )
        }.getOrDefault(Apariencia())
    }
}

class Guardarropa(ctx: Context) {
    private val prefs = ctx.getSharedPreferences("apariencia", Context.MODE_PRIVATE)
    fun leer() = Apariencia.de(prefs.getString("json", null))
    fun guardar(a: Apariencia) = prefs.edit().putString("json", a.aJson().toString()).apply()
}

val LocalPaleta = staticCompositionLocalOf { PALETAS[0] }
val color: Paleta @Composable get() = LocalPaleta.current
val Mono = FontFamily.Monospace

@Composable
fun Tema(a: Apariencia, contenido: @Composable () -> Unit) {
    val p = a.paleta
    val d = LocalDensity.current
    val t = Typography()
    val f = if (a.mono) Mono else FontFamily.Default
    fun TextStyle.con() = copy(fontFamily = f)
    CompositionLocalProvider(LocalPaleta provides p, LocalDensity provides Density(d.density, d.fontScale * a.letra)) {
        MaterialTheme(
            darkColorScheme(
                primary = p.barra, onPrimary = p.sobre, secondary = p.acento, background = p.fondo, onBackground = p.texto, surface = p.carta, onSurface = p.texto, onSurfaceVariant = p.suave,
                surfaceContainerLowest = p.fondo, surfaceContainerLow = p.carta, surfaceContainer = p.carta, surfaceContainerHigh = p.carta, surfaceContainerHighest = p.borde,
                outline = p.borde, outlineVariant = p.borde, error = Rojo, secondaryContainer = p.hondo, onSecondaryContainer = p.texto, primaryContainer = p.hondo, onPrimaryContainer = p.texto,
            ),
            typography = Typography(
                bodyLarge = t.bodyLarge.con(), bodyMedium = t.bodyMedium.con(), bodySmall = t.bodySmall.con(), labelLarge = t.labelLarge.con(), labelMedium = t.labelMedium.con(),
                labelSmall = t.labelSmall.con(), titleLarge = t.titleLarge.con(), titleMedium = t.titleMedium.con(), titleSmall = t.titleSmall.con(), headlineSmall = t.headlineSmall.con(),
            ),
            content = contenido,
        )
    }
}
