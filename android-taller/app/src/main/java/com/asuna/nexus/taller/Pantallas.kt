package com.asuna.nexus.taller

import android.Manifest
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Lo que pide ayuda al teléfono: elegir archivos y el permiso del micrófono. Vive arriba de todo para no perder la respuesta si la app se bloquea. */
class Manos(val fotos: () -> Unit, val archivos: () -> Unit, val hablar: () -> Unit)

@Composable
fun App(e: Estado, alPedirHuella: () -> Unit) = Tema(e.apariencia) {
    val llegan = { u: List<Uri> -> e.eligiendo = false; e.adjuntar(u) }
    val fotos = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(10), llegan)
    val archivos = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments(), llegan)
    val micro = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { si ->
        e.eligiendo = false
        if (si) e.dictar() else { e.cancelarDictado(); e.aviso = "Sin permiso no puedo oírte. Actívalo en los ajustes del teléfono: Aplicaciones, Taller de Asuna, Permisos, Micrófono." }
    }
    val manos = remember(e) {
        Manos(
            { e.eligiendo = true; fotos.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo)) },
            { e.eligiendo = true; archivos.launch(arrayOf("*/*")) },
            { if (e.dictado.permitido) e.dictar() else { e.eligiendo = true; micro.launch(Manifest.permission.RECORD_AUDIO) } },
        )
    }
    when (e.pantalla) {
        Pantalla.ENTRAR -> Entrar("entrar" in e.enCurso, e.aviso, e::entrar)
        Pantalla.BLOQUEADA -> { LaunchedEffect(Unit) { alPedirHuella() }; Bloqueada(alPedirHuella) }
        Pantalla.CHAT -> Marco(e, manos)
    }
}

@Composable
private fun Portada(contenido: @Composable ColumnScope.() -> Unit) = Column(
    Modifier.fillMaxSize().background(color.fondo).background(Brush.verticalGradient(listOf(color.hondo.copy(alpha = 0.55f), color.fondo))).safeDrawingPadding().verticalScroll(rememberScrollState()).padding(28.dp),
    verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally,
) {
    Image(painterResource(R.drawable.asuna), null, Modifier.size(112.dp).clip(CircleShape))
    Hueco(16)
    Text("Taller de Asuna", color = color.texto, fontSize = 27.sp, fontWeight = FontWeight.Black)
    Text("Cambia tu bot hablando con Claude", color = color.suave, textAlign = TextAlign.Center)
    Hueco(28)
    contenido()
}

@Composable
fun Entrar(ocupado: Boolean, aviso: String?, alEntrar: (String) -> Unit) = Portada {
    var clave by remember { mutableStateOf("") }
    val ya = { if (!ocupado && clave.isNotBlank()) alEntrar(clave.trim()) }
    OutlinedTextField(
        clave, { clave = it }, Modifier.fillMaxWidth(), label = { Text("Clave del taller") }, singleLine = true, visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Go), keyboardActions = KeyboardActions(onGo = { ya() }), shape = Redondo,
        colors = OutlinedTextFieldDefaults.colors(unfocusedBorderColor = color.borde, focusedLabelColor = color.acento, unfocusedLabelColor = color.suave),
    )
    if (aviso != null) Text(aviso, color = Ambar, modifier = Modifier.padding(top = 10.dp))
    Hueco(16)
    Principal(if (ocupado) "Entrando…" else "Entrar", Modifier.fillMaxWidth(), !ocupado && clave.isNotBlank()) { ya() }
}

@Composable
fun Bloqueada(alPedirHuella: () -> Unit) = Portada { Principal("Abrir con mi huella", Modifier.fillMaxWidth(), alTocar = alPedirHuella) }

@Composable
private fun Marco(e: Estado, manos: Manos) {
    BackHandler(e.panel != null || e.pestana != Pestana.CHAT) { e.volver() }
    CompositionLocalProvider(LocalVistas provides e.vistas) { Box(Modifier.fillMaxSize().background(color.fondo).safeDrawingPadding()) {
        when (e.panel) {
            Panel.MENU -> PanelMenu(e)
            Panel.AJUSTES -> PanelAjustes(e)
            Panel.APARIENCIA -> PanelApariencia(e)
            Panel.VISOR -> e.visor?.let { PanelVisor(e, it) }
            null -> if (e.pestana == Pestana.CHAT) Column(Modifier.fillMaxSize()) {
                Encabezado(e)
                Novedades(e)
                PantallaChat(e, manos)
            } else Column(Modifier.fillMaxSize()) {
                Cabeza(e.pestana.nombre, e::volver)
                when (e.pestana) {
                    Pestana.CODIGO -> PantallaCodigo(e)
                    Pestana.BOT -> PantallaBot(e)
                    Pestana.EQUIPO -> PantallaEquipo(e)
                    else -> PantallaConsumo(e)
                }
            }
        }
        e.vistas.abierta?.let { v -> VistaEntera(v, e.vistas) { e.vistas.abierta = null } }
        e.aviso?.let { Aviso(it, Modifier.align(Alignment.TopCenter)) { e.aviso = null } }
    } }
}

@Composable
private fun Aviso(texto: String, modifier: Modifier, alCerrar: () -> Unit) = Row(
    modifier.padding(10.dp).fillMaxWidth().clip(Redondo).background(color.carta).border(1.dp, Ambar, Redondo).padding(start = 14.dp), verticalAlignment = Alignment.CenterVertically,
) {
    Text(texto, Modifier.weight(1f).padding(vertical = 12.dp), color = color.texto, style = MaterialTheme.typography.bodyMedium)
    BotonIcono(Iconos.Cerrar, "Cerrar aviso", color.texto, alTocar = alCerrar)
}

/** La barra de arriba, como en un chat: con quién hablas, cómo va, con qué modelo y el menú. */
@Composable
private fun Encabezado(e: Estado) = Row(Modifier.fillMaxWidth().background(color.carta).padding(start = 12.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
    val v = e.vivo
    val espera = remember(e.mensajes) { pendientes(renglones(e.mensajes)).isNotEmpty() }
    val plan = v.uso?.alDia()?.porcentaje ?: 0
    val (dice, tinta) = when {
        !e.conectado -> (if (e.sinRed) "sin conexión, reintentando…" else "conectando…") to Ambar
        espera -> "espera tu respuesta" to Ambar
        v.trabajando -> "escribiendo…" to color.acento
        e.bot?.encendido == false -> "el bot está apagado" to Rojo
        plan >= 75 -> "plan al $plan %" to if (plan >= 90) Rojo else Ambar
        else -> "${corto(v.hoy.nuevos)} tokens hoy" to color.suave
    }
    Row(Modifier.weight(1f).clip(Redondo).clickable(onClickLabel = "Ver el consumo", role = Role.Button) { e.ir(Pestana.CONSUMO) }, Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
        Box {
            Image(painterResource(R.drawable.asuna), null, Modifier.size(42.dp).clip(CircleShape))
            Box(Modifier.align(Alignment.BottomEnd).size(13.dp).clip(CircleShape).background(color.carta).padding(2.dp).clip(CircleShape).background(if (!e.conectado) Ambar else if (e.bot?.encendido == false) Rojo else Verde).semantics { contentDescription = if (e.conectado) "En línea" else "Sin conexión" })
        }
        Column {
            Mini("Asuna", tinta = color.texto, tamano = 17, negrita = true, lineas = 1)
            Mini(dice, tinta = tinta, tamano = 12, lineas = 1)
        }
    }
    val a = v.ajustes
    val como = modeloActual(e) + if (a.esfuerzo.isEmpty()) "" else " · " + nombreEsfuerzo(a.esfuerzo)
    Row(
        Modifier.padding(start = 6.dp).widthIn(max = 170.dp).clip(CircleShape).background(color.fondo).clickable(onClickLabel = "Cambiar modelo, esfuerzo y permisos", role = Role.Button) { e.panel = Panel.AJUSTES }.heightIn(min = 36.dp).padding(horizontal = 12.dp),
        Arrangement.spacedBy(5.dp), Alignment.CenterVertically,
    ) {
        if (a.modo != "default") Icon(if (a.modo == "auto") Iconos.Escudo else Iconos.Lista, nombreModo(a.modo), Modifier.size(15.dp), tint = if (a.modo == "auto") Ambar else color.acento)
        Mini(como, tinta = color.texto, lineas = 1)
    }
    BotonIcono(Iconos.Puntos, "Menú", color.texto) { e.abrirMenu() }
}

/** Todo lo demás de la app, en una sola lista. */
@Composable
private fun PanelMenu(e: Estado) {
    var borrar by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize()) {
        Cabeza("Menú", e::volver)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 10.dp, vertical = 4.dp)) {
            val a = e.vivo.ajustes
            Opcion(Iconos.Ajustes, "Cómo trabaja Claude", listOf(modeloActual(e), nombrePlan(a.plan), if (a.esfuerzo.isEmpty()) "" else "esfuerzo ${nombreEsfuerzo(a.esfuerzo).lowercase()}", "permisos: ${nombreModo(a.modo).lowercase()}").filter { it.isNotEmpty() }.joinToString(" · ")) { e.panel = Panel.AJUSTES }
            e.apariencia.pestanas.filter { it != Pestana.CHAT }.forEach { p ->
                Opcion(Iconos.de(p), p.nombre, when (p) {
                    Pestana.CODIGO -> e.cambios?.archivos?.size?.let { if (it == 0) "Sin cambios por ahora" else if (it == 1) "1 archivo cambiado" else "$it archivos cambiados" } ?: "Lo que Claude cambió, archivo por archivo"
                    Pestana.BOT -> e.bot?.let { b -> (if (b.encendido) "Encendido" else "Apagado") + if (b.subbots != null) " · ${b.subbots} sub-bots conectados" else "" } ?: "Cómo está el bot y qué dice su registro"
                    Pestana.EQUIPO -> "Skills, agentes, plugins, conexiones y permisos"
                    else -> "${corto(e.vivo.hoy.nuevos)} tokens hoy" + (e.vivo.uso?.alDia()?.let { " · plan al ${it.porcentaje} %" } ?: "")
                }) { e.ir(p) }
            }
            Opcion(Iconos.Paleta, "Apariencia", "Colores, letra, botones, voz y actualizaciones") { e.panel = Panel.APARIENCIA }
            Opcion(Iconos.Basura, "Empezar de cero", "Claude olvida la charla. El código no se borra") { borrar = true }
        }
    }
    if (borrar) Confirmar("Empezar de cero", "Claude olvidará esta conversación. Los cambios del código no se borran.", "Empezar", { e.alChat(); e.nueva() }) { borrar = false }
}

@Composable
private fun Opcion(icono: ImageVector, nombre: String, explica: String, alTocar: () -> Unit) =
    Row(Modifier.fillMaxWidth().clip(Redondo).clickable(role = Role.Button, onClick = alTocar).heightIn(min = 66.dp).padding(horizontal = 8.dp, vertical = 8.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
        Box(Modifier.size(42.dp).clip(CircleShape).background(color.hondo), Alignment.Center) { Icon(icono, null, Modifier.size(21.dp), tint = color.texto) }
        Column(Modifier.weight(1f)) { Mini(nombre, tinta = color.texto, tamano = 16, negrita = true); Mini(explica, tamano = 13, lineas = 2) }
        Icon(Iconos.Derecha, null, Modifier.size(18.dp), tint = color.suave)
    }

fun modeloActual(e: Estado): String {
    val id = e.vivo.ajustes.modelo
    return e.equipo?.modelos?.firstOrNull { it.id == id }?.nombre ?: if (id == "default") "Modelo recomendado" else nombreModelo(id)
}

/** Versión nueva de la app y qué trajo la última. */
@Composable
private fun Novedades(e: Estado) {
    val v = e.version
    val actualizar = actualizarCon(e)
    if (v != null) Row(Modifier.fillMaxWidth().background(color.hondo).padding(horizontal = 14.dp, vertical = 6.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
        val b = e.bajando
        Column(Modifier.weight(1f)) {
            Mini(if (b != null) "Bajando la versión ${v.nombre}… ${(b * 100).toInt()} %" else "App nueva: ${v.nombre}", tinta = color.texto, negrita = true)
            if (v.notas.isNotBlank()) Mini(v.notas, tinta = color.texto, tamano = 11, lineas = 2)
        }
        if (b == null) Principal("Actualizar", activo = "actualizar" !in e.enCurso, alTocar = actualizar)
    }
    e.novedades?.let { n ->
        Row(Modifier.fillMaxWidth().background(color.carta).padding(start = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            Mini("✓ App actualizada" + if (n.isNotBlank()) ": $n" else "", Modifier.weight(1f), tinta = color.texto, lineas = 3)
            BotonIcono(Iconos.Cerrar, "Cerrar") { e.novedades = null }
        }
    }
}

/** La primera vez Android pide autorizar que el taller instale sus propias versiones. */
@Composable
private fun actualizarCon(e: Estado): () -> Unit {
    val ctx = LocalContext.current
    return { if (e.puedeInstalar) e.actualizarYa() else { e.aviso = "Activa «Permitir de esta fuente» y vuelve a tocar Actualizar. Solo se hace una vez."; runCatching { ctx.startActivity(e.permisoInstalar()) } } }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PanelAjustes(e: Estado) {
    LaunchedEffect(Unit) { if (e.equipo == null) e.cargarEquipo() }
    var confirma by remember { mutableStateOf<String?>(null) }
    var todos by remember { mutableStateOf(false) }
    val a = e.vivo.ajustes
    val libre = "ajustes" !in e.enCurso
    Column(Modifier.fillMaxSize()) {
        Cabeza("Cómo trabaja Claude", e::volver)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 14.dp), Arrangement.spacedBy(8.dp)) {
            Titulo("modelo")
            val modelos = e.equipo?.modelos
            if (modelos == null) Esperando("Buscando los modelos…")
            else {
                modelos.filterIndexed { i, m -> todos || i < 4 || m.id == a.modelo }.forEach { m -> Elegible(m.nombre, m.descripcion, m.id == a.modelo, libre) { if (m.id != a.modelo) e.ajustar(modelo = m.id) } }
                if (!todos && modelos.size > 5) TextButton({ todos = true }) { Mini("Ver los ${modelos.size} modelos", tinta = color.acento, tamano = 14) }
            }
            Titulo("plan")
            PLANES.forEach { (id, nombre, explica) -> Elegible(nombre, explica, id == a.plan, libre && !e.vivo.trabajando) { e.elegirPlan(id) } }
            Mini(when {
                !libre -> "Cambiando… puede tardar un momento."
                e.vivo.trabajando -> "Podrás cambiar de plan cuando Claude termine."
                a.plan.isEmpty() -> "Ahora está a tu manera. El plan no cambia el modelo ni los permisos."
                else -> "Lo que elijas queda guardado. El plan no cambia el modelo ni los permisos."
            })
            Titulo("esfuerzo")
            val puede = modelos?.firstOrNull { it.id == a.modelo }?.esfuerzos.orEmpty()
            if (puede.isEmpty()) Mini(if (modelos == null) "…" else "Este modelo no deja elegir el esfuerzo.")
            else {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    ESFUERZOS.filter { it.first.isEmpty() || it.first in puede }.forEach { (id, nombre) -> Etiqueta(nombre, id == a.esfuerzo) { if (libre && id != a.esfuerzo) e.ajustar(esfuerzo = id) } }
                }
                Mini("Más esfuerzo piensa mejor, pero gasta más de tu plan.")
            }
            Titulo("permisos")
            MODOS.forEach { (id, nombre, explica) -> Elegible(nombre, explica, id == a.modo, libre) { if (id != a.modo) e.ajustar(modo = id) } }
            Titulo("este teléfono")
            Segundo("Salir de este teléfono", Modifier.fillMaxWidth()) { confirma = "salir" }
            Segundo("Cerrar en todos los teléfonos", Modifier.fillMaxWidth()) { confirma = "todos" }
            Mini("Versión ${BuildConfig.VERSION_NAME}", Modifier.padding(vertical = 10.dp))
        }
    }
    when (confirma) {
        "salir" -> Confirmar("Salir de este teléfono", "Para volver a entrar necesitas la clave del taller.", "Salir", { e.salir(false) }) { confirma = null }
        "todos" -> Confirmar("Cerrar en todos los teléfonos", "Todos los teléfonos, también este, tendrán que entrar con la clave otra vez.", "Cerrar", { e.salir(true) }) { confirma = null }
    }
}

/** Lo que queda del plan y de la memoria de la conversación. */
@Composable
fun Medidores(v: Vivo) = Carta {
    val ahora = System.currentTimeMillis()
    @Composable fun uno(nombre: String, m: Medida?, sinDato: String) {
        Column(Modifier.fillMaxWidth().semantics(mergeDescendants = true) { contentDescription = nombre }, Arrangement.spacedBy(5.dp)) {
            Row { Mini(nombre, Modifier.weight(1f), tinta = color.texto); Mini(if (m == null) "—" else "${m.porcentaje} %", tinta = color.texto, negrita = true) }
            if (m == null) Mini(sinDato, tamano = 11) else { Barra(m.porcentaje); faltan(m.vuelve, ahora)?.let { Mini("Se renueva $it", tamano = 11) } }
        }
    }
    uno("Sesión actual (5 horas)", v.uso?.alDia(ahora), "Aparece cuando Claude responda.")
    uno("Semana", v.semana?.alDia(ahora), "Aparece cuando Claude responda.")
    uno("Memoria de esta conversación", v.contexto, "Aparece cuando Claude responda.")
}
