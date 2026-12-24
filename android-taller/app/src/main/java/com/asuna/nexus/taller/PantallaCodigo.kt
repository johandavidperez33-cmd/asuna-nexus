package com.asuna.nexus.taller

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun PantallaCodigo(e: Estado) {
    var archivos by rememberSaveable { mutableStateOf(false) }
    var busca by rememberSaveable { mutableStateOf("") }
    // Al terminar un trabajo, la lista se pone al día sola.
    LaunchedEffect(archivos, e.vivo.trabajando) { if (archivos) { if (e.archivos == null || !e.vivo.trabajando) e.cargarArchivos() } else e.cargarCambios() }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(start = 14.dp, end = 4.dp, top = 6.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
            Etiqueta("Cambios" + (e.cambios?.archivos?.size?.takeIf { it > 0 }?.let { " ($it)" } ?: ""), !archivos) { archivos = false }
            Etiqueta("Archivos", archivos) { archivos = true }
            Mini(e.cambios?.rama.orEmpty(), Modifier.weight(1f), tamano = 11, lineas = 1)
            BotonIcono(Iconos.Refrescar, "Actualizar la lista") { if (archivos) e.cargarArchivos() else e.cargarCambios() }
        }
        if (archivos) Archivos(e, busca) { busca = it } else Cambiados(e)
    }
}

@Composable
private fun Cambiados(e: Estado) {
    val c = e.cambios ?: return if ("cambios" in e.enCurso) Esperando() else Vacio("No se pudo leer. Toca actualizar.")
    if (c.archivos.isEmpty()) return Vacio("Sin cambios pendientes: la copia está igual que lo último guardado.")
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        items(c.archivos, key = { it.ruta }) { a ->
            Row(Modifier.fillMaxWidth().clickable(role = Role.Button) { e.abrirArchivo(a.ruta, true) }.heightIn(min = 48.dp), Arrangement.spacedBy(9.dp), Alignment.CenterVertically) {
                Mini(if (a.nuevo) "A" else "M", tinta = if (a.nuevo) Verde else Ambar, tamano = 13, negrita = true)
                Ruta(a.ruta, Modifier.weight(1f))
                if (a.mas > 0) Mini("+${a.mas}", tinta = Verde)
                if (a.menos > 0) Mini("−${a.menos}", tinta = Rojo)
                Icon(Iconos.Derecha, null, Modifier.size(16.dp), tint = color.suave)
            }
        }
        item {
            Row(Modifier.fillMaxWidth().padding(top = 8.dp), Arrangement.spacedBy(8.dp)) {
                Segundo("Revisar", Modifier.weight(1f)) { e.preparar("Revisa los cambios pendientes del código: busca errores y dime si están listos para instalar.") }
                Principal("Instalar", Modifier.weight(1f)) { e.preparar("Instala los cambios pendientes en el bot en vivo, con pruebas, copia y vuelta atrás.") }
            }
        }
    }
}

@Composable
private fun Ruta(r: String, modifier: Modifier) = Column(modifier) {
    Mini(r.substringAfterLast('/'), tinta = color.texto, tamano = 13, lineas = 1)
    if ('/' in r) Mini(r.substringBeforeLast('/'), tamano = 11, lineas = 1)
}

@Composable
private fun Archivos(e: Estado, busca: String, alBuscar: (String) -> Unit) = Column(Modifier.fillMaxSize()) {
    Campo(busca, alBuscar, "Buscar archivo", Modifier.padding(horizontal = 14.dp, vertical = 8.dp), Iconos.Buscar)
    val todos = e.archivos
    if (todos == null) { if ("archivos" in e.enCurso) Esperando() else Vacio("No se pudo leer. Toca actualizar."); return@Column }
    val salen = remember(todos, busca) { todos.filter { it.contains(busca.trim(), ignoreCase = true) } }
    if (salen.isEmpty()) Vacio("Ningún archivo se llama así.")
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = 14.dp)) {
        items(salen, key = { it }) { r ->
            Row(Modifier.fillMaxWidth().clickable(role = Role.Button) { e.abrirArchivo(r, false) }.heightIn(min = 46.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
                Icon(Iconos.Archivo, null, Modifier.size(17.dp), tint = color.suave)
                Ruta(r, Modifier.weight(1f))
            }
        }
    }
}

@Composable
fun PanelVisor(e: Estado, v: Visor) = Column(Modifier.fillMaxSize()) {
    val p = color
    val portapapeles = LocalClipboardManager.current
    val lineas = remember(v.texto) { v.texto.trimEnd('\n').lines() }
    Cabeza(v.ruta.substringAfterLast('/'), { e.panel = null }) {
        BotonIcono(Iconos.Copiar, "Copiar todo") { portapapeles.setText(AnnotatedString(v.texto)) }
        BotonIcono(Iconos.Lapiz, "Pedir un cambio aquí", color.acento) { e.preparar("En `${v.ruta}`: ") }
    }
    Mini(v.ruta + if (v.cortado) "  (solo el comienzo)" else "", Modifier.padding(horizontal = 14.dp, vertical = 4.dp), tamano = 11)
    if (v.cambios) Row(Modifier.padding(horizontal = 14.dp, vertical = 4.dp)) { Etiqueta("Ver el archivo completo", icono = Iconos.Archivo) { e.abrirArchivo(v.ruta, false) } }
    SelectionContainer(Modifier.weight(1f)) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 20.dp)) {
            itemsIndexed(lineas) { i, l ->
                Row(Modifier.fillMaxWidth()) {
                    if (!v.cambios) Text("${i + 1}", Modifier.width(44.dp).padding(end = 8.dp), color = p.suave, fontFamily = Mono, fontSize = 11.sp, lineHeight = 17.sp, textAlign = androidx.compose.ui.text.style.TextAlign.End)
                    Text(remember(l, p) { if (v.cambios) diferencia(l, p) else buildAnnotatedString { colorear(l, p) } }, Modifier.weight(1f).padding(start = if (v.cambios) 14.dp else 0.dp, end = 10.dp), color = p.texto, fontFamily = Mono, fontSize = 12.sp, lineHeight = 17.sp)
                }
            }
        }
    }
}
