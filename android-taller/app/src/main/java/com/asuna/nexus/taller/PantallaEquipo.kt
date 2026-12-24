package com.asuna.nexus.taller

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.ui.unit.dp

private val PARTES = listOf("Skills", "Agentes", "Plugins", "Conexiones", "Permisos")
private val ESPACIO = PaddingValues(horizontal = 14.dp, vertical = 8.dp)

/** Todo lo que Claude sabe usar, cada cosa con su interruptor. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PantallaEquipo(e: Estado, inicial: String = PARTES[0]) {
    var parte by rememberSaveable { mutableStateOf(inicial) }
    LaunchedEffect(parte) {
        when (parte) {
            "Plugins" -> if (e.plugins == null) e.cargarPlugins()
            "Conexiones" -> e.cargarConexiones()
            else -> if (e.equipo == null) e.cargarEquipo()
        }
    }
    Column(Modifier.fillMaxSize()) {
        FlowRow(Modifier.fillMaxWidth().padding(start = 14.dp, end = 14.dp, top = 8.dp), Arrangement.spacedBy(8.dp), Arrangement.spacedBy(6.dp)) { PARTES.forEach { p -> Etiqueta(p, p == parte) { parte = p } } }
        when (parte) {
            "Skills" -> Piezas(e, "skills", e.equipo?.skills, true)
            "Agentes" -> Piezas(e, "agentes", e.equipo?.agentes, false)
            "Plugins" -> Plugins(e)
            "Conexiones" -> Conexiones(e)
            else -> Permisos(e)
        }
    }
}

@Composable
private fun Piezas(e: Estado, que: String, todas: List<Pieza>?, skill: Boolean) = Column(Modifier.fillMaxSize()) {
    var busca by rememberSaveable(que) { mutableStateOf("") }
    if (todas == null) { if ("equipo" in e.enCurso) Esperando("Preguntándole a Claude…") else NoSePudo { e.cargarEquipo() }; return@Column }
    val salen = remember(todas, busca) { todas.filter { it.nombre.contains(busca.trim(), true) || it.descripcion.contains(busca.trim(), true) }.sortedBy { it.nombre } }
    Campo(busca, { busca = it }, "Buscar en ${todas.size} $que", Modifier.padding(ESPACIO), Iconos.Buscar)
    Mini("${todas.count { it.encendida }} de ${todas.size} encendid" + (if (skill) "as" else "os") + ". Lo apagado no gasta tokens.", Modifier.padding(horizontal = 14.dp), tamano = 11)
    LazyColumn(Modifier.fillMaxSize(), contentPadding = ESPACIO, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        if (salen.isEmpty()) item { Vacio("Nada con ese nombre.") }
        items(salen, key = { it.nombre }) { p ->
            // Las skills de un plugin solo se apagan apagando su plugin entero.
            val suelta = !skill || p.plugin.isEmpty()
            Opcional(p.nombre, listOfNotNull(p.descripcion.ifBlank { null }?.let { if (it.length > 150) it.take(147) + "…" else it }, if (suelta) null else "Va con el plugin ${p.plugin}: se apaga en Plugins.").joinToString("\n"), p.encendida, suelta && "equipo" !in e.enCurso) { e.encender(skill, p.nombre, it) }
        }
    }
}

@Composable
private fun NoSePudo(alReintentar: () -> Unit) = Column(Modifier.fillMaxWidth().padding(20.dp), Arrangement.spacedBy(10.dp)) { Mini("No se pudo leer."); Segundo("Intentar otra vez", alTocar = alReintentar) }

@Composable
private fun Plugins(e: Estado) {
    var busca by rememberSaveable { mutableStateOf("") }
    var repo by rememberSaveable { mutableStateOf("") }
    var poner by remember { mutableStateOf<Oferta?>(null) }
    var quitar by remember { mutableStateOf<Plugin?>(null) }
    var agregar by remember { mutableStateOf(false) }
    val libre = "plugins" !in e.enCurso
    LazyColumn(Modifier.fillMaxSize(), contentPadding = ESPACIO, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item { Titulo("instalados") }
        val puestos = e.plugins
        if (puestos == null) item { if ("verPlugins" in e.enCurso) Esperando() else NoSePudo { e.cargarPlugins() } }
        else {
            if (puestos.isEmpty()) item { Vacio("Todavía no hay plugins.") }
            items(puestos, key = { "p" + it.id }) { p ->
                Carta {
                    Opcional(p.id.substringBefore('@'), listOf(p.id.substringAfter('@', ""), p.version).filter { it.isNotBlank() }.joinToString(" · "), p.encendido, libre) { e.plugin(if (it) "encender" else "apagar", p.id) }
                    if (p.propio) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { Etiqueta("Actualizar", icono = Iconos.Refrescar) { if (libre) e.plugin("actualizar", p.id) }; Etiqueta("Quitar", icono = Iconos.Basura) { quitar = p } }
                }
            }
        }
        if (!libre) item { Esperando("Trabajando… puede tardar un minuto.") }
        item { Titulo("buscar plugins") }
        item { Campo(busca, { busca = it }, "Para qué lo quieres", icono = Iconos.Buscar) { if (busca.isNotBlank()) e.buscarPlugins(busca.trim()) } }
        item { Segundo(if ("buscar" in e.enCurso) "Buscando…" else "Buscar", Modifier.fillMaxWidth(), busca.isNotBlank() && "buscar" !in e.enCurso) { e.buscarPlugins(busca.trim()) } }
        val hay = e.ofertas
        if (hay != null && hay.isEmpty()) item { Vacio("Ninguno con ese nombre. Prueba otra palabra, en inglés suele haber más.") }
        items(hay.orEmpty(), key = { "o" + it.id }) { o ->
            Carta {
                Mini(o.nombre, tinta = color.texto, tamano = 14, negrita = true)
                if (o.descripcion.isNotBlank()) Mini(o.descripcion, lineas = 4)
                Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
                    Mini(o.tienda + if (o.instalaciones > 0) " · ${corto(o.instalaciones.toLong())} instalaciones" else "", Modifier.weight(1f), tamano = 11)
                    if (o.puesto) Mini("✓ instalado", tinta = Verde) else Principal("Instalar", activo = libre) { poner = o }
                }
            }
        }
        item { Titulo("agregar otra tienda") }
        item { Campo(repo, { repo = it }, "dueño/nombre de GitHub") }
        item { Segundo("Agregar tienda", Modifier.fillMaxWidth(), libre && Regex("[\\w.-]+/[\\w.-]+").matches(repo.trim())) { agregar = true } }
    }
    poner?.let { o -> Confirmar("Instalar ${o.nombre}", "Es código de otra persona (${o.tienda}) y podrá ejecutarse en tu servidor. Instálalo solo si confías. También puede gastar más tokens.", "Instalar", { e.plugin("instalar", o.id) }) { poner = null } }
    quitar?.let { p -> Confirmar("Quitar ${p.id.substringBefore('@')}", "Se quitan también sus skills y agentes. Puedes volver a instalarlo.", "Quitar", { e.plugin("quitar", p.id) }) { quitar = null } }
    if (agregar) Confirmar("Agregar tienda", "Se bajará la lista de plugins de ${repo.trim()} en GitHub. No instala nada todavía.", "Agregar", { e.tienda(repo); repo = "" }) { agregar = false }
}

@Composable
private fun Conexiones(e: Estado) = LazyColumn(Modifier.fillMaxSize(), contentPadding = ESPACIO, verticalArrangement = Arrangement.spacedBy(8.dp)) {
    val todas = e.conexiones
    val libre = "conexiones" !in e.enCurso
    item { Mini("Programas y servicios que Claude puede usar.", tamano = 11) }
    if (todas == null) item { if ("verConexiones" in e.enCurso) Esperando("Preguntándole a Claude…") else NoSePudo { e.cargarConexiones() } }
    else if (todas.isEmpty()) item { Vacio("No hay conexiones.") }
    items(todas.orEmpty(), key = { it.nombre }) { c ->
        val (dice, tinta) = when (c.estado) {
            "connected" -> "● conectada" to Verde
            "disabled" -> "○ apagada" to color.suave
            "needs-auth" -> "! falta autorizarla en claude.ai, Ajustes, Conectores" to Ambar
            "pending" -> "… conectando" to Ambar
            else -> "✗ no conecta" to Rojo
        }
        Carta {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), Arrangement.spacedBy(3.dp)) { Mini(c.nombre, tinta = color.texto, tamano = 14); Mini(dice, tinta = tinta) }
                if (c.estado == "failed") BotonIcono(Iconos.Refrescar, "Reconectar ${c.nombre}", activo = libre) { e.conexion(c.nombre, "reconectar") }
                Interruptor("Usar ${c.nombre}", c.estado != "disabled", libre) { e.conexion(c.nombre, if (it) "encender" else "apagar") }
            }
        }
    }
}

@Composable
private fun Permisos(e: Estado) = LazyColumn(Modifier.fillMaxSize(), contentPadding = ESPACIO, verticalArrangement = Arrangement.spacedBy(8.dp)) {
    val libre = "ajustes" !in e.enCurso
    item { Titulo("cuánto pregunta") }
    items(MODOS, key = { it.first }) { (id, nombre, explica) -> Elegible(nombre, explica, id == e.vivo.ajustes.modo, libre) { if (id != e.vivo.ajustes.modo) e.ajustar(modo = id) } }
    item { Titulo("ya no pregunta por") }
    val reglas = e.equipo?.permisos
    if (reglas == null) item { if ("equipo" in e.enCurso) Esperando() else NoSePudo { e.cargarEquipo() } }
    else if (reglas.isEmpty()) item { Vacio("Nada todavía. Aquí sale lo que apruebes para siempre.") }
    items(reglas.orEmpty(), key = { "r$it" }) { r ->
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Mini(r, Modifier.weight(1f), tinta = color.texto, mono = true)
            BotonIcono(Iconos.Basura, "Volver a preguntar por $r", activo = "equipo" !in e.enCurso) { e.olvidarRegla(r) }
        }
    }
}
