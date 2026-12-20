package com.asuna.nexus.admin.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.ui.graphics.Brush
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

val Rosa = Color(0xFFE0457B)
val Violeta = Color(0xFF9D4EDD)
val Lila = Color(0xFFC77DFF)
val Uva = Color(0xFF5A189A)
val Noche = Color(0xFF07040C)
val Carbon = Color(0xFF120A1E)
val Verde = Color(0xFF22C55E)
val Ambar = Color(0xFFF59E0B)
val Rojo = Color(0xFFEF4444)

private val Oscuro = darkColorScheme(
    primary = Violeta, onPrimary = Color.White, secondary = Lila, tertiary = Ambar,
    primaryContainer = Uva, onPrimaryContainer = Color.White, secondaryContainer = Color(0xFF2A1445), onSecondaryContainer = Lila,
    background = Noche, surface = Carbon, surfaceVariant = Color(0xFF1E1230), outline = Color(0xFF3C2560),
    onBackground = Color(0xFFF3ECFF), onSurface = Color(0xFFF3ECFF), onSurfaceVariant = Color(0xFFB8A6D6),
)
private val Claro = lightColorScheme(
    primary = Rosa, secondary = Violeta, background = Color(0xFFFBF8FD), surface = Color.White,
    surfaceVariant = Color(0xFFF1EAF6), onSurfaceVariant = Color(0xFF5B5068),
)

@Composable
fun TemaNexus(contenido: @Composable () -> Unit) {
    // Siempre morado y negro: la identidad de Asuna Nexus.
    MaterialTheme(colorScheme = Oscuro, content = contenido)
}

/** Tarjeta compacta con título. */
@Composable
fun Tarjeta(titulo: String? = null, modifier: Modifier = Modifier, contenido: @Composable ColumnScope.() -> Unit) {
    Card(
        modifier = modifier.fillMaxWidth()
            .border(1.dp, Brush.linearGradient(listOf(Violeta.copy(alpha = 0.55f), Color.Transparent, Lila.copy(alpha = 0.25f))), RoundedCornerShape(22.dp)),
        shape = RoundedCornerShape(22.dp),
        // Vidrio oscuro: deja ver el brillo morado del fondo.
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface.copy(alpha = 0.78f)),
    ) {
        Column(Modifier.padding(18.dp)) {
            if (titulo != null) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(width = 3.dp, height = 14.dp).background(Brush.verticalGradient(listOf(Lila, Violeta)), RoundedCornerShape(2.dp)))
                    Spacer(Modifier.width(8.dp))
                    Text(titulo.uppercase(), style = MaterialTheme.typography.labelMedium, color = Lila, fontWeight = FontWeight.Bold, letterSpacing = 1.6.sp)
                }
                Spacer(Modifier.height(10.dp))
            }
            contenido()
        }
    }
}

@Composable
fun Dato(valor: String, etiqueta: String, color: Color = MaterialTheme.colorScheme.onSurface, modifier: Modifier = Modifier) {
    Column(modifier) {
        Text(valor, fontSize = 22.sp, fontWeight = FontWeight.Bold, color = color)
        Text(etiqueta, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** Barra de uso (RAM, disco…). Verde, ámbar o rojo según el porcentaje. */
@Composable
fun BarraUso(etiqueta: String, usado: Float, total: Float, unidad: String = "MB") {
    val f = if (total > 0) (usado / total).coerceIn(0f, 1f) else 0f
    val color = when { f >= 0.9f -> Rojo; f >= 0.75f -> Ambar; else -> Verde }
    Column(Modifier.padding(vertical = 6.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(etiqueta, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
            Text("${usado.toInt()} / ${total.toInt()} $unidad", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.height(4.dp))
        LinearProgressIndicator(progress = { f }, color = color, trackColor = MaterialTheme.colorScheme.surfaceVariant, modifier = Modifier.fillMaxWidth().height(6.dp))
    }
}

fun colorEstado(estado: String): Color = when (estado) {
    "abierta" -> Verde
    "conectando", "reconectando", "esperando_vinculo" -> Ambar
    "detenida" -> Color(0xFF8A8296)
    else -> Rojo
}

/** Encabezado con degradado morado: título grande, subtítulo y el punto "en vivo". */
@Composable
fun Cabecera(titulo: String, subtitulo: String, enVivo: Boolean) {
    Box(
        Modifier.fillMaxWidth()
            .background(Brush.linearGradient(listOf(Uva, Violeta.copy(alpha = 0.85f), Carbon)), RoundedCornerShape(26.dp))
            .padding(horizontal = 20.dp, vertical = 18.dp),
    ) {
        Column {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("🌹 ASUNA NEXUS", style = MaterialTheme.typography.labelMedium, color = Color.White.copy(alpha = 0.8f), letterSpacing = 2.sp, modifier = Modifier.weight(1f))
                Box(Modifier.size(8.dp).background(if (enVivo) Verde else Ambar, CircleShape))
                Spacer(Modifier.width(6.dp))
                Text(if (enVivo) "EN VIVO" else "RECONECTANDO", style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.8f))
            }
            Spacer(Modifier.height(6.dp))
            Text(titulo, fontSize = 28.sp, fontWeight = FontWeight.Black, color = Color.White)
            if (subtitulo.isNotBlank()) Text(subtitulo, style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = 0.75f))
        }
    }
}

/** Pastilla de estado pequeña (ej. "🟢 Conectado"). */
@Composable
fun Pastilla(texto: String, color: Color = Lila) {
    Box(Modifier.background(color.copy(alpha = 0.15f), RoundedCornerShape(50)).border(1.dp, color.copy(alpha = 0.4f), RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 3.dp)) {
        Text(texto, style = MaterialTheme.typography.labelSmall, color = color, fontWeight = FontWeight.SemiBold)
    }
}
