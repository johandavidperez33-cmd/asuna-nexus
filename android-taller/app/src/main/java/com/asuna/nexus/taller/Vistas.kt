package com.asuna.nexus.taller

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.util.LruCache
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import java.nio.ByteBuffer
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Las vistas previas que manda Claude: las trae del taller y recuerda las últimas para no bajarlas dos veces. */
class Vistas(private val traer: (id: String) -> ByteArray) {
    var abierta by mutableStateOf<Parte.Vista?>(null)
    private val vistas = object : LruCache<String, Bitmap>(48 * 1024 * 1024) { override fun sizeOf(key: String, value: Bitmap) = value.byteCount }

    fun tengo(id: String): Bitmap? = vistas[id]
    fun recordar(id: String, b: Bitmap) { vistas.put(id, b) }
    fun borrar() { abierta = null; vistas.evictAll() }

    /** `lado` es lo más ancha que se necesita: en el chat no hace falta cargarla entera en memoria. */
    suspend fun imagen(id: String, lado: Int): Bitmap = withContext(Dispatchers.IO) {
        ImageDecoder.decodeBitmap(ImageDecoder.createSource(ByteBuffer.wrap(traer(id)))) { d, info, _ ->
            d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            val w = info.size.width
            if (w > lado) d.setTargetSize(lado, (info.size.height.toLong() * lado / w).toInt().coerceAtLeast(1))
        }
    }
    suspend fun pagina(id: String): String = withContext(Dispatchers.IO) { String(traer(id)) }
}

val LocalVistas = staticCompositionLocalOf<Vistas?> { null }

/** Lo que se está trayendo: null mientras llega. */
@Composable
private fun <T : Any> traido(clave: Any, ya: T?, pedir: suspend () -> T): Result<T>? = produceState(ya?.let { Result.success(it) }, clave) {
    if (value?.isSuccess == true) return@produceState
    value = null
    value = try { Result.success(pedir()) } catch (e: CancellationException) { throw e } catch (e: Exception) { Result.failure(e) }
}.value

private fun motivo(e: Throwable?) = (e as? ErrorApi)?.message ?: "No se pudo cargar. Revisa tu internet."

/** Una imagen en el chat, o la puerta para abrir una página. */
@Composable
fun VistaPrevia(v: Parte.Vista, modifier: Modifier = Modifier) {
    val vistas = LocalVistas.current ?: return Mini("🖼️ ${v.pie}", modifier)
    if (v.esPagina) return Row(
        modifier.fillMaxWidth().clip(Redondo).background(color.fondo).clickable(role = Role.Button) { vistas.abierta = v }.padding(12.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
    ) {
        Box(Modifier.size(42.dp).clip(Chico).background(color.hondo), Alignment.Center) { Icon(Iconos.Foto, null, Modifier.size(22.dp), tint = color.texto) }
        Column(Modifier.weight(1f)) { Mini(v.pie.ifBlank { "Vista previa" }, tinta = color.texto, tamano = 15, negrita = true, lineas = 2); Mini("Toca para abrirla") }
        Icon(Iconos.Derecha, null, Modifier.size(18.dp), tint = color.suave)
    }
    var intento by remember(v.id) { mutableIntStateOf(0) }
    val r = traido(v.id to intento, vistas.tengo(v.id)) { vistas.imagen(v.id, 1080).also { vistas.recordar(v.id, it) } }
    val b = r?.getOrNull()
    Column(modifier, Arrangement.spacedBy(4.dp)) {
        if (b != null) Image(b.asImageBitmap(), v.pie.ifBlank { "Vista previa" }, Modifier.heightIn(max = 380.dp).clip(Redondo).clickable(onClickLabel = "Ver en grande", role = Role.Button) { vistas.abierta = v }, contentScale = ContentScale.Fit)
        else Box(Modifier.fillMaxWidth().height(150.dp).clip(Redondo).background(color.fondo).clickable(enabled = r != null) { intento++ }.padding(14.dp), Alignment.Center) {
            if (r == null) CircularProgressIndicator(Modifier.size(22.dp), color = color.acento, strokeWidth = 2.dp)
            else Mini("${motivo(r.exceptionOrNull())}\nToca para probar otra vez.")
        }
        if (v.pie.isNotBlank()) Mini(v.pie)
    }
}

/** La vista previa en toda la pantalla, encima del chat: al volver, el chat sigue donde estaba. */
@Composable
fun VistaEntera(v: Parte.Vista, vistas: Vistas, alCerrar: () -> Unit) {
    BackHandler(onBack = alCerrar)
    Column(Modifier.fillMaxSize().background(color.fondo).pointerInput(Unit) { detectTapGestures { } }) {
        Cabeza(v.pie.ifBlank { "Vista previa" }, alCerrar)
        val r = if (v.esPagina) traido(v.id, null) { vistas.pagina(v.id) } else traido(v.id, null) { vistas.imagen(v.id, 2160) }
        // Mientras llega la grande se ve la del chat.
        val algo = r?.getOrNull() ?: vistas.tengo(v.id)
        when {
            algo is String -> Pagina(algo, Modifier.weight(1f).fillMaxWidth())
            algo is Bitmap -> Ampliable(algo, v.pie, Modifier.weight(1f).fillMaxWidth())
            r == null -> Esperando()
            else -> Vacio(motivo(r.exceptionOrNull()))
        }
    }
}

/** Se agranda con dos dedos o con doble toque. */
@Composable
private fun Ampliable(b: Bitmap, pie: String, modifier: Modifier) = BoxWithConstraints(modifier.clipToBounds()) {
    var zoom by remember { mutableFloatStateOf(1f) }
    var lugar by remember { mutableStateOf(Offset.Zero) }
    val w = constraints.maxWidth.toFloat(); val h = constraints.maxHeight.toFloat()
    fun mover(z: Float, a: Offset) {
        zoom = z.coerceIn(1f, 6f)
        val x = w * (zoom - 1) / 2; val y = h * (zoom - 1) / 2
        lugar = Offset(a.x.coerceIn(-x, x), a.y.coerceIn(-y, y))
    }
    val gesto = rememberTransformableState { z, p, _ -> mover(zoom * z, lugar + p) }
    Image(
        b.asImageBitmap(), pie,
        Modifier.fillMaxSize().pointerInput(w, h) { detectTapGestures(onDoubleTap = { t -> if (zoom > 1f) mover(1f, Offset.Zero) else mover(2.5f, (Offset(w / 2, h / 2) - t) * 1.5f) }) }
            .transformable(gesto).graphicsLayer { scaleX = zoom; scaleY = zoom; translationX = lugar.x; translationY = lugar.y },
        contentScale = ContentScale.Fit,
    )
}

/** Una página de ejemplo, encerrada: sin internet, sin archivos del teléfono y sin poder ir a otro lado. */
@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun Pagina(html: String, modifier: Modifier) = AndroidView({ c ->
    WebView(c).apply {
        settings.apply {
            javaScriptEnabled = true
            blockNetworkLoads = true
            allowFileAccess = false
            allowContentAccess = false
            useWideViewPort = true
            loadWithOverviewMode = true
            builtInZoomControls = true
            displayZoomControls = false
        }
        webViewClient = object : WebViewClient() { override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true }
        loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
    }
}, modifier, onRelease = { it.destroy() })

// ── Un mensaje como se ve en WhatsApp ──

private val FONDO_WA = Color(0xFF0B141A)
private val BURBUJA = Color(0xFF144D37)
private val LETRA_WA = Color(0xFFE9EDEF)
private val SUAVE_WA = Color(0xFF9DB8AD)
private const val ANCHO_WA = 340f

/** Se arma con la medida real de WhatsApp y se achica entero: los renglones se cortan donde se cortarán de verdad. */
@Composable
fun MensajeWhatsApp(m: Parte.WhatsApp, modifier: Modifier = Modifier) = Column(modifier.fillMaxWidth(), Arrangement.spacedBy(5.dp)) {
    if (m.titulo.isNotEmpty()) Mini(m.titulo, tinta = color.texto, tamano = 14, negrita = true)
    BoxWithConstraints(Modifier.fillMaxWidth().clip(Redondo).background(FONDO_WA)) {
        val escala = (maxWidth.value / (ANCHO_WA + 16)).coerceAtMost(1f)
        CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density * escala, 1f)) {
            Column(Modifier.padding(8.dp).widthIn(max = ANCHO_WA.dp).width(IntrinsicSize.Max).clip(RoundedCornerShape(12.dp, 2.dp, 12.dp, 12.dp)).background(BURBUJA).padding(4.dp)) {
                if (m.banner != null) Banner(m.banner)
                Column(Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 3.dp)) {
                    if (m.texto.isNotEmpty()) RenglonesWhatsApp(m.texto)
                    Text("3:45 p. m. ✓✓", Modifier.align(Alignment.End), color = SUAVE_WA, fontFamily = FontFamily.Default, fontSize = 11.sp, lineHeight = 14.sp)
                }
            }
        }
    }
}

@Composable
private fun Banner(id: String) {
    val vistas = LocalVistas.current ?: return
    val r = traido(id, vistas.tengo(id)) { vistas.imagen(id, 1080).also { vistas.recordar(id, it) } }
    val b = r?.getOrNull()
    val forma = RoundedCornerShape(9.dp)
    if (b != null) Image(b.asImageBitmap(), "Banner", Modifier.width((ANCHO_WA - 8).dp).aspectRatio((b.width.toFloat() / b.height).coerceAtLeast(0.78f)).clip(forma).clickable(onClickLabel = "Ver en grande") { vistas.abierta = Parte.Vista(id, "Banner") }, contentScale = ContentScale.Crop)
    else Box(Modifier.width((ANCHO_WA - 8).dp).height(170.dp).clip(forma).background(FONDO_WA), Alignment.Center) { Text(if (r == null) "Cargando el banner…" else "No cargó el banner", color = SUAVE_WA, fontSize = 14.sp) }
}

@Composable
private fun RenglonesWhatsApp(texto: String) {
    // Los renglones seguidos con ">" van juntos en una cita con su raya al lado.
    val trozos = remember(texto) { texto.lines().fold(mutableListOf<Pair<Boolean, MutableList<String>>>()) { l, r ->
        val cita = r.startsWith("> ")
        if (l.lastOrNull()?.first != cita) l += cita to mutableListOf()
        l.last().second += if (cita) r.drop(2) else r
        l
    } }
    trozos.forEach { (cita, l) ->
        val t = remember(l) { deWhatsApp(l.joinToString("\n")) }
        if (cita) Row(Modifier.height(IntrinsicSize.Min).padding(vertical = 2.dp)) {
            Box(Modifier.width(3.dp).fillMaxHeight().clip(RoundedCornerShape(2.dp)).background(SUAVE_WA))
            Text(t, Modifier.padding(start = 7.dp), color = SUAVE_WA, fontFamily = FontFamily.Default, fontSize = 16.sp, lineHeight = 21.sp)
        } else Text(t, color = LETRA_WA, fontFamily = FontFamily.Default, fontSize = 16.sp, lineHeight = 21.sp)
    }
}

private val FORMATO = Regex("""(?<![\p{L}\p{N}])([*_~`])(?=\S)(.+?)(?<=\S)\1(?![\p{L}\p{N}])""")
private val ESTILOS = mapOf("*" to SpanStyle(fontWeight = FontWeight.Bold), "_" to SpanStyle(fontStyle = FontStyle.Italic), "~" to SpanStyle(textDecoration = TextDecoration.LineThrough), "`" to SpanStyle(fontFamily = FontFamily.Monospace, background = Color(0x33000000)))

/** *negrita*, _cursiva_, ~tachado~ y `código`, con las reglas de WhatsApp. */
fun deWhatsApp(texto: String): AnnotatedString = buildAnnotatedString { conFormato(texto) }
private fun AnnotatedString.Builder.conFormato(t: String) {
    var i = 0
    for (m in FORMATO.findAll(t)) {
        append(t.substring(i, m.range.first))
        val (signo, dentro) = m.destructured
        withStyle(ESTILOS.getValue(signo)) { if (signo == "`") append(dentro) else conFormato(dentro) }
        i = m.range.last + 1
    }
    append(t.substring(i))
}
