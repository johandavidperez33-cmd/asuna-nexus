package com.asuna.nexus.taller

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import java.time.ZoneId

/** Los últimos [n] días seguidos hasta [hoy]; los que no tienen gasto van en cero. */
fun seguidos(dias: List<Dia>, hoy: LocalDate, n: Int = 14): List<Dia> {
    val m = dias.associateBy { it.dia }
    return (n - 1 downTo 0).map { hoy.minusDays(it.toLong()).toString().let { d -> m[d] ?: Dia(d, Gasto()) } }
}

private val MESES = listOf("ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic")
fun fecha(dia: String): String = runCatching { LocalDate.parse(dia).let { "${it.dayOfMonth} ${MESES[it.monthValue - 1]}" } }.getOrDefault(dia)

@Composable
fun PantallaConsumo(e: Estado, hoy: LocalDate = LocalDate.now(ZoneId.of("America/Bogota"))) {
    LaunchedEffect(e.vivo.trabajando) { e.cargarConsumo() }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp), Arrangement.spacedBy(10.dp)) {
        Titulo("tokens")
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
            Dato("Hoy", corto(e.vivo.hoy.nuevos), Modifier.weight(1f))
            Dato("Esta conversación", corto(e.vivo.conversacion.nuevos), Modifier.weight(1f))
        }
        val c = e.consumo
        if (c == null) { if ("consumo" in e.enCurso) Esperando() else Vacio("No se pudo leer el detalle.") }
        else {
            val dias = remember(c, hoy) { seguidos(c.dias, hoy) }
            Carta { PorDia(dias) }
            Titulo("por modelo, desde el comienzo")
            Carta {
                if (c.total.isEmpty()) Mini("Todavía no has gastado nada aquí.")
                else {
                    Fila("Modelo", "Entra", "Sale", "Repetido", true)
                    c.total.entries.sortedByDescending { it.value.nuevos }.forEach { (m, g) -> Fila(nombreModelo(m), corto(g.entrada), corto(g.salida), corto(g.cache), false) }
                    Mini("«Repetido» es la conversación que Claude relee en cada paso: gasta mucho menos.", tamano = 11)
                }
            }
        }
        Titulo("tu plan")
        Medidores(e.vivo)
        Mini("El taller usa el mismo plan de tu cuenta de Claude. Empezar una conversación nueva al cambiar de tema es lo que más ahorra.", tamano = 11)
    }
}

@Composable
private fun Fila(a: String, b: String, c: String, d: String, cabeza: Boolean) = Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(6.dp)) {
    val tinta = if (cabeza) color.suave else color.texto
    Mini(a, Modifier.weight(1.5f), tinta = tinta, lineas = 1)
    listOf(b, c, d).forEach { Mini(it, Modifier.weight(1f), tinta = tinta, lineas = 1) }
}

/** Una barra por día. Se toca un día para ver su cifra; "Ver tabla" muestra todas. */
@Composable
private fun PorDia(dias: List<Dia>) {
    var toca by rememberSaveable(dias.lastOrNull()?.dia) { mutableIntStateOf(dias.lastIndex) }
    var tabla by rememberSaveable { mutableStateOf(false) }
    val tope = dias.maxOf { it.gasto.nuevos }
    val d = dias[toca.coerceIn(dias.indices)]
    val (barra, eje, marca) = Triple(color.barra, color.borde, color.texto)
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Mini("Últimos ${dias.size} días", tinta = color.texto, tamano = 13, negrita = true)
            Mini("${if (toca == dias.lastIndex) "Hoy" else fecha(d.dia)}: ${corto(d.gasto.nuevos)} tokens")
        }
        Etiqueta(if (tabla) "Ver barras" else "Ver tabla") { tabla = !tabla }
    }
    if (tabla) return dias.asReversed().forEach { x -> Row(Modifier.fillMaxWidth()) { Mini(fecha(x.dia), Modifier.weight(1f)); Mini(corto(x.gasto.nuevos), tinta = color.texto) } }
    Canvas(Modifier.fillMaxWidth().height(120.dp).semantics { contentDescription = "Tokens por día. El más alto: ${corto(tope)}." }
        .pointerInput(dias.size) { detectTapGestures { toca = (it.x / size.width * dias.size).toInt().coerceIn(0, dias.lastIndex) } }) {
        val paso = size.width / dias.size
        val ancho = minOf(paso - 2.dp.toPx(), 24.dp.toPx())
        val piso = size.height - 6.dp.toPx()
        val r = CornerRadius(4.dp.toPx())
        dias.forEachIndexed { i, x ->
            val izq = i * paso + (paso - ancho) / 2
            if (x.gasto.nuevos > 0) {
                val alto = maxOf(3.dp.toPx(), piso * x.gasto.nuevos / tope)
                drawPath(Path().apply { addRoundRect(RoundRect(Rect(izq, piso - alto, izq + ancho, piso), topLeft = r, topRight = r)) }, barra, alpha = if (i == toca) 1f else 0.62f)
            }
            if (i == toca) drawLine(marca, Offset(izq, size.height - 2.dp.toPx()), Offset(izq + ancho, size.height - 2.dp.toPx()), 2.dp.toPx())
        }
        drawLine(eje, Offset(0f, piso), Offset(size.width, piso), 1.dp.toPx())
    }
    Row(Modifier.fillMaxWidth()) { Mini(fecha(dias.first().dia), Modifier.weight(1f), tamano = 11); Mini("hoy", tamano = 11) }
}
