package com.asuna.nexus.admin.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.heightIn
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.ui.graphics.Brush
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import com.asuna.nexus.admin.data.EstadoApp
import com.asuna.nexus.admin.data.EstadoUi
import com.asuna.nexus.admin.data.Fase
import com.asuna.nexus.admin.data.Lista
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private val PESTANAS = listOf("🏠" to "Inicio", "🤖" to "Bots", "👥" to "Grupos", "🎛️" to "Ajustes", "☰" to "Más")

@Composable
fun AppNexus(estado: EstadoApp, alPedirHuella: () -> Unit) {
    val ui by estado.ui.collectAsStateWithLifecycle()
    TemaNexus {
        when (ui.fase) {
            Fase.ENTRAR -> PantallaEntrar(ui, estado.servidorGuardado ?: "https://", estado::entrar)
            Fase.BLOQUEADA -> PantallaBloqueada(alPedirHuella) { estado.salir() }
            Fase.LISTA -> Principal(ui, estado)
        }
        AvisoActualizacion()
    }
}

/** Al abrir la app mira si hay versión nueva en GitHub; si hay, ofrece bajarla e instalarla. */
@Composable
private fun AvisoActualizacion() {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val alcance = androidx.compose.runtime.rememberCoroutineScope()
    var nueva by remember { mutableStateOf<com.asuna.nexus.admin.data.Actualizador.Version?>(null) }
    var progreso by remember { mutableStateOf<Float?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var apk by remember { mutableStateOf<java.io.File?>(null) }
    val ciclo = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    // Revisa al abrir, al volver a la app y cada 5 minutos; si hay nueva, la baja sola en segundo plano.
    LaunchedEffect(Unit) {
        ciclo.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.RESUMED) {
            while (true) {
                val hay = com.asuna.nexus.admin.data.Actualizador.buscar(com.asuna.nexus.admin.BuildConfig.VERSION_CODE)
                if (hay != null && hay.codigo != nueva?.codigo) {
                    nueva = hay; apk = null; error = null; progreso = 0f
                    runCatching { com.asuna.nexus.admin.data.Actualizador.descargar(ctx, hay) { p -> progreso = p } }
                        .onSuccess { apk = it }.onFailure { error = "No se pudo bajar: ${it.message}" }
                    progreso = null
                }
                kotlinx.coroutines.delay(5 * 60_000L)
            }
        }
    }
    val v = nueva ?: return
    AlertDialog(
        onDismissRequest = { if (progreso == null) nueva = null },
        title = { Text("✨ Nueva versión ${v.nombre}") },
        text = {
            Column {
                Text(v.notas.ifBlank { "Hay mejoras nuevas para la app." }, style = MaterialTheme.typography.bodySmall)
                progreso?.let { androidx.compose.material3.LinearProgressIndicator(progress = { it }, color = Violeta, modifier = Modifier.fillMaxWidth().padding(top = 12.dp)) }
                error?.let { Text(it, color = Rojo, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 8.dp)) }
                if (apk != null) Text("Si Android te pidió permiso, actívalo y vuelve a tocar Instalar.", style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 8.dp))
            }
        },
        confirmButton = {
            TextButton({
                apk?.let { com.asuna.nexus.admin.data.Actualizador.instalar(ctx, it); return@TextButton }
                error = null; progreso = 0f
                alcance.launch {
                    runCatching { com.asuna.nexus.admin.data.Actualizador.descargar(ctx, v) { p -> progreso = p } }
                        .onSuccess { apk = it; progreso = null; com.asuna.nexus.admin.data.Actualizador.instalar(ctx, it) }
                        .onFailure { error = "No se pudo bajar: ${it.message}"; progreso = null }
                }
            }, enabled = progreso == null) { Text(if (apk != null) "Instalar" else "Actualizar ahora") }
        },
        dismissButton = { if (progreso == null) TextButton({ nueva = null }) { Text("Después") } },
    )
}

@Composable
private fun PantallaEntrar(ui: EstadoUi, servidorInicial: String, alEntrar: (String, String) -> Unit) {
    var servidor by rememberSaveable { mutableStateOf(servidorInicial) }
    var clave by remember { mutableStateOf("") }
    Column(
        Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).padding(28.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        Text("🌹", fontSize = 48.sp)
        Text("Asuna Nexus", fontSize = 32.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onBackground)
        Text("Panel de administración", color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(28.dp))
        OutlinedTextField(servidor, { servidor = it }, label = { Text("Dirección del servidor") }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri), modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(clave, { clave = it }, label = { Text("Clave del panel") }, singleLine = true,
            visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(20.dp))
        Button({ alEntrar(servidor, clave); clave = "" }, enabled = !ui.ocupado && clave.length >= 4, modifier = Modifier.fillMaxWidth().height(52.dp)) {
            if (ui.ocupado) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp) else Text("Entrar")
        }
        ui.mensaje?.let { Spacer(Modifier.height(12.dp)); Text(it, color = Rojo) }
        Spacer(Modifier.height(16.dp))
        Text("La clave no se guarda en el teléfono. Después entras con tu huella.", style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun PantallaBloqueada(alPedirHuella: () -> Unit, alSalir: () -> Unit) {
    LaunchedEffect(Unit) { alPedirHuella() }
    Column(
        Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).padding(28.dp),
        verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("🔒", fontSize = 56.sp)
        Spacer(Modifier.height(12.dp))
        Text("Asuna Nexus está bloqueada", fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onBackground)
        Spacer(Modifier.height(20.dp))
        Button(alPedirHuella, Modifier.fillMaxWidth().height(52.dp)) { Text("Desbloquear con huella") }
        TextButton(alSalir) { Text("Entrar con otra cuenta") }
    }
}

@Composable
private fun Principal(ui: EstadoUi, estado: EstadoApp) {
    // Deslizar a los lados cambia de pestaña; tocar abajo también (las dos cosas van sincronizadas).
    val pager = rememberPagerState { PESTANAS.size }
    val alcance = androidx.compose.runtime.rememberCoroutineScope()
    val pestana = pager.currentPage
    var seccionMas by rememberSaveable { mutableIntStateOf(-1) }
    var pedirNuevoBot by remember { mutableStateOf(false) }
    val ir: (Int, Int) -> Unit = { pagina, seccion -> seccionMas = seccion; alcance.launch { pager.animateScrollToPage(pagina) } }
    // Atrás: primero cierra la sección abierta, luego vuelve al inicio.
    androidx.activity.compose.BackHandler(pestana != 0) { if (pestana == 4 && seccionMas >= 0) seccionMas = -1 else ir(0, -1) }
    val avisos = remember { SnackbarHostState() }
    LaunchedEffect(ui.mensaje) { ui.mensaje?.let { avisos.showSnackbar(it); estado.limpiarMensaje() } }
    Scaffold(
        snackbarHost = { SnackbarHost(avisos) },
        bottomBar = {
            NavigationBar(containerColor = Carbon, tonalElevation = 0.dp) {
                PESTANAS.forEachIndexed { i, (icono, nombre) ->
                    NavigationBarItem(
                        selected = pestana == i, onClick = { ir(i, -1) },
                        icon = { Text(icono, fontSize = 20.sp) },
                        label = { Text(nombre, fontWeight = if (pestana == i) FontWeight.Bold else FontWeight.Normal) },
                        colors = androidx.compose.material3.NavigationBarItemDefaults.colors(indicatorColor = Uva, selectedTextColor = Lila, unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant),
                    )
                }
            }
        },
        containerColor = MaterialTheme.colorScheme.background,
    ) { margen ->
        Box(Modifier.padding(margen).fillMaxSize().background(FondoNeon)) {
            HorizontalPager(pager, Modifier.fillMaxSize(), beyondViewportPageCount = 0, key = { it }) { p ->
                when (p) {
                    0 -> Inicio(ui, estado, ir) { pedirNuevoBot = true; ir(1, -1) }
                    1 -> Subbots(ui, estado, pedirNuevoBot) { pedirNuevoBot = false }
                    2 -> Grupos(ui, estado)
                    3 -> Ajustes(ui, estado)
                    else -> Mas(ui, estado, seccionMas) { seccionMas = it }
                }
            }
        }
    }
}

private fun JSONObject.o(k: String): JSONObject = optJSONObject(k) ?: JSONObject()
private fun JSONObject.suma(): Int = keys().asSequence().sumOf { optInt(it) }

@Composable
private fun Encabezado(titulo: String, ui: EstadoUi, subtitulo: String = "") = Cabecera(titulo, subtitulo, ui.enVivo)

/** Anillo de estado: se llena según `parte` (0 a 1). */
@Composable
private fun Anillo(parte: Float, valor: String, texto: String, color: Color, modifier: Modifier, alTocar: () -> Unit) {
    val lleno by androidx.compose.animation.core.animateFloatAsState(parte.coerceIn(0f, 1f), androidx.compose.animation.core.tween(700), label = texto)
    val pista = MaterialTheme.colorScheme.outline.copy(alpha = 0.45f)
    Column(modifier.clip(androidx.compose.foundation.shape.RoundedCornerShape(18.dp)).clickable(onClick = alTocar).padding(vertical = 6.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(92.dp), contentAlignment = Alignment.Center) {
            androidx.compose.foundation.Canvas(Modifier.fillMaxSize().padding(5.dp)) {
                val trazo = androidx.compose.ui.graphics.drawscope.Stroke(9.dp.toPx(), cap = androidx.compose.ui.graphics.StrokeCap.Round)
                drawArc(pista, 0f, 360f, false, style = trazo)
                if (lleno > 0f) drawArc(color, -90f, 360f * lleno, false, style = trazo)
            }
            Text(valor, fontSize = 18.sp, fontWeight = FontWeight.Bold, maxLines = 1)
        }
        Text(texto, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 4.dp), maxLines = 1)
    }
}

/** Un renglón de una categoría: icono, nombre, dato corto y flecha. Todos iguales y alineados. */
@Composable
private fun Renglon(icono: String, texto: String, dato: String = "", primero: Boolean = false, alTocar: () -> Unit) {
    if (!primero) HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.3f))
    Row(Modifier.fillMaxWidth().clickable(onClick = alTocar).heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(icono, fontSize = 20.sp, modifier = Modifier.width(38.dp))
        Text(texto, Modifier.weight(1f), fontWeight = FontWeight.Medium)
        Text(dato, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
        Text("›", fontSize = 22.sp, color = Lila, modifier = Modifier.padding(start = 10.dp))
    }
}

/** Inicio: tres anillos con el estado y debajo todo por categorías, siempre en el mismo lugar. */
@Composable
private fun Inicio(ui: EstadoUi, estado: EstadoApp, ir: (Int, Int) -> Unit, nuevoBot: () -> Unit) {
    LaunchedEffect(Unit) { if (ui.grupos.isEmpty()) estado.cargarGrupos() }
    var detalles by rememberSaveable { mutableStateOf(false) }
    val r = ui.resumen ?: JSONObject()
    val rec = r.o("recursos")
    val ses = r.o("sesiones").o("enMemoria")
    val msj = r.o("mensajes")
    val usu = r.o("usuarios")
    val malos = ses.optInt("cuarentena") + ses.optInt("bloqueada") + ses.optInt("cerrada_sesion")
    val presion = rec.optString("presion")
    val bots = ses.suma()
    val enLinea = ses.optInt("abierta")
    val protegidos = remember(ui.grupos) { ui.grupos.count { g -> g.optJSONObject("proteccion")?.let { p -> PROTECCION.any { it.first != "expulsar" && p.optBoolean(it.first) } } == true } }
    val total = rec.optDouble("sistemaTotalMB", 0.0)
    val memoria = if (total > 0) ((total - rec.optDouble("sistemaLibreMB", 0.0)) / total).toFloat() else 0f
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Encabezado("Asuna Nexus", ui, when { ui.resumen == null -> "Cargando…"; presion == "critica" -> "Servidor al límite"; malos > 0 -> "Hay algo por revisar"; presion == "alta" -> "Servidor ocupado"; else -> "Todo marcha bien" })
        }
        item {
            Tarjeta {
                Row(Modifier.fillMaxWidth()) {
                    Anillo(if (bots > 0) enLinea.toFloat() / bots else 0f, "$enLinea/$bots", "Bots en línea", if (malos > 0) Ambar else Verde, Modifier.weight(1f)) { ir(1, -1) }
                    Anillo(if (ui.grupos.isNotEmpty()) protegidos.toFloat() / ui.grupos.size else 0f, "$protegidos/${ui.grupos.size}", "Protegidos", Lila, Modifier.weight(1f)) { ir(2, -1) }
                    Anillo(memoria, "${(memoria * 100).toInt()}%", "Memoria", when (presion) { "critica" -> Rojo; "alta" -> Ambar; else -> Violeta }, Modifier.weight(1f)) { ir(4, 3) }
                }
            }
        }
        if (malos > 0) item {
            Tarjeta("Por revisar") { Renglon("⚠️", "$malos bot${if (malos == 1) "" else "s"} con problemas", "Ver", true) { ir(1, -1) } }
        }
        item {
            Tarjeta("Bots") {
                Renglon("🤖", "Mis bots", "$enLinea en línea", true) { ir(1, -1) }
                Renglon("🔗", "Vincular un bot") { nuevoBot() }
            }
        }
        item {
            Tarjeta("Comunidad") {
                Renglon("🛡️", "Grupos y protección", "${ui.grupos.size}", true) { ir(2, -1) }
                Renglon("👤", "Usuarios, dinero y Owners", "${usu.optInt("registrados")}") { ir(4, 2) }
            }
        }
        item {
            Tarjeta("Configuración") {
                Renglon("🎛️", "Ajustes del bot", "", true) { ir(3, -1) }
                Renglon("📜", "Comandos") { ir(4, 0) }
            }
        }
        item {
            Tarjeta("Sistema") {
                Renglon("💾", "Copias y accesos", "", true) { ir(4, 1) }
                Renglon("🖥️", "Servidor", rec.optInt("cpu").let { "CPU $it %" }) { ir(4, 3) }
                Renglon("📊", if (detalles) "Ocultar detalles" else "Ver detalles") { detalles = !detalles }
            }
        }
        if (detalles) {
            item {
                Tarjeta("Recursos") {
                    BarraUso("RAM del bot", rec.optDouble("rssMB", 0.0).toFloat(), (ui.recursos?.optDouble("presupuestoMB") ?: 1536.0).toFloat())
                    BarraUso("RAM del servidor", (rec.optDouble("sistemaTotalMB", 0.0) - rec.optDouble("sistemaLibreMB", 0.0)).toFloat(), rec.optDouble("sistemaTotalMB", 0.0).toFloat())
                    Row(Modifier.padding(top = 6.dp)) {
                        Dato("${rec.optInt("cpu")} %", "CPU", modifier = Modifier.weight(1f))
                        Dato("${rec.optInt("lagP99ms")} ms", "retraso P99", modifier = Modifier.weight(1f))
                        Dato("${rec.optDouble("tendenciaHeapMBh", 0.0)}", "MB/h heap", modifier = Modifier.weight(1f))
                    }
                }
            }
            item {
                val cola = r.o("cola")
                val esperando = cola.optJSONArray("esperando")?.let { a -> (0 until a.length()).sumOf { a.optInt(it) } } ?: 0
                Tarjeta("Mensajes y tareas") {
                    Row {
                        Dato("${msj.optInt("comandos")}", "comandos", modifier = Modifier.weight(1f))
                        Dato("${msj.optInt("errores")}", "errores", if (msj.optInt("errores") > 0) Rojo else MaterialTheme.colorScheme.onSurface, Modifier.weight(1f))
                        Dato("$esperando", "en cola", modifier = Modifier.weight(1f))
                    }
                }
            }
            if (ui.alertas.isNotEmpty()) item {
                Tarjeta("Avisos recientes") { ui.alertas.take(5).forEach { Text(it, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(vertical = 2.dp)) } }
            }
        }
    }
}

/** Lista que pide la página siguiente al acercarse al final (virtualizada: solo dibuja lo visible). */
@Composable
private fun ListaPaginada(lista: Lista, alFinal: () -> Unit, cabecera: @Composable () -> Unit, fila: @Composable (JSONObject) -> Unit) {
    val estadoLista = rememberLazyListState()
    val cercaDelFinal by remember { derivedStateOf { (estadoLista.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) >= estadoLista.layoutInfo.totalItemsCount - 5 } }
    LaunchedEffect(cercaDelFinal, lista.items.size) { if (cercaDelFinal && !lista.fin && !lista.cargando) alFinal() }
    LazyColumn(state = estadoLista, contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item { cabecera() }
        items(lista.items, key = { it.optString("id", it.optString("jid")) }) { fila(it) }
        if (lista.cargando) item { Box(Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(Modifier.size(24.dp)) } }
        if (lista.fin && lista.items.isEmpty()) item { Text("No hay nada todavía.", color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
}

@Composable
private fun Usuarios(ui: EstadoUi, estado: EstadoApp) {
    var texto by rememberSaveable { mutableStateOf(ui.buscar) }
    var dar by remember { mutableStateOf<Pair<String, String>?>(null) } // (destino, nombre)
    var numero by rememberSaveable { mutableStateOf("") }
    dar?.let { (destino, nombre) -> DialogoDinero(nombre, { dar = null }) { estado.darDinero(destino, it); dar = null } }
    var owner by remember { mutableStateOf<Triple<String, String, Boolean>?>(null) } // (destino, nombre, dar o quitar)
    var numeroOwner by rememberSaveable { mutableStateOf("") }
    owner?.let { (destino, nombre, si) ->
        AlertDialog(onDismissRequest = { owner = null },
            title = { Text(if (si) "👑 ¿Hacer Owner a $nombre?" else "¿Quitarle Owner a $nombre?") },
            text = { Text(if (si) "Tendrá control total del bot: apagar y borrar sub-bots, dinero infinito y todos los comandos." else "Volverá a ser un usuario normal.") },
            confirmButton = { TextButton({ estado.ponerOwner(destino, si); numeroOwner = ""; owner = null }) { Text(if (si) "Sí, hacer Owner" else "Sí, quitar", color = Rojo) } },
            dismissButton = { TextButton({ owner = null }) { Text("Cancelar") } })
    }
    LaunchedEffect(Unit) { estado.cargarOwners(); if (ui.usuarios.items.isEmpty()) estado.cargarUsuarios() }
    LaunchedEffect(texto) { if (texto != ui.buscar) { kotlinx.coroutines.delay(400); estado.buscarUsuarios(texto) } }
    ListaPaginada(ui.usuarios, estado::cargarUsuarios, cabecera = {
        Column {
            Encabezado("Usuarios", ui)
            Tarjeta("👑 Owners del bot") {
                ui.owners.forEach { o ->
                    val num = o.optString("numero")
                    val nombre = o.optString("nombre").ifBlank { if (num.isBlank()) "Sin nombre" else "+$num" }
                    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(nombre, fontWeight = FontWeight.Medium)
                            Text((if (num.isBlank()) "número oculto" else "+$num") + (if (o.optBoolean("fijo")) " · principal" else if (o.optBoolean("activo")) "" else " · bloqueado"),
                                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        if (!o.optBoolean("fijo")) TextButton({ owner = Triple(o.optString("jid"), nombre, false) }, enabled = !ui.ocupado) { Text("Quitar", color = Rojo) }
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(numeroOwner, { numeroOwner = it.filter(Char::isDigit).take(15) }, label = { Text("Número con código (57…)") },
                        singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), modifier = Modifier.weight(1f))
                    TextButton({ if (numeroOwner.length >= 8) owner = Triple(numeroOwner, "+$numeroOwner", true) }) { Text("Hacer Owner") }
                }
            }
            Spacer(Modifier.height(8.dp))
            Tarjeta {
                Text("💵 Dar dinero a cualquier número", fontWeight = FontWeight.SemiBold)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(numero, { numero = it.filter(Char::isDigit).take(15) }, label = { Text("Número con código (57…)") },
                        singleLine = true, keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Phone), modifier = Modifier.weight(1f))
                    TextButton({ if (numero.length >= 8) dar = numero to "+$numero" }) { Text("Dar") }
                }
            }
            OutlinedTextField(texto, { texto = it.take(40) }, label = { Text("Buscar por número o nombre") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        }
    }) { u ->
        val activo = u.optInt("activo") == 1
        Tarjeta {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(u.optString("nombre").ifBlank { "Sin nombre" }, fontWeight = FontWeight.SemiBold)
                    Text("${u.optString("jid").substringBefore("@")} · ${u.optString("rol")} · ${u.optInt("mensajes")} comandos",
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(com.asuna.nexus.admin.data.dolares(u.opt("monedas")), style = MaterialTheme.typography.bodySmall)
                }
                if (u.optString("rol") != "owner") TextButton({ owner = Triple(u.optString("jid"), u.optString("nombre").ifBlank { u.optString("jid").substringBefore("@") }, true) }) { Text("👑") }
                TextButton({ dar = u.optString("jid") to u.optString("nombre").ifBlank { u.optString("jid").substringBefore("@") } }) { Text("💵") }
                Switch(activo, { estado.cambiarUsuario(u.optString("jid"), it) })
            }
        }
    }
}

/** Pide la cantidad. "Dar" suma; "Quitar" resta. */
@Composable
private fun DialogoDinero(nombre: String, cerrar: () -> Unit, listo: (String) -> Unit) {
    var cantidad by remember { mutableStateOf("") }
    val n = cantidad.trimStart('0')
    AlertDialog(onDismissRequest = cerrar, title = { Text("💵 Dinero para $nombre") },
        text = {
            // Sin límite de cifras (hasta 300): se manda como texto
            OutlinedTextField(cantidad, { cantidad = it.filter(Char::isDigit).take(300) }, label = { Text("Cantidad en $ (sin límite)") },
                keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Number))
        },
        confirmButton = { Row {
            TextButton({ listo("max") }) { Text("∞ Infinito") }
            TextButton({ if (n.isNotEmpty()) listo(n) }) { Text("Dar") }
        } },
        dismissButton = { TextButton({ if (n.isNotEmpty()) listo("-$n") }) { Text("Quitar") } })
}

@Composable
private fun Subbots(ui: EstadoUi, estado: EstadoApp, abrirNuevo: Boolean, nuevoAbierto: () -> Unit) {
    var confirmar by remember { mutableStateOf<Pair<String, String>?>(null) }
    var nuevo by remember { mutableStateOf(false) }
    var codigo by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) { estado.cargarSesiones(desdeCero = true) }
    LaunchedEffect(abrirNuevo) { if (abrirNuevo) { nuevo = true; nuevoAbierto() } }
    ListaPaginada(ui.sesiones, { estado.cargarSesiones() }, cabecera = {
        Column {
            Encabezado("Bots", ui, "Principal y sub-bots: modo, comandos y estado")
            Row {
                Button({ nuevo = true }, Modifier.weight(1f)) { Text("➕ Nuevo sub-bot") }
                Spacer(Modifier.width(8.dp))
                OutlinedButton({ estado.cargarSesiones(desdeCero = true) }) { Text("↻") }
            }
            OutlinedButton({ estado.abrirComandosGlobal() }, Modifier.fillMaxWidth().padding(top = 8.dp)) { Text("🚫 Comandos prohibidos para TODOS los sub-bots") }
        }
    }) { s ->
        val id = s.optString("id")
        val est = s.optString("enMemoria").takeIf { it.isNotEmpty() && it != "null" } ?: s.optString("estado")
        Tarjeta {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(10.dp).background(colorEstado(est), CircleShape))
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text((if (s.optString("tipo") == "principal") "⭐ " else "🤖 ") + s.optString("nombre").ifBlank { id }, fontWeight = FontWeight.SemiBold)
                    Text("${s.optString("numero").ifBlank { "sin número" }} · $est · ${s.optInt("mensajes")} msj · ${s.optInt("reconexiones")} reconexiones",
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    s.optString("ultimo_error").takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Rojo, maxLines = 2) }
                }
            }
            Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button({ estado.abrirConfigBot(id) }) { Text("⚙️") }
                OutlinedButton({ confirmar = id to "reiniciar" }) { Text("Reiniciar") }
                OutlinedButton({ confirmar = id to "detener" }) { Text("Detener") }
                if (s.optString("tipo") != "principal") TextButton({ confirmar = id to "borrar" }) { Text("Borrar", color = Rojo) }
            }
        }
    }
    confirmar?.let { (id, accion) ->
        AlertDialog(
            onDismissRequest = { confirmar = null },
            title = { Text(if (accion == "borrar") "¿Borrar $id?" else "¿${accion.replaceFirstChar { it.uppercase() }} $id?") },
            text = { Text(if (accion == "borrar") "Se borran sus credenciales. El dueño tendrá que vincularlo otra vez. No se puede deshacer." else "La sesión se $accion.") },
            confirmButton = { TextButton({ estado.accionSesion(id, accion); confirmar = null }) { Text("Sí, ${accion}", color = if (accion == "borrar") Rojo else MaterialTheme.colorScheme.primary) } },
            dismissButton = { TextButton({ confirmar = null }) { Text("Cancelar") } },
        )
    }
    if (nuevo) DialogoNumero("Nuevo sub-bot", { nuevo = false }) { numero -> nuevo = false; estado.nuevoSubbot(numero) { codigo = it } }
    codigo?.let { DialogoCodigo(it) { codigo = null } }
    ui.configBot?.let { cfg ->
        val id = cfg.optString("id")
        LaunchedEffect(id) { estado.cargarGruposBot(id) }
        EditorBot(cfg, ui.plugins, ui.gruposBot, ui.ocupado, { estado.cerrarConfigBot() }, { estado.sincronizarGruposBot(id) }, { estado.salirGrupoBot(id, it) }) { c -> estado.guardarConfigBot(id, c) }
    }
    ui.comandosGlobal?.let { lista ->
        androidx.compose.ui.window.Dialog({ estado.cerrarConfigBot() }, androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false)) {
            Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
                SelectorComandos("🚫 Prohibidos para todos los sub-bots", "Marca los comandos que NINGÚN sub-bot puede usar. El bot principal no se afecta.", ui.plugins, lista.toSet(), ui.ocupado, { estado.cerrarConfigBot() }) { estado.guardarComandosGlobal(it.toList()) }
            }
        }
    }
}

private val MODOS = listOf(
    "publico" to "🌍 Público — responde a todos",
    "privado" to "🔒 Privado — solo a su dueño",
    "grupos" to "👥 Solo grupos",
    "chats" to "💬 Solo chats privados",
    "pausa" to "⏸️ En pausa — conectado pero no responde",
)

/** Configuración completa de un bot: nombre, prefijo, modo y comandos que atiende. */
@Composable
private fun EditorBot(
    cfg: JSONObject, plugins: List<JSONObject>, gruposBot: List<JSONObject>, ocupado: Boolean,
    alCerrar: () -> Unit, sincronizar: () -> Unit, salir: (String) -> Unit, guardar: (JSONObject) -> Unit,
) {
    var comandos by remember { mutableStateOf(false) }
    var nombre by remember(cfg) { mutableStateOf(cfg.optString("nombre")) }
    var prefijo by remember(cfg) { mutableStateOf(cfg.optString("prefijo")) }
    val apagados = remember(cfg) { cfg.optJSONArray("comandosOff")?.let { a -> (0 until a.length()).map { a.getString(it) }.toSet() } ?: emptySet() }
    val global = remember(cfg) { cfg.optJSONArray("comandosOffGlobal")?.let { a -> (0 until a.length()).map { a.getString(it) }.toSet() } ?: emptySet() }
    androidx.compose.ui.window.Dialog(alCerrar, androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false)) {
        Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
            if (comandos) {
                SelectorComandos("📜 Comandos de este bot", "Apaga los que este bot no debe atender." + if (global.isNotEmpty()) " (${global.size} ya están prohibidos para todos los sub-bots.)" else "", plugins, apagados, ocupado, { comandos = false }) {
                    guardar(JSONObject().put("comandosOff", org.json.JSONArray(it.toList()))); comandos = false
                }
            } else LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                item {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(if (cfg.optString("tipo") == "principal") "⭐ Bot principal" else "🤖 ${cfg.optString("id")}", style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
                        TextButton(alCerrar) { Text("Cerrar") }
                    }
                }
                item {
                    Tarjeta("Modo (cómo camina)") {
                        MODOS.forEach { (m, texto) ->
                            Row(Modifier.fillMaxWidth().clickable(enabled = !ocupado) { guardar(JSONObject().put("modo", m)) }.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                                androidx.compose.material3.RadioButton(cfg.optString("modo") == m, { guardar(JSONObject().put("modo", m)) }, enabled = !ocupado)
                                Text(texto)
                            }
                        }
                        Text("Tú (Owner) siempre puedes usarlo, en cualquier modo.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                item {
                    Tarjeta("Nombre y prefijo") {
                        OutlinedTextField(nombre, { nombre = it.take(40) }, Modifier.fillMaxWidth(), label = { Text("Nombre (opcional)") }, singleLine = true)
                        OutlinedTextField(prefijo, { prefijo = it.take(3).trim() }, Modifier.fillMaxWidth().padding(top = 8.dp), label = { Text("Prefijo propio (vacío = los generales)") }, singleLine = true)
                        TextButton({ guardar(JSONObject().put("nombre", nombre).put("prefijo", prefijo)) }, enabled = !ocupado && (nombre != cfg.optString("nombre") || prefijo != cfg.optString("prefijo"))) { Text("Guardar") }
                    }
                }
                item {
                    Tarjeta("Control avanzado") {
                        Interruptor("🛡️ Solo admins del grupo", cfg.optBoolean("soloAdmins")) { guardar(JSONObject().put("soloAdmins", it)) }
                        Interruptor("👀 Marcar mensajes como leídos", cfg.optBoolean("autoLeer")) { guardar(JSONObject().put("autoLeer", it)) }
                        Interruptor("📵 Rechazar llamadas", cfg.optBoolean("antiLlamadas")) { guardar(JSONObject().put("antiLlamadas", it)) }
                    }
                }
                item {
                    Tarjeta("Horario (hora de Colombia)") {
                        val ini = cfg.optInt("horaInicio"); val fin = cfg.optInt("horaFin")
                        Text(if (ini == fin) "🕒 Todo el día" else "🕒 Atiende de ${ini}:00 a ${fin}:00", fontWeight = FontWeight.SemiBold)
                        SelectorHora("Desde", ini) { guardar(JSONObject().put("horaInicio", it)) }
                        SelectorHora("Hasta", fin) { guardar(JSONObject().put("horaFin", it)) }
                        Text("Si \"Desde\" y \"Hasta\" son iguales, atiende todo el día.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                item { GruposDelBot(cfg, gruposBot, ocupado, sincronizar, salir) { guardar(JSONObject().put("gruposPermitidos", org.json.JSONArray(it.toList()))) } }
                item {
                    Tarjeta("Comandos") {
                        Text("${apagados.size} apagados en este bot" + if (global.isNotEmpty()) " · ${global.size} prohibidos para todos los sub-bots" else "", style = MaterialTheme.typography.bodySmall)
                        Button({ comandos = true }, Modifier.fillMaxWidth().padding(top = 8.dp)) { Text("📜 Elegir comandos") }
                    }
                }
            }
        }
    }
}

/** Todos los comandos por categoría, con buscador y "todos/ninguno" por categoría. `apagados` = ids apagados. */
@Composable
private fun SelectorComandos(titulo: String, ayuda: String, plugins: List<JSONObject>, apagados: Set<String>, ocupado: Boolean, alCerrar: () -> Unit, guardar: (Set<String>) -> Unit) {
    var marcados by remember(apagados) { mutableStateOf(apagados) }
    var buscar by remember { mutableStateOf("") }
    val porCat = remember(plugins, buscar) {
        plugins.filter { p -> p.optString("permiso") != "owner" && (buscar.isBlank() || p.optString("nombre").contains(buscar.trim(), true) || p.optString("descripcion").contains(buscar.trim(), true)) }
            .groupBy { it.optString("categoria").ifBlank { "Otros" } }.toSortedMap()
    }
    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(titulo, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
            TextButton(alCerrar) { Text("Cancelar") }
        }
        Text(ayuda, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        OutlinedTextField(buscar, { buscar = it }, Modifier.fillMaxWidth().padding(vertical = 8.dp), placeholder = { Text("🔎 Buscar comando") }, singleLine = true)
        LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            porCat.forEach { (cat, lista) ->
                item(key = "c-$cat") {
                    Row(Modifier.fillMaxWidth().padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(cat, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                        TextButton({ marcados = marcados - lista.map { it.optString("id") }.toSet() }) { Text("Todos ✅") }
                        TextButton({ marcados = marcados + lista.map { it.optString("id") } }) { Text("Ninguno 🚫") }
                    }
                }
                lista.forEach { p ->
                    val id = p.optString("id")
                    item(key = id) {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text("#" + p.optString("nombre"), fontWeight = FontWeight.Medium)
                                Text(p.optString("descripcion"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                            }
                            Switch(id !in marcados, { marcados = if (it) marcados - id else marcados + id })
                        }
                    }
                }
            }
        }
        Button({ guardar(marcados) }, Modifier.fillMaxWidth().padding(top = 8.dp), enabled = !ocupado && marcados != apagados) { Text("💾 Guardar (${marcados.size} apagados)") }
    }
}

@Composable
private fun DialogoNumero(titulo: String, alCerrar: () -> Unit, alAceptar: (String) -> Unit) {
    var numero by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = alCerrar,
        title = { Text(titulo) },
        text = {
            OutlinedTextField(numero, { numero = it.filter(Char::isDigit).take(15) }, label = { Text("Número con código de país") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), singleLine = true)
        },
        confirmButton = { TextButton({ alAceptar(numero) }, enabled = numero.length >= 8) { Text("Pedir código") } },
        dismissButton = { TextButton(alCerrar) { Text("Cancelar") } },
    )
}

@Composable
private fun DialogoCodigo(codigo: String, alCerrar: () -> Unit) {
    AlertDialog(
        onDismissRequest = alCerrar,
        title = { Text("Código de vinculación") },
        text = {
            Column {
                Text(if (codigo.length == 8) "${codigo.take(4)}-${codigo.drop(4)}" else codigo, fontSize = 30.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(8.dp))
                Text("WhatsApp → Dispositivos vinculados → Vincular con el número de teléfono.", style = MaterialTheme.typography.bodySmall)
            }
        },
        confirmButton = { TextButton(alCerrar) { Text("Listo") } },
    )
}

@Composable
private fun Servidores(ui: EstadoUi, estado: EstadoApp) {
    val r = ui.resumen ?: JSONObject()
    val rec = r.o("recursos")
    var vincular by remember { mutableStateOf(false) }
    var codigo by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) { if (ui.recursos == null) estado.cargarAdmin() }
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { Encabezado("Servidores", ui) }
        item {
            Tarjeta("🖥️ ${r.optString("nodo", "nodo-1")}  ·  v${r.optString("version", "?")}") {
                BarraUso("RAM del servidor", (rec.optDouble("sistemaTotalMB", 0.0) - rec.optDouble("sistemaLibreMB", 0.0)).toFloat(), rec.optDouble("sistemaTotalMB", 0.0).toFloat())
                BarraUso("RAM del bot (heap ${rec.optInt("heapMB")} MB)", rec.optDouble("rssMB", 0.0).toFloat(), (ui.recursos?.optDouble("presupuestoMB") ?: 1536.0).toFloat())
                Text("Sesiones en este servidor: ${r.o("sesiones").o("enMemoria").suma()} · por arrancar: ${r.o("sesiones").optInt("porArrancar")}",
                    style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 6.dp))
            }
        }
        item {
            Tarjeta("Perfil de rendimiento") {
                val actual = ui.recursos?.optString("perfil") ?: r.optString("perfil")
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("ahorro" to "Ahorro", "equilibrado" to "Equilibrado", "alto" to "Alto", "adaptativo" to "Auto").forEach { (id, nombre) ->
                        FilterChip(selected = actual == id, onClick = { estado.cambiarPerfil(id) }, label = { Text(nombre) })
                    }
                }
                Text("Auto ajusta la concurrencia según la memoria real.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        item {
            val m = r.o("media")
            Tarjeta("Multimedia") {
                Row {
                    Dato("${m.optInt("concurrencia")}", "a la vez", modifier = Modifier.weight(1f))
                    Dato("${m.optInt("enCurso")}", "en curso", modifier = Modifier.weight(1f))
                    Dato("${m.optInt("completadas")}", "hechas", modifier = Modifier.weight(1f))
                }
            }
        }
        item { Button({ vincular = true }, Modifier.fillMaxWidth()) { Text("🔗 Vincular número principal") } }
        item {
            Text("Para agregar otro VPS: instala Asuna Nexus allí con otro NEXUS_NODO_ID (ver docs/arquitectura.md). Por ahora el reparto entre varios servidores necesita una base compartida.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    if (vincular) DialogoNumero("Número principal", { vincular = false }) { n -> vincular = false; estado.vincularPrincipal(n) { codigo = it } }
    codigo?.let { DialogoCodigo(it) { codigo = null } }
}

@Composable
private fun Administracion(ui: EstadoUi, estado: EstadoApp) {
    var revocar by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { estado.cargarAdmin() }
    val fecha = remember { SimpleDateFormat("dd/MM HH:mm", Locale("es", "CO")) }
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { Encabezado("Administración", ui, "Incidentes, copias y accesos") }
        item {
            Tarjeta("Incidentes") {
                if (ui.incidentes.isEmpty()) Text("Sin incidentes 🎉", style = MaterialTheme.typography.bodySmall)
                ui.incidentes.take(15).forEach { i ->
                    val color = when (i.optString("nivel")) { "grave" -> Rojo; "aviso" -> MaterialTheme.colorScheme.tertiary; else -> MaterialTheme.colorScheme.onSurfaceVariant }
                    Text("${fecha.format(Date(i.optLong("instante")))} · ${i.optString("tipo")} · ${i.optString("detalle")}",
                        style = MaterialTheme.typography.bodySmall, color = color, modifier = Modifier.padding(vertical = 2.dp))
                }
            }
        }
        item {
            Tarjeta("Copias de seguridad") {
                ui.copias.take(7).forEach { c ->
                    Text("${fecha.format(Date(c.optLong("instante")))} · ${c.optLong("bytes") / 1024} KB", style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(vertical = 2.dp))
                }
                OutlinedButton({ estado.hacerCopia() }, Modifier.fillMaxWidth().padding(top = 8.dp), enabled = !ui.ocupado) { Text("💾 Hacer copia ahora") }
            }
        }
        item {
            Tarjeta("Dispositivos con acceso") {
                ui.dispositivos.forEach { d ->
                    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(d.optString("nombre"), fontWeight = FontWeight.Medium)
                            Text(if (d.optInt("revocado") == 1) "revocado" else "usado ${fecha.format(Date(d.optLong("usado")))}", style = MaterialTheme.typography.bodySmall)
                        }
                        if (d.optInt("revocado") == 0) TextButton({ estado.revocarDispositivo(d.optString("id")) }) { Text("Quitar", color = Rojo) }
                    }
                }
                HorizontalDivider(Modifier.padding(vertical = 8.dp))
                TextButton({ revocar = true }) { Text("🔒 Cerrar TODAS las sesiones", color = Rojo) }
            }
        }
        item {
            Tarjeta("Últimas acciones") {
                ui.auditoria.take(25).forEach { a ->
                    Text("${fecha.format(Date(a.optLong("instante")))} · ${a.optString("accion")} ${a.optString("objetivo")}",
                        style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(vertical = 2.dp).clickable { })
                }
            }
        }
        item { OutlinedButton({ estado.salir() }, Modifier.fillMaxWidth()) { Text("Salir de esta cuenta") } }
    }
    if (revocar) AlertDialog(
        onDismissRequest = { revocar = false },
        title = { Text("¿Cerrar todas las sesiones?") },
        text = { Text("Todos los teléfonos (incluido este) tendrán que entrar otra vez con la clave.") },
        confirmButton = { TextButton({ revocar = false; estado.revocarTodo() }) { Text("Sí, cerrar todo", color = Rojo) } },
        dismissButton = { TextButton({ revocar = false }) { Text("Cancelar") } },
    )
}

/** Ajustes del bot por secciones. La lista llega del servidor: un ajuste nuevo allá aparece aquí solo. */
@Composable
private fun Ajustes(ui: EstadoUi, estado: EstadoApp) {
    LaunchedEffect(Unit) { estado.cargarAjustes() }
    val datos = ui.ajustes
    val lista = remember(datos) { datos?.optJSONArray("ajustes")?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } } ?: emptyList() }
    val secciones = remember(datos) { datos?.optJSONArray("secciones")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: emptyList() }
    var abierta by rememberSaveable { mutableStateOf<String?>(null) }
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { Encabezado("Ajustes", ui, "Configura el bot por secciones") }
        if (datos == null) item { Text("Cargando…", style = MaterialTheme.typography.bodySmall) }
        secciones.forEach { sec ->
            item(key = sec) {
                Tarjeta {
                    Row(Modifier.fillMaxWidth().clickable { abierta = if (abierta == sec) null else sec }.padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(sec, Modifier.weight(1f), fontWeight = FontWeight.SemiBold)
                        Text(if (abierta == sec) "▲" else "▼")
                    }
                    if (abierta == sec) lista.filter { it.optString("seccion") == sec }.forEach { a ->
                        HorizontalDivider(Modifier.padding(vertical = 8.dp))
                        CampoAjuste(a, ui.ocupado) { v -> estado.guardarAjuste(a.optString("id"), v) }
                    }
                    if (abierta == sec && sec.contains("Inteligencia")) {
                        HorizontalDivider(Modifier.padding(vertical = 8.dp))
                        Button({ estado.probarIA() }, Modifier.fillMaxWidth(), enabled = !ui.ocupado) { Text("🧪 Probar IA") }
                        ui.pruebaIA?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = if (it.contains("✅")) Verde else Rojo, modifier = Modifier.padding(top = 6.dp)) }
                    }
                }
            }
        }
        item { Text("Los comandos y los grupos de #code se manejan en Más y en Grupos.\nVersión de la app: ${com.asuna.nexus.admin.BuildConfig.VERSION_NAME}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
}

@Composable
private fun CampoAjuste(a: JSONObject, ocupado: Boolean, guardar: (Any) -> Unit) {
    val tipo = a.optString("tipo")
    Text(a.optString("titulo"), fontWeight = FontWeight.Medium)
    Text(a.optString("ayuda"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    when (tipo) {
        "bool" -> Switch(a.optBoolean("valor"), { guardar(it) }, enabled = !ocupado)
        "opcion" -> {
            val ops = a.optJSONArray("opciones")
            Row(Modifier.fillMaxWidth().padding(top = 4.dp).horizontalScroll(androidx.compose.foundation.rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (i in 0 until (ops?.length() ?: 0)) {
                    val o = ops!!.getString(i)
                    FilterChip(a.optString("valor") == o, { guardar(o) }, label = { Text(o.removePrefix("claude-"), fontSize = 12.sp) }, enabled = !ocupado)
                }
            }
        }
        else -> {
            val inicial = if (tipo == "secreto") "" else a.opt("valor")?.toString() ?: ""
            // Secretos largos (ej. cookies.txt): caja de varias líneas para pegar, sin ocultar caracteres.
            val largoMulti = tipo == "textoLargo" || (tipo == "secreto" && a.optInt("largo") > 1000)
            var texto by remember(a.optString("id"), inicial) { mutableStateOf(inicial) }
            OutlinedTextField(
                texto, { texto = it },
                Modifier.fillMaxWidth().padding(top = 4.dp),
                placeholder = { if (tipo == "secreto") Text(if (a.optBoolean("puesto")) "•••••• (ya está puesta)" else "Sin poner") },
                singleLine = !largoMulti,
                minLines = if (largoMulti) 3 else 1,
                maxLines = if (largoMulti) 8 else 1,
                visualTransformation = if (tipo == "secreto" && !largoMulti) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
                keyboardOptions = KeyboardOptions(keyboardType = if (tipo == "numero") KeyboardType.Number else if (tipo == "secreto") KeyboardType.Password else KeyboardType.Text),
            )
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                if (tipo == "secreto" && a.optBoolean("puesto")) TextButton({ guardar("") }, enabled = !ocupado) { Text("Borrar", color = Rojo) }
                TextButton({ guardar(if (tipo == "numero") (texto.toIntOrNull() ?: 0) else texto); if (tipo == "secreto") texto = "" }, enabled = !ocupado && texto != inicial) { Text("Guardar") }
            }
        }
    }
}

/** "Más": las secciones restantes, agrupadas igual que en Inicio. */
@Composable
private fun Mas(ui: EstadoUi, estado: EstadoApp, seccion: Int, abrir: (Int) -> Unit) {
    if (seccion < 0) {
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item { Encabezado("Más", ui, "Todo lo demás") }
            item { Tarjeta("Comunidad") { Renglon("👤", "Usuarios, dinero y Owners", "", true) { abrir(2) } } }
            item { Tarjeta("Configuración") { Renglon("📜", "Comandos", "", true) { abrir(0) } } }
            item {
                Tarjeta("Sistema") {
                    Renglon("💾", "Copias y accesos", "", true) { abrir(1) }
                    Renglon("🖥️", "Servidor") { abrir(3) }
                }
            }
        }
        return
    }
    Column {
        TextButton({ abrir(-1) }, Modifier.padding(start = 8.dp, top = 4.dp)) { Text("‹ Más") }
        Box(Modifier.weight(1f)) {
            when (seccion) { 0 -> Comandos(ui, estado); 1 -> Administracion(ui, estado); 2 -> Usuarios(ui, estado); else -> Servidores(ui, estado) }
        }
    }
}

/** Grupos reales del WhatsApp del bot: buscar, sincronizar y controlar cada uno. */
@Composable
private fun Grupos(ui: EstadoUi, estado: EstadoApp) {
    var buscar by rememberSaveable { mutableStateOf("") }
    var salir by remember { mutableStateOf<JSONObject?>(null) }
    var comandosDe by remember { mutableStateOf<JSONObject?>(null) }
    LaunchedEffect(Unit) { estado.cargarGrupos(); estado.cargarAjustes(); estado.cargarPlugins() }
    val cmdGrupo = comandosDe
    if (cmdGrupo != null) {
        val arr = cmdGrupo.optJSONArray("comandosBloqueados")
        val bloq = remember(arr?.toString()) { (0 until (arr?.length() ?: 0)).map { arr!!.getString(it) }.toSet() }
        SelectorComandos("🧩 Comandos en " + cmdGrupo.optString("nombre").ifBlank { "este grupo" },
            "Apaga los comandos que NADIE puede usar aquí (menos tú y los admins). Si alguien los usa, el bot borra el mensaje y le advierte.",
            ui.plugins, bloq, ui.ocupado, { comandosDe = null }) { set -> estado.comandosDeGrupo(cmdGrupo.optString("jid"), set.toList()); comandosDe = null }
        return
    }
    val lista = remember(ui.grupos, buscar) {
        ui.grupos.filter { buscar.isBlank() || it.optString("nombre").contains(buscar.trim(), true) }
            .sortedWith(compareByDescending<JSONObject> { it.optBoolean("code") }.thenBy { it.optString("nombre").lowercase() })
    }
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { Encabezado("Grupos", ui, "${ui.grupos.size} grupos · ${ui.grupos.count { it.optBoolean("code") }} dan #code") }
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(buscar, { buscar = it }, Modifier.weight(1f), placeholder = { Text("🔎 Buscar grupo") }, singleLine = true)
                Spacer(Modifier.width(8.dp))
                Button({ estado.sincronizarGrupos() }, enabled = !ui.ocupado) { Text("↻ WhatsApp") }
            }
        }
        item {
            Text("Bot = responde ahí · 🤖 = se puede pedir #code · 🔞 = comandos +18.\nPara que #code funcione SOLO en los grupos con 🤖, enciende \"#code solo en grupos elegidos\" en Ajustes → Sub-bots.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        item {
            val callar = remember(ui.ajustes) {
                ui.ajustes?.optJSONArray("ajustes")?.let { a ->
                    (0 until a.length()).map { a.getJSONObject(it) }.firstOrNull { it.optString("id") == "subbots.calladoConPrincipal" }?.optBoolean("valor") ?: false
                } ?: false
            }
            Tarjeta {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("🤖 Callar sub-bots donde está Asuna", fontWeight = FontWeight.SemiBold)
                        Text("No responden en los grupos donde también está el bot principal (evita respuestas dobles). En sus propios grupos siguen normal.",
                            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Spacer(Modifier.width(8.dp))
                    Switch(callar, { estado.guardarAjuste("subbots.calladoConPrincipal", it) }, enabled = !ui.ocupado,
                        colors = androidx.compose.material3.SwitchDefaults.colors(checkedTrackColor = Violeta, checkedThumbColor = Color.White))
                }
            }
        }
        if (lista.isEmpty()) item { Tarjeta { Text(if (ui.grupos.isEmpty()) "Toca ↻ WhatsApp para traer los grupos donde está el bot." else "Ningún grupo con ese nombre.") } }
        lista.forEach { g ->
            item(key = g.optString("jid")) {
                Tarjeta {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(g.optString("nombre").ifBlank { "Grupo •••" + g.optString("jid").substringBefore("@").takeLast(5) }, fontWeight = FontWeight.SemiBold, maxLines = 1)
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(top = 4.dp)) {
                                if (g.optInt("miembros") > 0) Pastilla("👥 ${g.optInt("miembros")}")
                                Pastilla(if (g.optInt("activo") == 1) "🟢 Activo" else "⚫ Apagado", if (g.optInt("activo") == 1) Verde else MaterialTheme.colorScheme.onSurfaceVariant)
                                if (g.optBoolean("code")) Pastilla("🤖 #code", Lila)
                            }
                        }
                        TextButton({ salir = g }) { Text("Salir", color = Rojo) }
                    }
                    HorizontalDivider(Modifier.padding(vertical = 10.dp), color = MaterialTheme.colorScheme.outline.copy(alpha = 0.4f))
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceAround) {
                        Interruptor("Bot", g.optInt("activo") == 1) { estado.cambiarGrupo(g.optString("jid"), it) }
                        Interruptor("🤖 #code", g.optBoolean("code")) { estado.codeEnGrupo(g.optString("jid"), it) }
                        Interruptor("🔞 +18", g.optBoolean("mas18")) { estado.mas18EnGrupo(g.optString("jid"), it) }
                    }
                    ProteccionGrupo(g) { clave, si -> estado.protegerGrupo(g.optString("jid"), clave, si) }
                    val nBloq = g.optJSONArray("comandosBloqueados")?.length() ?: 0
                    TextButton({ comandosDe = g }, Modifier.fillMaxWidth()) {
                        Text("🧩 Comandos del principal" + if (nBloq > 0) " · $nBloq bloqueados" else "  ▸")
                    }
                }
            }
        }
    }
    salir?.let { g ->
        AlertDialog(
            onDismissRequest = { salir = null },
            title = { Text("¿El bot sale del grupo?") },
            text = { Text("\"${g.optString("nombre")}\": el bot principal se va del grupo. Para volver, alguien tiene que agregarlo otra vez.") },
            confirmButton = { TextButton({ estado.salirDeGrupo(g.optString("jid")); salir = null }) { Text("Sí, salir", color = Rojo) } },
            dismissButton = { TextButton({ salir = null }) { Text("Cancelar") } },
        )
    }
}

private val PROTECCION = listOf(
    "links" to "🔗 Anti links (todos)", "spam" to "🌀 Anti spam", "imagenes" to "🖼️ Anti imágenes", "videos" to "🎬 Anti videos",
    "stickers" to "🎭 Anti stickers", "audios" to "🎙️ Anti audios", "documentos" to "📄 Anti archivos", "contactos" to "👤 Anti contactos",
    "expulsar" to "🚪 Sacar a la 3.ª advertencia",
)

/** Qué está prohibido en el grupo: el bot lo borra y manda una advertencia. */
@Composable
private fun ProteccionGrupo(g: JSONObject, cambiar: (String, Boolean) -> Unit) {
    var abierto by rememberSaveable(g.optString("jid")) { mutableStateOf(false) }
    val p = g.optJSONObject("proteccion") ?: JSONObject()
    val activas = PROTECCION.count { it.first != "expulsar" && p.optBoolean(it.first) }
    TextButton({ abierto = !abierto }, Modifier.fillMaxWidth()) {
        Text("🛡️ Protección" + (if (activas > 0) " · $activas activas" else "") + (if (abierto) "  ▲" else "  ▼"))
    }
    if (!abierto) return
    Text("Borra lo prohibido y manda una advertencia. No aplica a los admins. El bot debe ser admin del grupo.",
        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    PROTECCION.forEach { (clave, titulo) ->
        Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(titulo, Modifier.weight(1f))
            Switch(p.optBoolean(clave), { cambiar(clave, it) }, colors = androidx.compose.material3.SwitchDefaults.colors(checkedTrackColor = Violeta, checkedThumbColor = Color.White))
        }
    }
}

@Composable
private fun Interruptor(texto: String, valor: Boolean, cambiar: (Boolean) -> Unit) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Text(texto, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Switch(valor, cambiar, colors = androidx.compose.material3.SwitchDefaults.colors(checkedTrackColor = Violeta, checkedThumbColor = Color.White))
    }
}


/** Fondo con brillo morado arriba: da el aire futurista sin gastar batería (es un degradado fijo). */
private val FondoNeon = Brush.verticalGradient(listOf(Uva.copy(alpha = 0.35f), Noche, Noche))

/** Hora de 0 a 23 con botones − y +. */
@Composable
private fun SelectorHora(texto: String, hora: Int, cambiar: (Int) -> Unit) {
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(texto, Modifier.weight(1f))
        TextButton({ cambiar((hora + 23) % 24) }) { Text("−", fontSize = 20.sp) }
        Text("%02d:00".format(hora), fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, color = Lila)
        TextButton({ cambiar((hora + 1) % 24) }) { Text("+", fontSize = 20.sp) }
    }
}

/** Grupos donde está el bot: dónde responde (todos o solo los marcados) y salir de uno. */
@Composable
private fun GruposDelBot(cfg: JSONObject, grupos: List<JSONObject>, ocupado: Boolean, sincronizar: () -> Unit, salir: (String) -> Unit, permitir: (Set<String>) -> Unit) {
    val permitidos = remember(cfg) { cfg.optJSONArray("gruposPermitidos")?.let { a -> (0 until a.length()).map { a.getString(it) }.toSet() } ?: emptySet() }
    var confirmarSalir by remember { mutableStateOf<JSONObject?>(null) }
    var verTodos by remember { mutableStateOf(false) }
    Tarjeta("Grupos de este bot (${grupos.size})") {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(if (permitidos.isEmpty()) "Responde en todos sus grupos" else "Responde solo en ${permitidos.size} grupo(s)", Modifier.weight(1f), style = MaterialTheme.typography.bodySmall)
            OutlinedButton(sincronizar, enabled = !ocupado) { Text("↻ WhatsApp") }
        }
        if (grupos.isEmpty()) Text("Sin datos todavía. Toca ↻ WhatsApp (el bot debe estar conectado).", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 6.dp))
        (if (verTodos) grupos else grupos.take(12)).forEach { g ->
            val jid = g.optString("jid")
            Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(g.optString("nombre").ifBlank { jid }, fontWeight = FontWeight.Medium, maxLines = 1)
                    Text("👥 ${g.optInt("miembros")} miembros", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                androidx.compose.material3.Checkbox(permitidos.isEmpty() || jid in permitidos, { si ->
                    // Al desmarcar el primero, pasa de "todos" a "solo los marcados".
                    val base = if (permitidos.isEmpty()) grupos.map { it.optString("jid") }.toSet() else permitidos
                    val nuevo = if (si) base + jid else base - jid
                    permitir(if (nuevo.size == grupos.size) emptySet() else nuevo)
                }, enabled = !ocupado)
                TextButton({ confirmarSalir = g }) { Text("Salir", color = Rojo) }
            }
        }
        if (grupos.size > 12) TextButton({ verTodos = !verTodos }) { Text(if (verTodos) "Ver menos" else "Ver los ${grupos.size}") }
        if (permitidos.isNotEmpty()) TextButton({ permitir(emptySet()) }) { Text("✅ Responder en todos") }
    }
    confirmarSalir?.let { g ->
        AlertDialog(
            onDismissRequest = { confirmarSalir = null },
            title = { Text("¿Salir de ${g.optString("nombre")}?") },
            text = { Text("El bot se va del grupo. Para volver, alguien debe agregarlo otra vez.") },
            confirmButton = { TextButton({ salir(g.optString("jid")); confirmarSalir = null }) { Text("Sí, salir", color = Rojo) } },
            dismissButton = { TextButton({ confirmarSalir = null }) { Text("Cancelar") } },
        )
    }
}

/** Lista de comandos agrupada por categoría; cada categoría se abre y se cierra. */
@Composable
private fun ComandosPorCategoria(plugins: List<JSONObject>, fila: @Composable (JSONObject) -> Unit) {
    val porCat = remember(plugins) { plugins.groupBy { it.optString("categoria").ifBlank { "Otros" } }.toSortedMap() }
    var abierta by rememberSaveable { mutableStateOf<String?>(null) }
    porCat.forEach { (cat, lista) ->
        val activos = lista.count { it.optBoolean("activo", true) }
        Row(
            Modifier.fillMaxWidth().padding(vertical = 4.dp)
                .background(if (abierta == cat) Uva.copy(alpha = 0.35f) else MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f), androidx.compose.foundation.shape.RoundedCornerShape(14.dp))
                .clickable { abierta = if (abierta == cat) null else cat }.padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(cat, Modifier.weight(1f), fontWeight = FontWeight.SemiBold)
            Pastilla("$activos/${lista.size}", if (activos == lista.size) Verde else Ambar)
            Spacer(Modifier.width(8.dp))
            Text(if (abierta == cat) "▲" else "▼", color = Lila)
        }
        if (abierta == cat) Column(Modifier.padding(start = 8.dp)) { lista.forEach { fila(it) } }
    }
}


/** Todos los comandos por categoría: tocar una categoría la abre; el interruptor apaga el comando en todos los bots. */
@Composable
private fun Comandos(ui: EstadoUi, estado: EstadoApp) {
    LaunchedEffect(Unit) { estado.cargarAdmin() }
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { Encabezado("Comandos", ui, "${ui.plugins.size} comandos · apagar uno lo apaga en todos los bots") }
        item {
            Tarjeta("Por categoría") {
                ComandosPorCategoria(ui.plugins) { p ->
                    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("#" + p.optString("nombre").ifBlank { p.optString("id") }, fontWeight = FontWeight.Medium)
                            Text("${p.optInt("usos")} usos · ${p.optInt("errores")} errores · ${p.optInt("msPromedio")} ms",
                                style = MaterialTheme.typography.bodySmall, color = if (p.optLong("cuarentenaHasta") > System.currentTimeMillis()) Rojo else MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Switch(p.optBoolean("activo"), { estado.activarPlugin(p.optString("id"), it) })
                    }
                }
            }
        }
    }
}
