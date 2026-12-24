package com.asuna.nexus.taller

import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.width
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlinx.coroutines.delay

@Composable
fun PantallaChat(e: Estado, manos: Manos) = BoxWithConstraints(Modifier.fillMaxSize()) {
    val alto = maxHeight
    val l = remember(e.mensajes) { renglones(e.mensajes) }
    val piden = remember(l) { pendientes(l) }
    Column(Modifier.fillMaxSize()) {
        Conversacion(e, l, e.vivo.trabajando && piden.isEmpty(), Modifier.weight(1f))
        piden.firstOrNull()?.let { m -> Pide(e, m, piden.size, Modifier.heightIn(max = alto * 0.62f)) }
        when {
            e.dictado.oyendo -> Dictando(e)
            e.manosLibres -> ManosLibres(e)
            else -> Compositor(e, manos)
        }
    }
}

// ── La conversación ──

private val MIA = RoundedCornerShape(18.dp, 18.dp, 5.dp, 18.dp)
private val SUYA = RoundedCornerShape(18.dp, 18.dp, 18.dp, 5.dp)
private val RELOJ = SimpleDateFormat("h:mm a", Locale("es", "CO"))

@Composable
private fun Conversacion(e: Estado, l: List<Renglon>, trabajando: Boolean, modifier: Modifier = Modifier) {
    val lista = rememberLazyListState()
    val grupos = remember(l) { agrupar(l.filter { it.m.tipo !in PIDEN || it.respuesta != null }).asReversed() }
    val parcial = e.parcial
    // Baja sola solo si el Owner está leyendo lo último: si subió a mirar algo, no se lo mueve.
    LaunchedEffect(grupos.firstOrNull()?.last()?.m?.n) { if (lista.firstVisibleItemIndex < 3) lista.scrollToItem(0) }
    if (grupos.isEmpty() && parcial.isEmpty() && !trabajando) return Bienvenida(e, modifier)
    LazyColumn(modifier.fillMaxWidth(), lista, PaddingValues(horizontal = 10.dp, vertical = 12.dp), reverseLayout = true, verticalArrangement = Arrangement.spacedBy(7.dp, Alignment.Bottom)) {
        if (parcial.isNotEmpty()) item("parcial") { Globo(false) { Escrito(escribiendose(parcial) + "▌") } }
        else if (trabajando && grupos.firstOrNull()?.let { resumen(it, true).va } != true) item("trabajando") { Escribiendo() }
        items(grupos, key = { it[0].m.n }, contentType = { it[0].m.tipo }) { g ->
            if (esPaso(g[0].m)) Pasos(g, trabajando && g === grupos.first()) else UnMensaje(g[0])
        }
    }
}

/** Una burbuja: las del Owner a la derecha, las de Asuna a la izquierda. */
@Composable
private fun Globo(mio: Boolean, t: Long = 0, contenido: @Composable ColumnScope.() -> Unit) =
    Row(Modifier.fillMaxWidth().padding(start = if (mio) 52.dp else 0.dp, end = if (mio) 0.dp else 30.dp), if (mio) Arrangement.End else Arrangement.Start) {
        Column(Modifier.weight(1f, fill = false).clip(if (mio) MIA else SUYA).background(if (mio) color.hondo else color.carta).padding(horizontal = 13.dp, vertical = 9.dp), Arrangement.spacedBy(5.dp)) {
            contenido()
            if (t > 0) Mini(RELOJ.format(Date(t)), Modifier.align(Alignment.End), tinta = if (mio) color.texto.copy(alpha = 0.75f) else color.suave, tamano = 11)
        }
    }

@Composable
private fun Escribiendo() {
    val paso by rememberInfiniteTransition(label = "escribiendo").animateFloat(0f, 3f, infiniteRepeatable(tween(1100, easing = LinearEasing)), label = "punto")
    Row(Modifier.clip(SUYA).background(color.carta).padding(horizontal = 16.dp, vertical = 15.dp).semantics { contentDescription = "Asuna está escribiendo" }, Arrangement.spacedBy(5.dp)) {
        repeat(3) { i -> Box(Modifier.size(8.dp).graphicsLayer { alpha = if (paso.toInt() == i) 1f else 0.35f }.clip(CircleShape).background(color.acento)) }
    }
}

@Composable
private fun Bienvenida(e: Estado, modifier: Modifier) = Column(modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 10.dp, vertical = 14.dp), Arrangement.spacedBy(8.dp, Alignment.Bottom)) {
    Image(painterResource(R.drawable.asuna), null, Modifier.align(Alignment.CenterHorizontally).size(104.dp).clip(CircleShape))
    Hueco(10)
    Globo(false) { Escrito("¡Hola! 👋 ¿Qué le cambiamos a tu bot?\n\nEscríbeme, háblame o mándame fotos y videos. Primero lo pruebo en una copia, sin tocar el bot en vivo.") }
    e.apariencia.rapidos.forEach { r ->
        Row(Modifier.clip(CircleShape).border(1.dp, color.barra, CircleShape).clickable(role = Role.Button) { e.enviar(r.pedido) }.heightIn(min = 44.dp).padding(horizontal = 18.dp), verticalAlignment = Alignment.CenterVertically) { Mini(r.nombre, tinta = color.acento, tamano = 15) }
    }
}

@Composable
private fun UnMensaje(r: Renglon) {
    val m = r.m
    when (m.tipo) {
        "usuario" -> Globo(true, m.t) {
            if (m.adjuntos.isNotEmpty()) Adjuntos(m.adjuntos)
            if (m.texto.isNotEmpty()) SelectionContainer { Text(m.texto, color = color.texto, style = MaterialTheme.typography.bodyMedium, fontSize = 15.sp, lineHeight = 21.sp) }
        }
        "claude" -> Globo(false, m.t) { SelectionContainer { Escrito(m.texto) } }
        "plan" -> Globo(false, m.t) { Respondido(if (r.respuesta?.si == true) "Plan aprobado" else "Plan sin aprobar", r.respuesta?.si == true); Plegado("Ver el plan") { Escrito(m.texto) } }
        "pregunta" -> Globo(false, m.t) {
            m.preguntas.forEach { p -> Column { Mini(p.pregunta, tamano = 13); Mini(r.respuesta?.respuestas?.get(p.pregunta) ?: "Sin respuesta", tinta = color.texto, tamano = 15, negrita = true) } }
        }
        "turno" -> Mini("${tiempo(m.segundos)} · ${corto(m.tokens.nuevos)} tokens", Modifier.padding(start = 10.dp, bottom = 6.dp), tamano = 11)
        "error" -> Globo(false, m.t) { Mini("⚠️ ${m.texto}", tinta = Rojo, tamano = 14) }
        else -> if (m.texto.isNotEmpty()) Mini(m.texto, Modifier.fillMaxWidth().padding(vertical = 4.dp), tamano = 12)
    }
}

/** Lo que Claude hizo por dentro, en un renglón. Al tocarlo salen los pasos, y cada paso con su detalle. */
@Composable
private fun Pasos(l: List<Renglon>, vivo: Boolean) {
    var abierto by rememberSaveable { mutableStateOf(false) }
    val r = remember(l, vivo) { resumen(l, vivo) }
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(7.dp)) {
        Row(Modifier.clip(CircleShape).clickable(onClickLabel = if (abierto) "Ocultar los pasos" else "Ver los pasos", role = Role.Button) { abierto = !abierto }.heightIn(min = 40.dp).padding(horizontal = 10.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
            if (r.va) CircularProgressIndicator(Modifier.size(14.dp), color = color.acento, strokeWidth = 2.dp)
            else Icon(if (r.fallos > 0) Iconos.Lista else Iconos.Visto, null, Modifier.size(16.dp), tint = if (r.fallos > 0) Ambar else Verde)
            Mini(r.texto, Modifier.weight(1f, fill = false), tinta = if (r.va) color.texto else color.suave, tamano = 13, lineas = 1)
            if (r.mas > 0) Mini("+${r.mas}", tinta = Verde)
            if (r.menos > 0) Mini("−${r.menos}", tinta = Rojo)
            Icon(if (abierto) Iconos.Arriba else Iconos.Abajo, null, Modifier.size(16.dp), tint = color.suave)
        }
        if (abierto) l.forEach { x ->
            when (x.m.tipo) {
                "accion" -> Accion(x.m, x.resultado)
                "permiso" -> Respondido((if (x.respuesta?.si == true) "Aprobaste: " else "No aprobaste: ") + x.m.titulo.ifEmpty { x.m.herramienta } + if (x.respuesta?.siempre?.isNotEmpty() == true) " (siempre)" else "", x.respuesta?.si == true)
                else -> if (x.m.texto.isNotEmpty()) Escrito(x.m.texto, Modifier.padding(horizontal = 10.dp))
            }
        }
    }
}

fun tiempo(s: Int) = if (s < 60) "$s s" else "${s / 60} min ${s % 60} s"

@Composable
private fun Respondido(dice: String, si: Boolean) = Row(Modifier.padding(horizontal = 4.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
    Icon(if (si) Iconos.Visto else Iconos.Cerrar, null, Modifier.size(15.dp), tint = if (si) Verde else Rojo)
    Mini(dice, tamano = 13, lineas = 3)
}

@Composable
private fun Plegado(nombre: String, contenido: @Composable () -> Unit) {
    var abierto by rememberSaveable { mutableStateOf(false) }
    Mini(if (abierto) "Ocultar" else nombre, Modifier.clip(Chico).clickable(role = Role.Button) { abierto = !abierto }.padding(vertical = 6.dp), tinta = color.acento, tamano = 14)
    if (abierto) contenido()
}

/** Lo que hizo Claude con una herramienta: el título, y al tocar, todo el detalle. */
@Composable
private fun Accion(m: Mensaje, fin: Mensaje?) {
    var abierto by rememberSaveable { mutableStateOf(false) }
    val p = color
    val mas = remember(m) { m.cambio.lines().count { it.startsWith("+") } }
    val menos = remember(m) { m.cambio.lines().count { it.startsWith("-") } }
    Column(Modifier.fillMaxWidth().clip(Redondo).background(color.carta).border(1.dp, if (fin?.error == true) Rojo else color.borde, Redondo).clickable(role = Role.Button) { abierto = !abierto }.padding(horizontal = 12.dp, vertical = 10.dp), Arrangement.spacedBy(8.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(9.dp), verticalAlignment = Alignment.CenterVertically) {
            if (fin == null) CircularProgressIndicator(Modifier.size(12.dp), color = color.acento, strokeWidth = 2.dp)
            else Icon(if (fin.error) Iconos.Cerrar else Iconos.Visto, if (fin.error) "Falló" else "Hecho", Modifier.size(15.dp), tint = if (fin.error) Rojo else Verde)
            Mini(m.titulo.ifEmpty { m.herramienta }, Modifier.weight(1f), tinta = color.texto, tamano = 13, lineas = if (abierto) 8 else 2)
            if (mas > 0) Mini("+$mas", tinta = Verde)
            if (menos > 0) Mini("−$menos", tinta = Rojo)
            Icon(if (abierto) Iconos.Arriba else Iconos.Abajo, if (abierto) "Ocultar detalle" else "Ver detalle", Modifier.size(18.dp), tint = color.suave)
        }
        if (m.cambio.isNotEmpty()) CajaCodigo(remember(m, abierto, p) { diferencia(m.cambio, p, if (abierto) 400 else 6) })
        if (abierto) {
            if (m.detalle.isNotBlank()) Codigo(m.detalle)
            if (m.cortado) Mini("Es más largo de lo que se ve aquí.", tamano = 11)
            if (!fin?.salida.isNullOrBlank()) { Mini("Resultado", tamano = 11); CajaCodigo(androidx.compose.ui.text.AnnotatedString(fin!!.salida)) }
        }
    }
}

@Composable
private fun Adjuntos(l: List<Ficha>) = Row(Modifier.horizontalScroll(rememberScrollState()), Arrangement.spacedBy(8.dp)) {
    l.forEach { f ->
        val mini = remember(f.mini) { if (f.mini.isEmpty()) null else runCatching { Base64.decode(f.mini, Base64.DEFAULT).let { BitmapFactory.decodeByteArray(it, 0, it.size) }?.asImageBitmap() }.getOrNull() }
        if (mini != null) Image(mini, f.nombre, Modifier.size(84.dp).clip(Chico), contentScale = ContentScale.Crop)
        else Etiqueta(f.nombre, icono = Iconos.deClase(f.clase), tinta = color.texto, modifier = Modifier.widthIn(max = 220.dp))
    }
}

// ── Lo que Claude necesita del Owner ──

@Composable
private fun Pide(e: Estado, m: Mensaje, cuantos: Int, modifier: Modifier) = Column(
    modifier.fillMaxWidth().padding(start = 10.dp, end = 10.dp, bottom = 4.dp).clip(SUYA).background(color.carta).border(1.5.dp, Ambar, SUYA).padding(14.dp), Arrangement.spacedBy(10.dp),
) {
    val libre = !e.ocupado
    val elegidas = remember(m.id) { mutableStateMapOf<String, Set<String>>() }
    val otras = remember(m.id) { mutableStateMapOf<String, String>() }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(when (m.tipo) { "pregunta" -> Iconos.Pregunta; "plan" -> Iconos.Lista; else -> Iconos.Escudo }, null, Modifier.size(19.dp), tint = Ambar)
        Mini(when (m.tipo) { "pregunta" -> "Una pregunta"; "plan" -> "Este es mi plan"; else -> "¿Me dejas hacer esto?" }, Modifier.weight(1f), tinta = color.texto, tamano = 16, negrita = true)
        if (cuantos > 1) Mini("1 de $cuantos")
    }
    Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()), Arrangement.spacedBy(9.dp)) {
        when (m.tipo) {
            "plan" -> Escrito(m.texto)
            "pregunta" -> m.preguntas.forEach { p ->
                Text(p.pregunta, color = color.texto, style = MaterialTheme.typography.bodyMedium)
                if (p.varias) Mini("Puedes elegir varias.", tamano = 11)
                val van = elegidas[p.pregunta].orEmpty()
                p.opciones.forEach { o ->
                    Elegible(o.nombre, o.explica, o.nombre in van, libre) {
                        elegidas[p.pregunta] = if (p.varias) (if (o.nombre in van) van - o.nombre else van + o.nombre) else setOf(o.nombre)
                        if (!p.varias) otras.remove(p.pregunta)
                    }
                }
                Campo(otras[p.pregunta].orEmpty(), { otras[p.pregunta] = it; if (!p.varias && it.isNotBlank()) elegidas.remove(p.pregunta) }, "Otra respuesta", lineas = 4)
            }
            else -> {
                Text(m.titulo.ifEmpty { m.herramienta }, color = color.texto, style = MaterialTheme.typography.bodyMedium)
                if (m.detalle.isNotBlank()) Codigo(m.detalle, entero = true)
                if (m.cambio.isNotBlank()) { val p = color; CajaCodigo(remember(m, p) { diferencia(m.cambio, p) }, entero = true) }
                if (m.cortado) Text("⚠️ Es más largo de lo que se ve aquí. Si dudas, recházalo y pide que lo haga en partes.", color = Ambar, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
    when (m.tipo) {
        "pregunta" -> {
            fun de(p: Pregunta) = (elegidas[p.pregunta].orEmpty() + listOfNotNull(otras[p.pregunta]?.trim()?.ifEmpty { null })).joinToString(", ")
            Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
                Segundo("No responder", Modifier.weight(1f), libre) { e.responder(m.id, false) }
                Principal("Responder", Modifier.weight(1f), libre && m.preguntas.all { de(it).isNotEmpty() }) { e.responder(m.id, true, m.preguntas.associate { it.pregunta to de(it) }) }
            }
        }
        "plan" -> Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
            Segundo("Cámbialo", Modifier.weight(1f), libre) { e.responder(m.id, false) }
            Principal("Sí, hazlo", Modifier.weight(1f), libre) { e.responder(m.id, true) }
        }
        else -> {
            Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
                Segundo("No", Modifier.weight(1f), libre) { e.responder(m.id, false) }
                Principal("Sí, hazlo", Modifier.weight(1f), libre) { e.responder(m.id, true) }
            }
            if (m.siempre.isNotEmpty()) Column(Modifier.fillMaxWidth().clip(Chico).clickable(enabled = libre, role = Role.Button) { e.responder(m.id, true, siempre = true) }.padding(6.dp)) {
                Mini("Sí, y no volver a preguntar por:", tinta = color.acento, tamano = 14, negrita = true)
                Mini(m.siempre, tinta = color.texto, tamano = 12, lineas = 3, mono = true)
            }
        }
    }
}

// ── Escribir, adjuntar y hablar ──

@Composable
private fun Redondito(icono: ImageVector, nombre: String, fondo: androidx.compose.ui.graphics.Color, tinta: androidx.compose.ui.graphics.Color, activo: Boolean = true, alTocar: () -> Unit) =
    Box(Modifier.size(50.dp).clip(CircleShape).background(if (activo) fondo else fondo.copy(alpha = 0.35f)).clickable(activo, role = Role.Button, onClick = alTocar).semantics { contentDescription = nombre }, Alignment.Center) { Icon(icono, null, Modifier.size(22.dp), tint = tinta) }

@Composable
private fun Compositor(e: Estado, manos: Manos) = Column(Modifier.fillMaxWidth().padding(top = 4.dp, bottom = 8.dp), Arrangement.spacedBy(8.dp)) {
    val busca = buscando(e.borrador)
    if (busca != null) Sugerencias(e, busca)
    if (e.subidas.isNotEmpty()) Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp), Arrangement.spacedBy(8.dp)) { e.subidas.forEach { s -> Subiendo(s) { e.quitarSubida(s.clave) } } }
    val hay = e.borrador.isNotBlank() || e.subidas.isNotEmpty()
    Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp), Arrangement.spacedBy(8.dp), Alignment.Bottom) {
        Row(Modifier.weight(1f).clip(CAJA).background(color.carta).border(1.dp, color.borde, CAJA).heightIn(min = 50.dp), verticalAlignment = Alignment.Bottom) {
            Mas(e, manos)
            Escritura(e.borrador, { e.borrador = it }, Modifier.weight(1f).padding(top = 14.dp, bottom = 14.dp))
            Uso(e)
            if (hay) BotonIcono(Iconos.Micro, "Seguir hablando", color.acento) { manos.hablar() }
        }
        if (e.vivo.trabajando && !hay) Redondito(Iconos.Parar, "Detener a Claude", Rojo, color.fondo, "parar" !in e.enCurso) { e.parar() }
        if (hay) Redondito(Iconos.Enviar, "Enviar", color.barra, color.sobre, !e.ocupado && e.conectado) { e.enviar(e.borrador, delBorrador = true) }
        else Redondito(Iconos.Micro, "Hablar", color.barra, color.sobre) { manos.hablar() }
    }
}

/** El círculo de uso, como en Claude: cuánto va lleno de memoria el chat. Al tocarlo muestra también el plan. */
@Composable
private fun Uso(e: Estado) = Box {
    var abierto by remember { mutableStateOf(false) }
    val lleno = e.vivo.uso?.alDia()?.porcentaje
    val tinta = when { (lleno ?: 0) >= 90 -> Rojo; (lleno ?: 0) >= 75 -> Ambar; else -> color.acento }
    val riel = color.borde
    Box(Modifier.size(48.dp).clip(CircleShape).clickable(role = Role.Button) { abierto = true }.semantics { contentDescription = "Uso" + if (lleno == null) "" else ", sesión actual al $lleno %" }, Alignment.Center) {
        Canvas(Modifier.size(30.dp)) {
            val g = 3.dp.toPx()
            val lado = Size(size.width - g, size.height - g)
            drawArc(riel, 0f, 360f, false, Offset(g / 2, g / 2), lado, style = Stroke(g))
            if (lleno != null && lleno > 0) drawArc(tinta, -90f, 3.6f * lleno.coerceAtMost(100), false, Offset(g / 2, g / 2), lado, style = Stroke(g, cap = StrokeCap.Round))
        }
        Mini(lleno?.toString() ?: "–", tinta = color.texto, tamano = 10, negrita = true, lineas = 1)
    }
    DropdownMenu(abierto, { abierto = false }, containerColor = color.carta) {
        Box(Modifier.width(290.dp).padding(horizontal = 8.dp)) { Medidores(e.vivo) }
        DropdownMenuItem({ Mini("Ver todo el consumo", tinta = color.acento, tamano = 14, negrita = true) }, { abierto = false; e.ir(Pestana.CONSUMO) })
    }
}

private val CAJA = RoundedCornerShape(25.dp)

/** El botón +: adjuntar, los pedidos rápidos del Owner y los comandos de Claude. */
@Composable
private fun Mas(e: Estado, manos: Manos) = Box {
    var abierto by remember { mutableStateOf(false) }
    @Composable fun uno(icono: ImageVector, nombre: String, alTocar: () -> Unit) = DropdownMenuItem({ Mini(nombre, tinta = color.texto, tamano = 15) }, { abierto = false; alTocar() }, leadingIcon = { Icon(icono, null, Modifier.size(21.dp), tint = color.acento) })
    BotonIcono(Iconos.Mas, "Adjuntar y más", color.texto) { abierto = true }
    DropdownMenu(abierto, { abierto = false }, containerColor = color.carta) {
        uno(Iconos.Foto, "Fotos y videos") { manos.fotos() }
        uno(Iconos.Archivo, "Audios y archivos") { manos.archivos() }
        uno(Iconos.Lista, "Comandos y agentes") { e.borrador = "/" }
        if (!e.vivo.trabajando) e.apariencia.rapidos.forEach { r -> uno(Iconos.Chat, r.nombre) { e.enviar(r.pedido) } }
    }
}

/** Cuadro para escribir. Cuando el texto llega de fuera (dictado, un comando) el cursor queda al final. */
@Composable
private fun Escritura(valor: String, alCambiar: (String) -> Unit, modifier: Modifier) {
    var campo by remember { mutableStateOf(TextFieldValue(valor, TextRange(valor.length))) }
    if (campo.text != valor) campo = TextFieldValue(valor, TextRange(valor.length))
    Box(modifier) {
        if (valor.isEmpty()) Mini("Mensaje", tamano = 15, lineas = 1)
        BasicTextField(
            campo, { campo = it; if (it.text != valor) alCambiar(it.text) }, Modifier.fillMaxWidth().semantics { contentDescription = "Mensaje para Claude" }, maxLines = 7, cursorBrush = SolidColor(color.acento),
            textStyle = MaterialTheme.typography.bodyMedium.copy(color = color.texto, fontSize = 15.sp), keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
    }
}

/** Comandos, skills y agentes que empiezan como lo escrito después de "/". */
@Composable
private fun Sugerencias(e: Estado, busca: String) {
    LaunchedEffect(Unit) { if (e.equipo == null) e.cargarEquipo() }
    val q = e.equipo
    if (q == null) { if ("equipo" in e.enCurso) Esperando("Buscando comandos…"); return }
    val salen = remember(q, busca) {
        val c = q.comandos.map { Triple("/${it.nombre}", it.descripcion, "/${it.nombre} ") } + q.agentes.filter { it.encendida }.map { Triple("@${it.nombre}", it.descripcion, "Usa el agente ${it.nombre} para ") }
        c.filter { busca in it.first.lowercase() }.sortedBy { !it.first.drop(1).lowercase().startsWith(busca) }.take(40)
    }
    if (salen.isEmpty()) return
    LazyColumn(Modifier.fillMaxWidth().heightIn(max = 230.dp)) {
        items(salen, key = { it.first }) { (nombre, explica, pone) ->
            Column(Modifier.fillMaxWidth().clickable(role = Role.Button) { e.borrador = pone }.padding(horizontal = 14.dp, vertical = 8.dp)) { Mini(nombre, tinta = color.acento, tamano = 13, negrita = true, lineas = 1); if (explica.isNotBlank()) Mini(explica, tamano = 11, lineas = 1) }
        }
    }
}

@Composable
private fun Subiendo(s: Subida, alQuitar: () -> Unit) = Row(Modifier.clip(Chico).background(color.fondo).border(1.dp, if (s.id != null) color.barra else color.borde, Chico).padding(start = 8.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
    val mini = s.mini
    if (mini != null) Image(mini.asImageBitmap(), null, Modifier.size(34.dp).clip(Chico), contentScale = ContentScale.Crop) else Icon(Iconos.deClase(s.clase), null, Modifier.size(20.dp), tint = color.acento)
    Column(Modifier.widthIn(max = 130.dp)) { Mini(s.nombre, tinta = color.texto, lineas = 1); Mini(if (s.id != null) "listo" else "subiendo ${(s.avance * 100).toInt()} %", tamano = 10) }
    BotonIcono(Iconos.Cerrar, "Quitar ${s.nombre}", alTocar = alQuitar)
}

/** Mientras el Owner habla: lo que se va entendiendo, la onda de su voz y qué hacer al terminar. */
@Composable
private fun Dictando(e: Estado) = Column(Modifier.fillMaxWidth().background(color.carta).border(1.dp, color.barra).padding(12.dp), Arrangement.spacedBy(10.dp)) {
    val vista = LocalView.current
    DisposableEffect(vista) { vista.keepScreenOn = true; onDispose { vista.keepScreenOn = false } }
    val texto = juntar(e.borrador, e.dictado.texto)
    val rollo = rememberScrollState()
    LaunchedEffect(texto) { rollo.scrollTo(rollo.maxValue) }
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(9.dp).clip(CircleShape).background(Rojo))
        Mini("Te escucho", Modifier.weight(1f), tinta = color.texto, tamano = 13, negrita = true)
        Etiqueta("Manos libres", e.manosLibres, Iconos.Altavoz) { e.cambiarManosLibres() }
    }
    Column(Modifier.fillMaxWidth().heightIn(min = 52.dp, max = 170.dp).verticalScroll(rollo)) {
        if (texto.isBlank()) Mini("Habla normal. Di «nueva línea» para saltar de renglón.", tamano = 13)
        else Text(texto, color = color.texto, style = MaterialTheme.typography.bodyLarge)
    }
    Onda(e.dictado)
    if (e.manosLibres) Mini("Se envía solo cuando te quedas callado. Los permisos siempre se tocan con el dedo.", tamano = 11)
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        Redondito(Iconos.Cerrar, "Descartar lo dictado", color.fondo, color.texto) { e.cancelarDictado() }
        Segundo("Revisar", Modifier.weight(1f)) { e.manosLibres = false; e.terminarDictado(mandar = false) }
        Principal("Enviar", Modifier.weight(1f), texto.isNotBlank()) { e.terminarDictado(mandar = true) }
    }
}

@Composable
private fun Onda(d: Dictado) {
    val tinta = color.acento
    val niveles = remember { mutableStateListOf<Float>().apply { repeat(48) { add(0f) } } }
    LaunchedEffect(d) { while (true) { niveles.removeAt(0); niveles.add(d.nivel); delay(70) } }
    Canvas(Modifier.fillMaxWidth().height(36.dp).semantics { contentDescription = "Volumen de tu voz" }) {
        val paso = size.width / niveles.size
        val ancho = paso * 0.55f
        niveles.forEachIndexed { i, n ->
            val alto = maxOf(ancho, size.height * n)
            drawRoundRect(tinta, Offset(i * paso, (size.height - alto) / 2), Size(ancho, alto), CornerRadius(ancho / 2))
        }
    }
}

@Composable
private fun ManosLibres(e: Estado) = Row(Modifier.fillMaxWidth().background(color.carta).border(1.dp, color.barra).padding(start = 14.dp, end = 6.dp, top = 6.dp, bottom = 6.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
    Icon(Iconos.Altavoz, null, Modifier.size(20.dp), tint = color.acento)
    Mini("Manos libres · " + if (e.voz.hablando) "leyendo la respuesta" else if (e.vivo.trabajando) "Claude está trabajando" else "en pausa", Modifier.weight(1f), tinta = color.texto, tamano = 13)
    if (!e.vivo.trabajando) Redondito(Iconos.Micro, "Hablar ya", color.fondo, color.acento) { e.dictar() }
    BotonIcono(Iconos.Cerrar, "Salir de manos libres", color.texto) { e.cancelarDictado() }
}
