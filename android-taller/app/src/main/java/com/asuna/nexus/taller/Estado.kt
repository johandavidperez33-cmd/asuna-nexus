package com.asuna.nexus.taller

import android.app.Application
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

enum class Pantalla { ENTRAR, BLOQUEADA, CHAT }
/** Lo que se abre encima de las pestañas. */
enum class Panel { MENU, AJUSTES, APARIENCIA, VISOR }
/** Un archivo del código abierto, o los cambios de uno. */
data class Visor(val ruta: String, val texto: String, val cambios: Boolean, val cortado: Boolean = false)
/** Un archivo que el Owner va a mandar. Se sube apenas lo elige; `id` llega cuando terminó. */
data class Subida(val clave: String, val nombre: String, val clase: String, val avance: Float = 0f, val id: String? = null, val mini: Bitmap? = null)

private const val MAX_ARCHIVO = 100L * 1024 * 1024
private const val MAX_ADJUNTOS = 10
/** Instalar un plugin puede tardar: el servidor espera hasta 150 s. */
private const val LARGO = 170_000

class Estado @JvmOverloads constructor(app: Application, private val api: Api = Api()) : AndroidViewModel(app) {
    private val boveda = Boveda(app)
    val vistas = Vistas { api.traer("muestra?id=${enUrl(it)}") }
    private val guardarropa = Guardarropa(app)
    private val actualizador = Actualizador(app, api)
    private var conexion: Job? = null
    /** Lo último elegido (modelo, plan…), para mostrarlo desde que abre la app y no esperar la conexión. Manda el servidor. */
    private val elegido = app.getSharedPreferences("elegido", Application.MODE_PRIVATE)

    var pantalla by mutableStateOf(if (boveda.tieneSesion) Pantalla.BLOQUEADA else Pantalla.ENTRAR); internal set
    var pestana by mutableStateOf(Pestana.CHAT)
    var panel by mutableStateOf<Panel?>(null)
    /** Lo que se abrió desde el menú vuelve al menú; lo demás, al chat. */
    private var desdeMenu = false
    fun abrirMenu() { desdeMenu = true; panel = Panel.MENU }
    fun ir(p: Pestana) { pestana = p; panel = null }
    fun volver() = when {
        panel == Panel.VISOR -> panel = null
        desdeMenu && panel != Panel.MENU -> { pestana = Pestana.CHAT; panel = Panel.MENU }
        else -> alChat()
    }
    fun alChat() { desdeMenu = false; panel = null; pestana = Pestana.CHAT }
    var apariencia by mutableStateOf(guardarropa.leer()); internal set
    var aviso by mutableStateOf<String?>(null)
    /** Lo que se está haciendo ahora. Una acción de cada clase a la vez: un doble toque no manda dos veces. */
    var enCurso by mutableStateOf(setOf<String>()); internal set
    val ocupado get() = CHAT in enCurso

    var mensajes by mutableStateOf(listOf<Mensaje>()); internal set
    var parcial by mutableStateOf(""); internal set
    var conectado by mutableStateOf(false); internal set
    /** Ya se intentó y no hubo respuesta: seguramente no hay internet. */
    var sinRed by mutableStateOf(false); internal set
    private var enVivo = false
    var vivo by mutableStateOf(Vivo(ajustes = leerAjustes(elegido.getString("json", null)?.let { runCatching { JSONObject(it) }.getOrNull() }))); internal set
    private fun recordar(a: Ajustes) = elegido.edit().putString("json", a.aJson().toString()).apply()
    var bot by mutableStateOf<Bot?>(null); internal set
    var borrador by mutableStateOf("")
    val subidas = mutableStateListOf<Subida>()

    var equipo by mutableStateOf<Equipo?>(null); internal set
    var plugins by mutableStateOf<List<Plugin>?>(null); internal set
    var ofertas by mutableStateOf<List<Oferta>?>(null); internal set
    var conexiones by mutableStateOf<List<Conexion>?>(null); internal set
    var cambios by mutableStateOf<Cambios?>(null); internal set
    var archivos by mutableStateOf<List<String>?>(null); internal set
    var visor by mutableStateOf<Visor?>(null); internal set
    var registro by mutableStateOf<List<Suceso>?>(null); internal set
    var consumo by mutableStateOf<Consumo?>(null); internal set

    // ── Entrar y salir ──

    fun entrar(clave: String) = tarea("entrar") {
        val r = io { api.pedir("entrar", JSONObject().put("clave", clave).put("dispositivo", "${Build.MANUFACTURER} ${Build.MODEL}")) }
        val token = r.getString("token")
        io { boveda.guardar(token) }
        abrir(token)
    }

    fun desbloquear() { abrir(boveda.leer() ?: return olvidar("Vuelve a entrar con tu clave")) }

    private fun abrir(token: String) {
        api.token = token
        pantalla = Pantalla.CHAT
        conectar()
        porSubir.toList().also { porSubir.clear() }.let(::adjuntar)
    }

    fun bloquear() {
        if (pantalla != Pantalla.CHAT) return
        desconectar()
        api.token = null
        pantalla = Pantalla.BLOQUEADA
    }

    fun olvidar(motivo: String? = null) {
        desconectar()
        pausarVoz()
        boveda.borrar()
        api.token = null
        mensajes = emptyList(); parcial = ""; borrador = ""; subidas.clear(); porSubir.clear()
        equipo = null; plugins = null; ofertas = null; conexiones = null; cambios = null; archivos = null; visor = null; registro = null; consumo = null
        vistas.borrar()
        alChat()
        aviso = motivo
        pantalla = Pantalla.ENTRAR
    }

    fun conectar() {
        if (pantalla != Pantalla.CHAT || api.token == null || conexion?.isActive == true) return
        conexion = viewModelScope.launch {
            launch { while (isActive) { runCatching { leerBot() }; delay(20_000) } }
            launch { while (isActive) { runCatching { buscarVersion() }; delay(60_000) } }
            enVivo = false
            launch { respaldo() }
            var espera = 1_000L
            while (isActive) {
                val llego = AtomicBoolean()
                // Si abre pero no llega nada, está atascada: se corta y se empieza otra.
                val vigia = launch(Dispatchers.IO) { delay(15_000); if (!llego.get()) api.corte()() }
                try {
                    withContext(Dispatchers.IO) {
                        api.escuchar(mensajes.lastOrNull()?.n ?: 0) { tipo, d ->
                            espera = 1_000L
                            llego.set(true)
                            if (isActive) viewModelScope.launch { enVivo = true; recibir(tipo, d) }
                        }
                    }
                } catch (e: CancellationException) { throw e } catch (e: ErrorApi) {
                    if (e.codigo == 401) { olvidar(e.message); return@launch }
                } catch (_: Exception) { /* sin red: se reintenta */ } finally { vigia.cancel() }
                enVivo = false
                delay(espera)
                espera = (espera * 2).coerceAtMost(15_000)
            }
        }
    }

    /** Mientras no hay conexión en vivo, pregunta cada pocos segundos: el chat sigue andando aunque la red la bloquee. */
    private suspend fun respaldo() {
        while (true) {
            delay(4_000)
            if (enVivo) continue
            try {
                val d = io { api.pedir("aldia?desde=${mensajes.lastOrNull()?.n ?: 0}", espera = 12_000) }
                if (enVivo) continue
                recibir("historial", d.getJSONObject("historial"))
                recibir("estado", d.getJSONObject("estado"))
            } catch (e: CancellationException) { throw e } catch (e: Exception) {
                if (e is ErrorApi && e.codigo == 401) return olvidar(e.message)
                if (!enVivo) { conectado = false; sinRed = true }
            }
        }
    }

    fun desconectar() {
        conexion?.cancel()
        conexion = null
        conectado = false
        // Fuera del hilo de la pantalla: cerrar la red puede tardar.
        val cortar = api.corte()
        viewModelScope.launch(Dispatchers.IO) { cortar() }
    }

    private fun recibir(tipo: String, d: JSONObject) {
        when (tipo) {
            "historial" -> {
                mensajes = unir(mensajes, d.getJSONArray("eventos").lista(::leerMensaje), d.getLong("primero"))
                parcial = d.getString("parcial")
                conectado = true
                sinRed = false
            }
            "evento" -> {
                val m = leerMensaje(d)
                val nuevo = m.n > (mensajes.lastOrNull()?.n ?: 0)
                mensajes = unir(mensajes, listOf(m))
                if (m.tipo == "claude") parcial = ""
                if (nuevo) contarEnVoz(m)
            }
            "parcial" -> parcial += d.getString("texto")
            "estado" -> { val antes = vivo.ajustes; vivo = leerVivo(d); if (vivo.ajustes != antes) recordar(vivo.ajustes); if (!vivo.trabajando) parcial = "" }
        }
    }

    private suspend fun leerBot() {
        val j = io { api.pedir("bot") }
        fun num(k: String) = if (j.isNull(k)) null else j.getInt(k)
        bot = Bot(j.getBoolean("encendido"), num("subbots"), num("total"), num("memoriaMb"), num("libreMb"))
    }

    // ── Conversación ──

    /** `delBorrador` manda también los archivos y vacía lo escrito. */
    fun enviar(texto: String, delBorrador: Boolean = false, siFalla: () -> Unit = {}): Boolean {
        val van = if (delBorrador) subidas.toList() else emptyList()
        if (van.any { it.id == null }) { aviso = "Espera a que terminen de subir los archivos."; return false }
        if (texto.isBlank() && van.isEmpty()) return false
        return tarea(CHAT, siFalla) {
            io { api.pedir("mensaje", JSONObject().put("texto", texto.trim()).put("adjuntos", JSONArray(van.map { it.id })), LARGO) }
            if (delBorrador) { if (texto == borrador) borrador = ""; subidas.removeAll(van) }
        }
    }

    fun responder(id: String, si: Boolean, respuestas: Map<String, String> = emptyMap(), siempre: Boolean = false) = tarea(CHAT) {
        io { api.pedir("permiso", JSONObject().put("id", id).put("si", si).put("respuestas", JSONObject(respuestas)).put("siempre", siempre)) }
    }
    fun parar() { pausarVoz(); tarea("parar") { io { api.pedir("parar", JSONObject()) } } }
    fun nueva() = tarea(CHAT) { io { api.pedir("nueva", JSONObject()) } }
    fun salir(todos: Boolean) = tarea(CHAT) { io { api.pedir("salir", JSONObject().put("todos", todos)) }; olvidar() }

    fun ajustar(modelo: String? = null, esfuerzo: String? = null, modo: String? = null) = tarea("ajustes") {
        val j = JSONObject()
        modelo?.let { j.put("modelo", it) }; esfuerzo?.let { j.put("esfuerzo", it) }; modo?.let { j.put("modo", it) }
        vivo = vivo.copy(ajustes = leerAjustes(io { api.pedir("ajustes", j) })).also { recordar(it.ajustes) }
    }

    fun elegirPlan(id: String) = tarea("ajustes") {
        try { vivo = vivo.copy(ajustes = leerAjustes(io { api.pedir("plan", JSONObject().put("plan", id), LARGO) })).also { recordar(it.ajustes) } }
        // También si falló a medias: que los interruptores muestren lo que de verdad quedó.
        finally { equipo = null; plugins = null; conexiones = null; cargarEquipo(fresco = true) }
    }

    /** Deja un pedido listo en el chat para que el Owner lo complete o lo mande. */
    fun preparar(texto: String) { borrador = texto; alChat() }

    // ── Archivos ──

    private val porSubir = mutableListOf<Uri>()
    private val turnoSubida = Mutex()
    /** El Owner está en el selector de archivos o en un permiso: no es momento de actualizar la app. */
    var eligiendo = false

    fun adjuntar(uris: List<Uri>) {
        if (uris.isEmpty()) return
        // Si se demoró eligiendo, la app se bloqueó: se suben al poner la huella.
        if (api.token == null) { porSubir += uris; return }
        val caben = MAX_ADJUNTOS - subidas.size
        if (uris.size > caben) aviso = "Máximo $MAX_ADJUNTOS archivos por mensaje."
        uris.take(caben.coerceAtLeast(0)).forEach(::subir)
    }

    fun quitarSubida(clave: String) { subidas.removeAll { it.clave == clave } }

    private fun cambiar(clave: String, f: (Subida) -> Subida) { val i = subidas.indexOfFirst { it.clave == clave }; if (i >= 0) subidas[i] = f(subidas[i]) }

    private fun subir(uri: Uri) {
        val clave = UUID.randomUUID().toString()
        subidas += Subida(clave, "archivo", "archivo")
        viewModelScope.launch {
            val temporal = File(getApplication<Application>().cacheDir, "subida-$clave")
            try {
                turnoSubida.withLock {
                    val lector = getApplication<Application>().contentResolver
                    val sigue = { subidas.any { it.clave == clave } }
                    if (!sigue()) return@withLock
                    val r = io {
                        val clase = when (lector.getType(uri)?.substringBefore('/')) { "image" -> "foto"; "video" -> "video"; "audio" -> "audio"; else -> "archivo" }
                        var nombre = "archivo"; var largo = -1L
                        lector.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                            if (c.moveToFirst()) { c.getString(0)?.let { nombre = it }; if (!c.isNull(1)) largo = c.getLong(1) }
                        }
                        viewModelScope.launch { cambiar(clave) { it.copy(nombre = nombre, clase = clase) } }
                        val abierto: InputStream
                        val foto = if (clase == "foto") runCatching { prepararFoto(uri) }.getOrNull() else null
                        if (foto != null) {
                            temporal.outputStream().use { foto.compress(Bitmap.CompressFormat.JPEG, 88, it) }
                            val mini = Bitmap.createScaledBitmap(foto, 144, maxOf(1, foto.height * 144 / foto.width), true)
                            foto.recycle()
                            viewModelScope.launch { cambiar(clave) { it.copy(mini = mini) } }
                            nombre = nombre.substringBeforeLast('.') + ".jpg"
                            largo = temporal.length(); abierto = temporal.inputStream()
                        } else {
                            if (largo <= 0) {
                                lector.openInputStream(uri)?.use { e -> temporal.outputStream().use { e.copyTo(it) } } ?: throw IOException("No se pudo abrir")
                                largo = temporal.length(); abierto = temporal.inputStream()
                            } else abierto = lector.openInputStream(uri) ?: throw IOException("No se pudo abrir")
                        }
                        if (largo > MAX_ARCHIVO) { abierto.close(); throw ErrorApi(413, "$nombre pesa más de 100 MB. Recórtalo o mándalo en partes.") }
                        abierto.use { e -> api.subir(nombre, e, largo, sigue) { a -> viewModelScope.launch { cambiar(clave) { it.copy(avance = a) } } } }
                    }
                    cambiar(clave) { it.copy(id = r.getString("id"), clase = r.optString("clase", it.clase), avance = 1f) }
                }
            } catch (e: CancellationException) { throw e } catch (e: Exception) {
                if (subidas.any { it.clave == clave }) { quitarSubida(clave); aviso = (e as? ErrorApi)?.message ?: "No se pudo subir el archivo. Inténtalo otra vez." }
            } finally { temporal.delete() }
        }
    }

    private fun prepararFoto(uri: Uri): Bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(getApplication<Application>().contentResolver, uri)) { d, info, _ ->
        d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        val mayor = maxOf(info.size.width, info.size.height)
        if (mayor > 1600) d.setTargetSize(maxOf(1, info.size.width * 1600 / mayor), maxOf(1, info.size.height * 1600 / mayor))
    }

    // ── Equipo ──

    fun cargarEquipo(fresco: Boolean = false) = cargar("equipo") { equipo = leerEquipo(io { api.pedir(if (fresco) "equipo?fresco=1" else "equipo", espera = 90_000) }) }
    fun cargarPlugins() = cargar("verPlugins") { plugins = leerPlugins(io { api.pedir("plugins", espera = 90_000) }.optJSONArray("plugins")) }
    fun cargarConexiones() = cargar("verConexiones") { conexiones = leerConexiones(io { api.pedir("conexiones", espera = 90_000) }.optJSONArray("conexiones")) }
    fun buscarPlugins(q: String) = cargar("buscar") { ofertas = leerOfertas(io { api.pedir("plugins?buscar=${enUrl(q)}", espera = LARGO) }.optJSONArray("plugins")) }

    fun encender(skill: Boolean, nombre: String, si: Boolean) = tarea("equipo") {
        io { api.pedir(if (skill) "skill" else "agente", JSONObject().put("nombre", nombre).put("encender", si), 90_000) }
        fun cambiada(l: List<Pieza>) = l.map { if (it.nombre == nombre) it.copy(encendida = si) else it }
        equipo = equipo?.let { if (skill) it.copy(skills = cambiada(it.skills)) else it.copy(agentes = cambiada(it.agentes)) }
    }
    fun olvidarRegla(regla: String) = tarea("equipo") {
        io { api.pedir("olvidar", JSONObject().put("regla", regla)) }
        equipo = equipo?.let { it.copy(permisos = it.permisos - regla) }
    }
    fun plugin(accion: String, id: String) = tarea("plugins") {
        io { api.pedir("plugins", JSONObject().put("accion", accion).put("id", id), LARGO) }
        ofertas = ofertas?.map { if (it.id == id) it.copy(puesto = accion == "instalar" || (it.puesto && accion != "quitar")) else it }
        cargarPlugins(); cargarEquipo(fresco = true)
    }
    fun tienda(repo: String) = tarea("plugins") { io { api.pedir("plugins", JSONObject().put("tienda", repo.trim()), LARGO) }; ofertas = null; aviso = "Tienda agregada. Ya puedes buscar sus plugins." }
    fun conexion(nombre: String, accion: String) = tarea("conexiones") {
        io { api.pedir("conexiones", JSONObject().put("nombre", nombre).put("accion", accion), 90_000) }
        cargarConexiones()
    }

    // ── Código, registro y consumo ──

    fun cargarCambios() = cargar("cambios") { cambios = leerCambios(io { api.pedir("cambios") }) }
    fun cargarArchivos() = cargar("archivos") { archivos = io { api.pedir("archivos") }.optJSONArray("archivos").textos() }
    fun cargarRegistro() = cargar("registro") { registro = leerRegistro(io { api.pedir("registro") }.optJSONArray("lineas")) }
    fun cargarConsumo() = cargar("consumo") { consumo = leerConsumo(io { api.pedir("consumo") }) }
    fun abrirArchivo(ruta: String, cambios: Boolean) = cargar("visor") {
        val j = io { api.pedir((if (cambios) "cambio" else "archivo") + "?ruta=" + enUrl(ruta)) }
        visor = Visor(ruta, j.getString("texto"), cambios, j.optBoolean("cortado"))
        panel = Panel.VISOR
    }

    // ── Apariencia ──

    fun vestir(a: Apariencia) { apariencia = a; guardarropa.guardar(a); if (pestana !in a.pestanas) pestana = Pestana.CHAT; if (!a.leer && !manosLibres) voz.callar() }

    // ── Voz ──

    val dictado = Dictado(app) { aviso = it }.apply { alAbortar = { t -> borrador = juntar(borrador, t); manosLibres = false } }
    val voz = Voz(app)
    /** Conversación hablada: manda al hacer silencio, lee la respuesta y vuelve a escuchar. Los permisos nunca se aprueban con la voz. */
    var manosLibres by mutableStateOf(false); internal set

    fun dictar() {
        voz.callar()
        dictado.empezar { if (manosLibres) terminarDictado(mandar = true) }
    }
    fun terminarDictado(mandar: Boolean) = dictado.terminar { t ->
        borrador = juntar(borrador, t)
        if (mandar && !enviar(borrador, delBorrador = true) { manosLibres = false }) manosLibres = false
    }
    fun cancelarDictado() { dictado.soltar(); voz.callar(); manosLibres = false }
    fun cambiarManosLibres() { manosLibres = !manosLibres; if (manosLibres && !dictado.oyendo && !vivo.trabajando) dictar() }
    /** Al salir de la app el micrófono se apaga, sin perder lo dictado. */
    fun pausarVoz() {
        borrador = juntarSiHay(borrador, dictado.soltar())
        manosLibres = false
        voz.callar()
    }
    private fun juntarSiHay(a: String, b: String) = if (b.isBlank()) a else juntar(a, b)

    private fun contarEnVoz(m: Mensaje) {
        if (!manosLibres && !apariencia.leer) return
        if (dictado.oyendo) return
        val texto = when (m.tipo) {
            "turno" -> paraVoz(mensajes.takeLastWhile { it.tipo != "usuario" }.lastOrNull { it.tipo == "claude" }?.texto.orEmpty()).ifBlank { "Listo." }
            in PIDEN -> "Necesito tu respuesta. Mírala en la pantalla."
            "error" -> "Hubo un problema. " + paraVoz(m.texto, 200)
            else -> return
        }
        voz.decir(texto) { if (manosLibres && !vivo.trabajando && !dictado.oyendo) dictar() }
    }

    // ── Actualización de la app ──

    var version by mutableStateOf<Version?>(null); internal set
    var bajando by mutableStateOf<Float?>(null); internal set
    var lista by mutableStateOf(false); internal set
    var novedades by mutableStateOf(actualizador.recienActualizada())
    val puedeInstalar get() = actualizador.puedeInstalar
    fun permisoInstalar(): Intent = actualizador.pedirPermiso()

    private suspend fun buscarVersion() {
        val v = io { actualizador.buscar() } ?: return
        if (v != version) { version = v; lista = false }
        if (!lista && apariencia.sola) bajar(v)
    }
    private suspend fun bajar(v: Version) {
        if (bajando != null) return
        bajando = 0f
        try { io { actualizador.bajar(v) { a -> viewModelScope.launch { if (bajando != null) bajando = a } } }; lista = true } finally { bajando = null }
    }
    fun actualizarYa() = tarea("actualizar") {
        val v = version ?: return@tarea
        if (!lista) bajar(v)
        if (lista) io { actualizador.instalar() }
    }
    /** Al salir de la app se instala sola, si no hay nada a medias. Desde Android 12 no pregunta nada. */
    fun instalarAlSalir() {
        if (!lista || !apariencia.sola || Build.VERSION.SDK_INT < 31 || eligiendo || subidas.isNotEmpty() || borrador.isNotBlank() || !puedeInstalar) return
        FONDO.launch { runCatching { actualizador.instalar() } }
    }

    // ── Piezas internas ──

    override fun onCleared() { dictado.soltar(); voz.cerrar() }

    private suspend fun <T> io(f: () -> T): T = withContext(Dispatchers.IO) { f() }

    /** Lecturas: sin sesión abierta no hacen nada. */
    private fun cargar(clave: String, f: suspend () -> Unit) { if (api.token != null) tarea(clave, f = f) }

    private fun tarea(clave: String, siFalla: () -> Unit = {}, f: suspend () -> Unit): Boolean {
        if (clave in enCurso) return false
        enCurso += clave
        if (clave == CHAT) aviso = null
        viewModelScope.launch {
            try { f() } catch (e: CancellationException) { throw e } catch (e: Exception) {
                siFalla()
                val conSesion = api.token != null
                if (e is ErrorApi && e.codigo == 401 && conSesion) olvidar(e.message)
                else if (conSesion || pantalla == Pantalla.ENTRAR) aviso = (e as? ErrorApi)?.message ?: "No se pudo. Revisa tu internet y mira el chat antes de repetir."
            } finally { enCurso -= clave }
        }
        return true
    }

    private companion object {
        const val CHAT = "chat"
        /** Vive más que la pantalla: la instalación empieza justo cuando el Owner sale. */
        val FONDO = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    }
}
