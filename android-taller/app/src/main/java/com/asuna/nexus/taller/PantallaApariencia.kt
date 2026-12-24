package com.asuna.nexus.taller

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp

private val LETRAS = listOf(0.9f to "Chica", 1f to "Normal", 1.15f to "Grande", 1.3f to "Muy grande")

/** Cambia de lugar un elemento de la lista. */
internal fun <T> List<T>.mover(de: Int, a: Int): List<T> = if (de !in indices || a !in indices) this else toMutableList().apply { add(a, removeAt(de)) }

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PanelApariencia(e: Estado) {
    val a = e.apariencia
    var editando by remember { mutableStateOf<Int?>(null) }
    Column(Modifier.fillMaxSize()) {
        Cabeza("Apariencia", e::volver)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 14.dp), Arrangement.spacedBy(8.dp)) {
            Titulo("color")
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                PALETAS.forEach { p ->
                    val si = p.id == a.paleta.id
                    Row(
                        Modifier.clip(Redondo).background(p.carta).border(if (si) 2.dp else 1.dp, if (si) p.acento else p.borde, Redondo).clickable(role = Role.RadioButton) { e.vestir(a.copy(tema = p.id)) }.heightIn(min = 46.dp).padding(horizontal = 12.dp),
                        Arrangement.spacedBy(8.dp), Alignment.CenterVertically,
                    ) {
                        Box(Modifier.size(16.dp).clip(CircleShape).background(p.barra))
                        Mini(p.nombre, tinta = p.texto, tamano = 13, negrita = si)
                    }
                }
            }
            Titulo("letra")
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { LETRAS.forEach { (n, nombre) -> Etiqueta(nombre, a.letra == n) { e.vestir(a.copy(letra = n)) } } }
            Opcional("Letra de programador en todo", "También en las respuestas de Claude.", a.mono) { e.vestir(a.copy(mono = it)) }
            Titulo("qué sale en el menú")
            val menu = a.pestanas - Pestana.CHAT
            fun poner(l: List<Pestana>) = e.vestir(a.copy(pestanas = listOf(Pestana.CHAT) + l))
            (menu + (Pestana.entries - menu.toSet() - Pestana.CHAT)).forEach { p ->
                val i = menu.indexOf(p)
                Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(2.dp), Alignment.CenterVertically) {
                    Icon(Iconos.de(p), null, Modifier.size(20.dp), tint = if (i >= 0) color.acento else color.suave)
                    Mini(p.nombre, Modifier.weight(1f).padding(start = 8.dp), tinta = if (i >= 0) color.texto else color.suave, tamano = 14)
                    if (i >= 0) {
                        BotonIcono(Iconos.Arriba, "Mover ${p.nombre} antes", activo = i > 0) { poner(menu.mover(i, i - 1)) }
                        BotonIcono(Iconos.Abajo, "Mover ${p.nombre} después", activo = i < menu.lastIndex) { poner(menu.mover(i, i + 1)) }
                    }
                    Interruptor("Mostrar ${p.nombre}", i >= 0) { si -> poner(if (si) menu + p else menu - p) }
                }
            }
            Titulo("botones rápidos del chat")
            a.rapidos.forEachIndexed { i, r ->
                if (editando == i) EditarRapido(r, { n -> e.vestir(a.copy(rapidos = a.rapidos.mapIndexed { j, x -> if (j == i) n else x })); editando = null }) { editando = null }
                else Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) { Mini(r.nombre, tinta = color.texto, tamano = 13, lineas = 1); Mini(r.pedido, tamano = 11, lineas = 1) }
                    BotonIcono(Iconos.Arriba, "Subir ${r.nombre}", activo = i > 0) { editando = null; e.vestir(a.copy(rapidos = a.rapidos.mover(i, i - 1))) }
                    BotonIcono(Iconos.Lapiz, "Cambiar ${r.nombre}") { editando = i }
                    BotonIcono(Iconos.Basura, "Quitar ${r.nombre}") { editando = null; e.vestir(a.copy(rapidos = a.rapidos - r)) }
                }
            }
            if (editando == a.rapidos.size) EditarRapido(Rapido("", ""), { n -> e.vestir(a.copy(rapidos = a.rapidos + n)); editando = null }) { editando = null }
            else Segundo("Agregar un botón", Modifier.fillMaxWidth()) { editando = a.rapidos.size }
            Titulo("voz")
            Opcional("Leer las respuestas en voz alta", "Al terminar, el teléfono lee lo que dijo Claude.", a.leer) { e.vestir(a.copy(leer = it)) }
            Titulo("actualizaciones")
            Opcional("Actualizar la app sola", "Baja la versión nueva y la instala cuando sales de la app.", a.sola) { e.vestir(a.copy(sola = it)) }
            Titulo("algo más grande")
            Carta {
                Mini("¿Quieres otra pantalla, otro botón o mover algo? Pídelo: Claude cambia la app, la prueba y te llega como actualización.", tinta = color.texto)
                Principal("Pedirle a Claude un cambio de la app", Modifier.fillMaxWidth()) { e.preparar("Cambia la app del Taller (android-taller): ") }
            }
            Segundo("Volver todo a como venía", Modifier.fillMaxWidth()) { editando = null; e.vestir(Apariencia()) }
            Hueco(12)
        }
    }
}

@Composable
private fun EditarRapido(r: Rapido, alGuardar: (Rapido) -> Unit, alCancelar: () -> Unit) = Carta {
    var nombre by remember { mutableStateOf(r.nombre) }
    var pedido by remember { mutableStateOf(r.pedido) }
    Campo(nombre, { nombre = it.take(40) }, "Nombre del botón")
    Campo(pedido, { pedido = it }, "Lo que le pide a Claude", lineas = 5)
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
        Segundo("Cancelar", Modifier.weight(1f), alTocar = alCancelar)
        Principal("Guardar", Modifier.weight(1f), nombre.isNotBlank() && pedido.isNotBlank()) { alGuardar(Rapido(nombre.trim(), pedido.trim())) }
    }
}
