package com.asuna.nexus.admin.ui

import androidx.compose.foundation.isSystemInDarkTheme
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
val Violeta = Color(0xFF8B5CF6)
val Verde = Color(0xFF22C55E)
val Ambar = Color(0xFFF59E0B)
val Rojo = Color(0xFFEF4444)

private val Oscuro = darkColorScheme(
    primary = Rosa, secondary = Violeta, background = Color(0xFF0E0B14), surface = Color(0xFF17121F),
    surfaceVariant = Color(0xFF221A2E), onBackground = Color(0xFFF2EEF7), onSurface = Color(0xFFF2EEF7),
    onSurfaceVariant = Color(0xFFB9AEC9),
)
private val Claro = lightColorScheme(
    primary = Rosa, secondary = Violeta, background = Color(0xFFFBF8FD), surface = Color.White,
    surfaceVariant = Color(0xFFF1EAF6), onSurfaceVariant = Color(0xFF5B5068),
)

@Composable
fun TemaNexus(contenido: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (isSystemInDarkTheme()) Oscuro else Claro, content = contenido)
}

/** Tarjeta compacta con título. */
@Composable
fun Tarjeta(titulo: String? = null, modifier: Modifier = Modifier, contenido: @Composable ColumnScope.() -> Unit) {
    Card(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
    ) {
        Column(Modifier.padding(16.dp)) {
            if (titulo != null) {
                Text(titulo, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(8.dp))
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
