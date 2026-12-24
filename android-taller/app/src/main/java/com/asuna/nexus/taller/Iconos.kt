package com.asuna.nexus.taller

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.unit.dp

/** Iconos propios de línea, en una cuadrícula de 24. Así no se agrega ninguna librería. */
private fun icono(nombre: String, vararg trazos: String) = lazy {
    ImageVector.Builder(nombre, 24.dp, 24.dp, 24f, 24f).apply {
        trazos.forEach { addPath(addPathNodes(it), stroke = SolidColor(Color.White), strokeLineWidth = 1.8f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) }
    }.build()
}

object Iconos {
    val Chat by icono("chat", "M4 5h16v11H11l-4.5 4V16H4z", "M8 9.5h8", "M8 12.5h5")
    val Codigo by icono("codigo", "M8 7l-5 5 5 5", "M16 7l5 5-5 5", "M13.5 5l-3 14")
    val Bot by icono("bot", "M5 9h14v10H5z", "M12 9V5", "M12 5m-1.2 0a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0", "M9 13v1.5", "M15 13v1.5", "M2.5 13v3", "M21.5 13v3")
    val Equipo by icono("equipo", "M4 4h6.5v6.5H4z", "M13.5 4H20v6.5h-6.5z", "M4 13.5h6.5V20H4z", "M16.75 13.5v6.5", "M13.5 16.75H20")
    val Consumo by icono("consumo", "M4 20h16", "M7 16.5v-5", "M12 16.5V5", "M17 16.5V9")
    val Mas by icono("mas", "M12 5v14", "M5 12h14")
    val Clip by icono("clip", "M20 11.5l-8 8a5 5 0 0 1 -7 -7l8.5 -8.5a3.4 3.4 0 0 1 4.8 4.8l-8.4 8.4a1.7 1.7 0 0 1 -2.4 -2.4l7.5 -7.5")
    val Micro by icono("micro", "M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1 -6 0V6a3 3 0 0 1 3 -3z", "M5.5 11a6.5 6.5 0 0 0 13 0", "M12 17.5V21", "M9 21h6")
    val Enviar by icono("enviar", "M12 19V5", "M6 11l6 -6 6 6")
    val Parar by icono("parar", "M7 7h10v10H7z")
    val Cerrar by icono("cerrar", "M6 6l12 12", "M18 6L6 18")
    val Visto by icono("visto", "M5 12.5l4.5 4.5L19 7.5")
    val Ajustes by icono("ajustes", "M4 7h9", "M17 7h3", "M15 5v4", "M4 12h3", "M11 12h9", "M9 10v4", "M4 17h9", "M17 17h3", "M15 15v4")
    val Paleta by icono("paleta", "M12 3.5a8.5 8.5 0 1 0 0 17c1.8 0 2 -1.4 1.3 -2.4c-.8 -1.2 0 -2.6 1.5 -2.6H17a3.5 3.5 0 0 0 3.5 -3.5c0 -4.7 -3.8 -8.5 -8.5 -8.5z", "M8 11v.01", "M11 7.5v.01", "M15.5 8.5v.01", "M8 15v.01")
    val Abajo by icono("abajo", "M6 9.5l6 6 6 -6")
    val Arriba by icono("arriba", "M6 14.5l6 -6 6 6")
    val Atras by icono("atras", "M14.5 6l-6 6 6 6")
    val Derecha by icono("derecha", "M9.5 6l6 6 -6 6")
    val Foto by icono("foto", "M4 5h16v14H4z", "M4 16l5 -5 4 4 3 -3 4 4", "M15.5 9v.01")
    val Video by icono("video", "M3.5 6.5h12v11h-12z", "M15.5 10.5l5 -3v9l-5 -3")
    val Audio by icono("audio", "M4 10v4", "M8 7v10", "M12 4v16", "M16 8v8", "M20 10.5v3")
    val Archivo by icono("archivo", "M6 3.5h8l4 4v13H6z", "M14 3.5v4h4", "M9 12h6", "M9 15.5h6")
    val Buscar by icono("buscar", "M10.5 10.5m-6 0a6 6 0 1 0 12 0a6 6 0 1 0 -12 0", "M15 15l5 5")
    val Refrescar by icono("refrescar", "M19.5 12a7.5 7.5 0 1 1 -2.2 -5.3L19.5 9", "M19.5 4.5V9H15")
    val Basura by icono("basura", "M4.5 7h15", "M9 7V4.5h6V7", "M6.5 7l1 13h9l1 -13", "M10 11v5", "M14 11v5")
    val Altavoz by icono("altavoz", "M4 9.5h3.5L12 5.5v13L7.5 14.5H4z", "M15.5 9.5a3.5 3.5 0 0 1 0 5", "M18 7a7 7 0 0 1 0 10")
    val Escudo by icono("escudo", "M12 3.5l7 2.5v5.5c0 4.5 -3 7.5 -7 9c-4 -1.5 -7 -4.5 -7 -9V6z", "M9 12l2.2 2.2L15 10")
    val Pregunta by icono("pregunta", "M12 12m-8.5 0a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0 -17 0", "M9.7 9.7a2.4 2.4 0 1 1 3.3 2.3c-.7 .3 -1 .8 -1 1.6", "M12 16.7v.01")
    val Lista by icono("lista", "M9.5 6.5H20", "M9.5 12H20", "M9.5 17.5H20", "M4.5 6.5v.01", "M4.5 12v.01", "M4.5 17.5v.01")
    val Copiar by icono("copiar", "M8.5 8.5H20V20H8.5z", "M15.5 8.5V4H4v11.5h4.5")
    val Puntos by icono("puntos", "M12 5.5v.01", "M12 12v.01", "M12 18.5v.01")
    val Lapiz by icono("lapiz", "M4.5 19.5l1 -4.5L16 4.5l3.5 3.5L9 18.5z", "M13.5 7l3.5 3.5")

    fun deClase(clase: String) = when (clase) { "foto" -> Foto; "video" -> Video; "audio" -> Audio; else -> Archivo }
    fun de(p: Pestana) = when (p) { Pestana.CHAT -> Chat; Pestana.CODIGO -> Codigo; Pestana.BOT -> Bot; Pestana.EQUIPO -> Equipo; Pestana.CONSUMO -> Consumo }
}
