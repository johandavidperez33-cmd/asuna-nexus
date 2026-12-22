package com.asuna.nexus.admin.data

import android.app.Application
import android.os.Build
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder

enum class Fase { BLOQUEADA, ENTRAR, LISTA }

/** Una página de una lista larga: se piden de a 50 con cursor, nunca todo junto. */
data class Lista(val items: List<JSONObject> = emptyList(), val siguiente: String? = null, val cargando: Boolean = false, val fin: Boolean = false)

data class EstadoUi(
    val fase: Fase = Fase.ENTRAR,
    val resumen: JSONObject? = null,
    val enVivo: Boolean = false,
    val sesiones: Lista = Lista(),
    val usuarios: Lista = Lista(),
    val owners: List<JSONObject> = emptyList(),
    val buscar: String = "",
    val plugins: List<JSONObject> = emptyList(),
    val auditoria: List<JSONObject> = emptyList(),
    val dispositivos: List<JSONObject> = emptyList(),
    val incidentes: List<JSONObject> = emptyList(),
    val grupos: List<JSONObject> = emptyList(),
    val copias: List<JSONObject> = emptyList(),
    val recursos: JSONObject? = null,
    val ajustes: JSONObject? = null,
    val configBot: JSONObject? = null,
    /** Grupos donde está el bot que se está configurando. */
    val gruposBot: List<JSONObject> = emptyList(),
    /** Resultado del botón "Probar IA". */
    val pruebaIA: String? = null,
    val comandosGlobal: List<String>? = null,
    val alertas: List<String> = emptyList(),
    val mensaje: String? = null,
    val ocupado: Boolean = false,
)

class EstadoApp(app: Application) : AndroidViewModel(app) {
    private val boveda = Boveda(app)
    private var api: Api? = null
    private var vivo: Job? = null
    private val _ui = MutableStateFlow(EstadoUi(fase = if (boveda.tieneSesion) Fase.BLOQUEADA else Fase.ENTRAR))
    val ui: StateFlow<EstadoUi> = _ui.asStateFlow()
    val servidorGuardado: String? get() = boveda.servidor

    private fun avisar(m: String) = _ui.update { it.copy(mensaje = m) }
    fun limpiarMensaje() = _ui.update { it.copy(mensaje = null) }

    private fun nueva(servidor: String, renovacion: String?) = Api(servidor, renovacion) { boveda.guardar(servidor, it) }

    /** Tareas de red: muestran error amable y nunca tumban la app. */
    private fun tarea(alFallar: () -> Unit = {}, bloque: suspend Api.() -> Unit) {
        val a = api ?: return
        viewModelScope.launch {
            _ui.update { it.copy(ocupado = true) }
            try { a.bloque() } catch (e: CancellationException) {
                throw e
            } catch (e: ErrorApi) {
                alFallar()
                if (e.codigo == 401) salir("Tu sesión venció. Entra otra vez.") else avisar(e.message ?: "Error")
            } catch (e: Exception) {
                alFallar()
                avisar("Sin conexión con el servidor")
            } finally { _ui.update { it.copy(ocupado = false) } }
        }
    }

    fun entrar(servidor: String, clave: String) {
        viewModelScope.launch {
            _ui.update { it.copy(ocupado = true) }
            try {
                val base = Api.normalizar(servidor)
                val (a, ren) = Api.entrar(base, clave, "${Build.MANUFACTURER} ${Build.MODEL}".take(60))
                boveda.guardar(base, ren)
                api = nueva(base, ren)
                abrir()
            } catch (e: IllegalArgumentException) {
                avisar(e.message ?: "Dirección inválida")
            } catch (e: ErrorApi) {
                avisar(e.message ?: "No se pudo entrar")
            } catch (e: Exception) {
                avisar("No pude conectar con el servidor")
            } finally { _ui.update { it.copy(ocupado = false) } }
        }
    }

    /** Se llama después de la huella. */
    fun desbloquear() {
        val base = boveda.servidor
        val ren = boveda.leer()
        if (base == null || ren == null) { salir("Entra con la clave"); return }
        api = api ?: nueva(base, ren)
        abrir()
    }

    private fun abrir() {
        _ui.update { it.copy(fase = Fase.LISTA) }
        refrescarResumen()
        conectarEnVivo()
    }

    /** Bloqueo por inactividad o al mandar la app al fondo: se corta el canal en vivo (ahorra batería). */
    fun bloquear() {
        if (_ui.value.fase != Fase.LISTA) return
        vivo?.cancel(); vivo = null
        api?.cerrar()
        _ui.update { EstadoUi(fase = Fase.BLOQUEADA) }
    }

    fun salir(mensaje: String? = null) {
        vivo?.cancel(); vivo = null
        api = null
        boveda.borrar()
        _ui.value = EstadoUi(fase = Fase.ENTRAR, mensaje = mensaje)
    }

    private fun conectarEnVivo() {
        vivo?.cancel()
        vivo = viewModelScope.launch {
            var espera = 2_000L
            while (true) {
                try {
                    _ui.update { it.copy(enVivo = true) }
                    api?.escucharEventos { evento, datos ->
                        espera = 2_000L
                        when (evento) {
                            "resumen" -> _ui.update { it.copy(resumen = datos) }
                            "alerta" -> _ui.update { it.copy(alertas = (listOf("⚠️ Presión ${datos.optString("nivel")} · ${datos.optInt("rssMB")} MB") + it.alertas).take(20)) }
                            "incidente" -> _ui.update { it.copy(alertas = (listOf("🚨 ${datos.optString("tipo")}: ${datos.optString("detalle")}") + it.alertas).take(20)) }
                            "sesion" -> _ui.update { it.copy(alertas = (listOf("🤖 ${datos.optString("id")}: ${datos.optString("estado")}") + it.alertas).take(20)) }
                        }
                    }
                } catch (e: ErrorApi) {
                    if (e.codigo == 401) runCatching { api?.pedir("GET", "/v1/salud") }
                } catch (_: Exception) { }
                _ui.update { it.copy(enVivo = false) }
                delay(espera)
                espera = (espera * 2).coerceAtMost(60_000L)
            }
        }
    }

    fun refrescarResumen() = tarea { val r = pedir("GET", "/v1/resumen"); _ui.update { it.copy(resumen = r) } }

    // ── Listas paginadas ────────────────────────────────────
    private fun JSONObject.lista(clave: String): List<JSONObject> {
        val a: JSONArray = optJSONArray(clave) ?: return emptyList()
        return List(a.length()) { a.getJSONObject(it) }
    }

    fun cargarSesiones(desdeCero: Boolean = false) {
        val actual = _ui.value.sesiones
        if (actual.cargando || (actual.fin && !desdeCero)) return
        val cursor = if (desdeCero) null else actual.siguiente
        _ui.update { it.copy(sesiones = (if (desdeCero) Lista() else actual).copy(cargando = true)) }
        // Si falla, se quita el "cargando": si no, la lista no volvería a cargar hasta cerrar la app.
        tarea({ _ui.update { it.copy(sesiones = it.sesiones.copy(cargando = false)) } }) {
            val r = pedir("GET", "/v1/sesiones?limite=50" + (cursor?.let { "&cursor=$it" } ?: ""))
            val sig = r.optString("siguiente").takeIf { it.isNotEmpty() && it != "null" }
            _ui.update { it.copy(sesiones = Lista(((if (desdeCero) emptyList() else it.sesiones.items) + r.lista("items")).distinctBy { s -> s.optString("id") }, sig, false, sig == null)) }
        }
    }

    fun buscarUsuarios(texto: String) {
        _ui.update { it.copy(buscar = texto, usuarios = Lista()) }
        cargarUsuarios()
    }

    fun cargarUsuarios() {
        val actual = _ui.value.usuarios
        if (actual.cargando || actual.fin) return
        _ui.update { it.copy(usuarios = actual.copy(cargando = true)) }
        val buscado = _ui.value.buscar
        val q = URLEncoder.encode(buscado, "UTF-8")
        tarea({ _ui.update { if (it.buscar == buscado) it.copy(usuarios = it.usuarios.copy(cargando = false)) else it } }) {
            val r = pedir("GET", "/v1/usuarios?limite=50&buscar=$q" + (actual.siguiente?.let { "&cursor=$it" } ?: ""))
            val sig = r.optString("siguiente").takeIf { it.isNotEmpty() && it != "null" }
            // Una respuesta de una búsqueda anterior no se mezcla con la nueva.
            _ui.update { if (it.buscar == buscado) it.copy(usuarios = Lista((it.usuarios.items + r.lista("items")).distinctBy { u -> u.optString("jid") }, sig, false, sig == null)) else it }
        }
    }

    // ── Acciones ────────────────────────────────────────────
    fun accionSesion(id: String, accion: String) = tarea {
        if (accion == "borrar") pedir("DELETE", "/v1/sesiones/$id", extra = mapOf("X-Confirmar" to "borrar"))
        else pedir("POST", "/v1/sesiones/$id/$accion", JSONObject())
        avisar(when (accion) { "reiniciar" -> "🔄 Reiniciando"; "detener" -> "⏸️ Detenida"; else -> "🗑️ Borrada" })
        cargarSesiones(desdeCero = true)
    }

    fun nuevoSubbot(numero: String, alCodigo: (String) -> Unit) = tarea {
        val r = pedir("POST", "/v1/subbots", JSONObject().put("numero", numero))
        alCodigo(r.optString("codigo"))
        cargarSesiones(desdeCero = true)
    }

    fun vincularPrincipal(numero: String, alCodigo: (String) -> Unit) = tarea {
        alCodigo(pedir("POST", "/v1/sesiones/principal/vincular", JSONObject().put("numero", numero)).optString("codigo"))
    }

    /** Dar (o quitar, con número negativo) dinero a un usuario o a un número. */
    fun darDinero(destino: String, cantidad: String) = tarea {
        val r = pedir("POST", "/v1/usuarios/" + URLEncoder.encode(destino, "UTF-8") + "/dinero", JSONObject().put("cantidad", cantidad))
        val jid = r.optString("jid"); val saldo = r.opt("monedas")
        _ui.update { s -> s.copy(usuarios = s.usuarios.copy(items = s.usuarios.items.map { if (it.optString("jid") == jid) JSONObject(it.toString()).put("monedas", saldo) else it })) }
        avisar("💵 Listo. Saldo: " + dolares(saldo))
    }

    fun cargarOwners() = tarea { val r = pedir("GET", "/v1/owners").lista("items"); _ui.update { it.copy(owners = r) } }

    /** Da o quita Owner a un usuario (jid) o a un número con código de país. */
    fun ponerOwner(destino: String, si: Boolean) = tarea {
        val r = pedir(if (si) "PUT" else "DELETE", "/v1/owners/" + URLEncoder.encode(destino, "UTF-8"), extra = mapOf("X-Confirmar" to if (si) "dar" else "quitar"))
        val owners = r.lista("items")
        val jids = owners.filter { !it.optBoolean("fijo") }.map { it.optString("jid") }.toSet()
        _ui.update { s -> s.copy(owners = owners, usuarios = s.usuarios.copy(items = s.usuarios.items.map {
            val rol = if (it.optString("jid") in jids) "owner" else if (it.optString("rol") == "owner") "usuario" else it.optString("rol")
            JSONObject(it.toString()).put("rol", rol)
        })) }
        avisar(if (si) "👑 Ya es Owner" else "✅ Ya no es Owner")
    }

    fun cambiarUsuario(jid: String, activo: Boolean) = tarea {
        pedir("PATCH", "/v1/usuarios/" + URLEncoder.encode(jid, "UTF-8"), JSONObject().put("activo", activo))
        _ui.update { s -> s.copy(usuarios = s.usuarios.copy(items = s.usuarios.items.map { if (it.optString("jid") == jid) JSONObject(it.toString()).put("activo", if (activo) 1 else 0) else it })) }
    }

    fun cargarAdmin() = tarea {
        val p = pedir("GET", "/v1/plugins").lista("lista")
        val a = pedir("GET", "/v1/auditoria?limite=40").lista("lista")
        val d = pedir("GET", "/v1/dispositivos").lista("lista")
        val rc = pedir("GET", "/v1/recursos")
        val inc = pedir("GET", "/v1/incidentes?limite=30").lista("items")
        val g = gruposPrincipal()
        val c = pedir("GET", "/v1/copias").lista("items")
        _ui.update { it.copy(plugins = p, auditoria = a, dispositivos = d, recursos = rc, incidentes = inc, grupos = g, copias = c) }
    }

    fun activarPlugin(id: String, activo: Boolean) = tarea { pedir("POST", "/v1/plugins/$id", JSONObject().put("activo", activo)); cargarAdmin() }
    fun cambiarPerfil(perfil: String) = tarea { _ui.update { it.copy(recursos = pedir("PUT", "/v1/recursos", JSONObject().put("perfil", perfil))) }; avisar("⚙️ Perfil: $perfil") }
    fun cambiarGrupo(jid: String, activo: Boolean) = tarea {
        pedir("PATCH", "/v1/grupos/" + URLEncoder.encode(jid, "UTF-8"), JSONObject().put("activo", activo))
        _ui.update { s -> s.copy(grupos = s.grupos.map { if (it.optString("jid") == jid) JSONObject(it.toString()).put("activo", if (activo) 1 else 0) else it }) }
    }
    fun codeEnGrupo(jid: String, code: Boolean) = tarea {
        pedir("PATCH", "/v1/grupos/" + URLEncoder.encode(jid, "UTF-8"), JSONObject().put("code", code))
        _ui.update { s -> s.copy(grupos = s.grupos.map { if (it.optString("jid") == jid) JSONObject(it.toString()).put("code", code) else it }) }
        avisar(if (code) "🤖 #code permitido en ese grupo" else "🤖 #code quitado de ese grupo")
    }
    /** Solo los grupos donde está el bot principal (el servidor también guarda los de los sub-bots). Si aún no se han traído, todos. */
    private suspend fun Api.gruposPrincipal(): List<JSONObject> {
        val suyos = pedir("GET", "/v1/sesiones/principal/grupos").lista("items").map { it.optString("jid") }.toSet()
        val todos = pedir("GET", "/v1/grupos?limite=200").lista("items")
        return if (suyos.isEmpty()) todos else todos.filter { it.optString("jid") in suyos }
    }
    fun cargarGrupos() = tarea { _ui.update { it.copy(grupos = gruposPrincipal()) } }
    fun cargarPlugins() = tarea { if (_ui.value.plugins.isEmpty()) _ui.update { it.copy(plugins = pedir("GET", "/v1/plugins").lista("lista")) } }
    fun comandosDeGrupo(jid: String, ids: List<String>) = tarea {
        pedir("PATCH", "/v1/grupos/" + URLEncoder.encode(jid, "UTF-8"), JSONObject().put("comandosBloqueados", org.json.JSONArray(ids)))
        _ui.update { s -> s.copy(grupos = s.grupos.map { if (it.optString("jid") == jid) JSONObject(it.toString()).put("comandosBloqueados", org.json.JSONArray(ids)) else it }) }
        avisar(if (ids.isEmpty()) "✅ Todos los comandos permitidos aquí" else "🚫 ${ids.size} comandos bloqueados aquí")
    }
    fun sincronizarGrupos() = tarea {
        val n = pedir("POST", "/v1/grupos/sincronizar", JSONObject()).optInt("grupos")
        _ui.update { it.copy(grupos = gruposPrincipal()) }
        avisar("👥 $n grupos traídos de WhatsApp")
    }
    fun mas18EnGrupo(jid: String, si: Boolean) = tarea {
        pedir("PATCH", "/v1/grupos/" + URLEncoder.encode(jid, "UTF-8"), JSONObject().put("mas18", si))
        _ui.update { s -> s.copy(grupos = s.grupos.map { if (it.optString("jid") == jid) JSONObject(it.toString()).put("mas18", si) else it }) }
    }
    fun protegerGrupo(jid: String, clave: String, si: Boolean) = tarea {
        pedir("PATCH", "/v1/grupos/" + URLEncoder.encode(jid, "UTF-8"), JSONObject().put("proteccion", JSONObject().put(clave, si)))
        _ui.update { s -> s.copy(grupos = s.grupos.map { if (it.optString("jid") != jid) it else JSONObject(it.toString()).also { g -> g.put("proteccion", (g.optJSONObject("proteccion") ?: JSONObject()).put(clave, si)) } }) }
    }
    fun salirDeGrupo(jid: String) = tarea {
        pedir("POST", "/v1/grupos/" + URLEncoder.encode(jid, "UTF-8") + "/salir", JSONObject(), mapOf("X-Confirmar" to "salir"))
        _ui.update { s -> s.copy(grupos = s.grupos.map { if (it.optString("jid") == jid) JSONObject(it.toString()).put("activo", 0) else it }) }
        avisar("👋 El bot salió del grupo")
    }
    fun hacerCopia() = tarea {
        avisar("💾 Haciendo copia…")
        val r = pedir("POST", "/v1/copias", JSONObject())
        avisar("✅ Copia lista: ${r.optInt("sesiones")} sesiones copiadas")
        cargarAdmin()
    }
    private suspend fun Api.asegurarPlugins() {
        if (_ui.value.plugins.isEmpty()) _ui.update { it.copy(plugins = pedir("GET", "/v1/plugins").lista("lista")) }
    }
    fun abrirConfigBot(id: String) = tarea {
        asegurarPlugins()
        _ui.update { it.copy(configBot = pedir("GET", "/v1/sesiones/$id/config")) }
    }
    fun cerrarConfigBot() = _ui.update { it.copy(configBot = null, comandosGlobal = null, gruposBot = emptyList()) }
    fun probarIA() = tarea {
        _ui.update { it.copy(pruebaIA = "⏳ Probando…") }
        val r = pedir("POST", "/v1/ia/probar", JSONObject())
        val todas = r.optJSONArray("todas")
        val txt = if (todas != null && todas.length() > 0) (0 until todas.length()).joinToString("\n") { i ->
            val x = todas.getJSONObject(i)
            "${i + 1}. ${if (x.optBoolean("ok")) "✅" else "❌"} ${x.optString("proveedor")} · ${x.optString("modelo").ifBlank { "sin modelo" }}: ${x.optString("detalle")}"
        } else if (r.optBoolean("ok")) "✅ Funciona (${r.optString("proveedor")}): ${r.optString("respuesta")}"
            else "❌ ${r.optString("proveedor")}: ${r.optString("error")}"
        _ui.update { it.copy(pruebaIA = txt) }
    }
    fun cargarGruposBot(id: String) = tarea {
        _ui.update { it.copy(gruposBot = pedir("GET", "/v1/sesiones/$id/grupos").lista("items")) }
    }
    fun sincronizarGruposBot(id: String) = tarea {
        val n = pedir("POST", "/v1/sesiones/$id/grupos/sincronizar", JSONObject()).optInt("grupos")
        _ui.update { it.copy(gruposBot = pedir("GET", "/v1/sesiones/$id/grupos").lista("items")) }
        avisar("👥 $n grupos de este bot")
    }
    fun salirGrupoBot(id: String, jid: String) = tarea {
        pedir("POST", "/v1/sesiones/$id/grupos/" + URLEncoder.encode(jid, "UTF-8") + "/salir", JSONObject(), mapOf("X-Confirmar" to "salir"))
        _ui.update { s -> s.copy(gruposBot = s.gruposBot.filter { it.optString("jid") != jid }) }
        avisar("👋 El bot salió del grupo")
    }
    fun guardarConfigBot(id: String, cambios: JSONObject) = tarea {
        _ui.update { it.copy(configBot = pedir("PATCH", "/v1/sesiones/$id/config", cambios)) }
        avisar("✅ Bot configurado")
    }
    fun abrirComandosGlobal() = tarea {
        asegurarPlugins()
        val l = pedir("GET", "/v1/subbots/comandos").optJSONArray("comandosOff")
        _ui.update { it.copy(comandosGlobal = (0 until (l?.length() ?: 0)).map { i -> l!!.getString(i) }) }
    }
    fun guardarComandosGlobal(ids: List<String>) = tarea {
        val l = pedir("PUT", "/v1/subbots/comandos", JSONObject().put("comandosOff", org.json.JSONArray(ids))).optJSONArray("comandosOff")
        _ui.update { it.copy(comandosGlobal = (0 until (l?.length() ?: 0)).map { i -> l!!.getString(i) }) }
        avisar("✅ Comandos de los sub-bots guardados")
    }
    fun cargarAjustes() = tarea { _ui.update { it.copy(ajustes = pedir("GET", "/v1/ajustes")) } }
    fun guardarAjuste(id: String, valor: Any) = tarea {
        _ui.update { it.copy(ajustes = pedir("PATCH", "/v1/ajustes", JSONObject().put(id, valor))) }
        avisar("✅ Guardado")
    }
    fun revocarDispositivo(id: String) = tarea { pedir("DELETE", "/v1/dispositivos/$id"); cargarAdmin() }
    fun revocarTodo() = tarea { pedir("POST", "/v1/sesion/revocar", JSONObject()); salir("🔒 Se cerraron todas las sesiones") }

    override fun onCleared() { vivo?.cancel() }
}

/** Dinero para mostrar: "$1.234.567" (sin importar lo grande) o "$∞". */
fun dolares(v: Any?): String {
    val d = when (v) { is Number -> v.toDouble(); else -> v?.toString()?.toDoubleOrNull() ?: 0.0 }
    if (d >= Double.MAX_VALUE || d.isInfinite()) return "$∞"
    val entero = java.math.BigDecimal(d).toBigInteger()
    return "$" + java.text.NumberFormat.getIntegerInstance(java.util.Locale("es", "CO")).format(entero)
}
