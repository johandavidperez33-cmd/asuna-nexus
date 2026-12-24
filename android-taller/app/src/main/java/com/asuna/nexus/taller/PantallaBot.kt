package com.asuna.nexus.taller

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private val FILTROS = listOf("todo" to "Todo", "aviso" to "Avisos", "error" to "Errores")
fun pasa(nivel: String, filtro: String) = when (filtro) { "error" -> nivel == "error" || nivel == "grave"; "aviso" -> nivel == "aviso" || nivel == "error" || nivel == "grave"; else -> true }

@Composable
fun PantallaBot(e: Estado) {
    LaunchedEffect(Unit) { e.cargarRegistro() }
    var filtro by rememberSaveable { mutableStateOf("todo") }
    val sucesos = e.registro
    val salen = remember(sucesos, filtro) { sucesos.orEmpty().filter { pasa(it.nivel, filtro) }.asReversed() }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            val b = e.bot
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Titulo("bot en vivo")
                Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
                    Dato("Estado", when (b?.encendido) { true -> "Encendido"; false -> "Apagado"; null -> "—" }, Modifier.weight(1f), when (b?.encendido) { true -> Verde; false -> Rojo; null -> color.texto })
                    Dato("Sub-bots", if (b?.subbots == null) "—" else "${b.subbots} de ${b.total ?: "—"}", Modifier.weight(1f))
                }
                Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
                    Dato("Memoria del bot", b?.memoriaMb?.let { "$it MB" } ?: "—", Modifier.weight(1f))
                    Dato("Libre en el servidor", b?.libreMb?.let { "$it MB" } ?: "—", Modifier.weight(1f))
                }
                Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
                    Segundo("Buscar fallas", Modifier.weight(1f)) { e.preparar("Busca en el registro del bot qué está fallando y dime la causa. No cambies nada.") }
                    Segundo("Reiniciar", Modifier.weight(1f)) { e.preparar("Reinicia el bot de Asuna y comprueba que volvió bien.") }
                }
                Row(verticalAlignment = Alignment.CenterVertically) { Titulo("registro", Modifier.weight(1f)); BotonIcono(Iconos.Refrescar, "Actualizar registro") { e.cargarRegistro() } }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { FILTROS.forEach { (id, nombre) -> Etiqueta(nombre, id == filtro) { filtro = id } } }
            }
        }
        if (sucesos == null) item { if ("registro" in e.enCurso) Esperando() else Vacio("No se pudo leer el registro.") }
        else if (salen.isEmpty()) item { Vacio(if (filtro == "todo") "El registro está vacío." else "Nada por aquí. 👍") }
        items(salen) { s ->
            Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(9.dp)) {
                Mini(if (s.t > 0) HORA.format(Date(s.t)) else "--:--:--", tamano = 11, mono = true)
                val tinta = when (s.nivel) { "error", "grave" -> Rojo; "aviso" -> Ambar; else -> color.texto }
                Mini((if (s.nivel == "error" || s.nivel == "grave") "✗ " else if (s.nivel == "aviso") "! " else "") + s.texto, Modifier.weight(1f), tinta = tinta, tamano = 11, mono = true)
            }
        }
    }
}
private val HORA = SimpleDateFormat("HH:mm:ss", Locale.US)

@Composable
fun Dato(nombre: String, valor: String, modifier: Modifier = Modifier, tinta: Color = color.texto) = Column(modifier.clip(Redondo).background(color.carta).border(1.dp, color.borde, Redondo).padding(12.dp), Arrangement.spacedBy(3.dp)) {
    Mini(nombre, tamano = 11, lineas = 1)
    Mini(valor, tinta = tinta, tamano = 18, negrita = true, lineas = 1)
}
