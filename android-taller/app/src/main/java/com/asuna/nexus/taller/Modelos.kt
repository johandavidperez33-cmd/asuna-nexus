package com.asuna.nexus.taller

import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

/** `cache` es lo repetido, que Claude relee barato. `usd` es el precio de lista: con el plan no se cobra aparte. */
data class Gasto(val entrada: Long = 0, val salida: Long = 0, val cache: Long = 0, val usd: Double = 0.0) {
    val nuevos get() = entrada + salida
}
fun leerGasto(j: JSONObject?) = if (j == null) Gasto() else Gasto(j.optLong("entrada"), j.optLong("salida"), j.optLong("cache"), j.optDouble("usd", 0.0))

data class Bot(val encendido: Boolean, val subbots: Int?, val total: Int?, val memoriaMb: Int?, val libreMb: Int? = null)
data class Ajustes(val modelo: String = "default", val esfuerzo: String = "", val modo: String = "default", val plan: String = "") {
    fun aJson() = JSONObject().put("modelo", modelo).put("esfuerzo", esfuerzo).put("modo", modo).put("plan", plan)
}
data class Medida(val porcentaje: Int, val vuelve: Long = 0)
data class Vivo(
    val trabajando: Boolean = false, val ajustes: Ajustes = Ajustes(), val contexto: Medida? = null, val uso: Medida? = null, val semana: Medida? = null,
    val hoy: Gasto = Gasto(), val conversacion: Gasto = Gasto(),
)
private fun JSONObject.medida(k: String) = optJSONObject(k)?.let { Medida(it.optInt("porcentaje"), it.optLong("vuelve")) }
fun leerAjustes(j: JSONObject?) = if (j == null) Ajustes() else Ajustes(j.optString("modelo", "default"), j.optString("esfuerzo"), j.optString("modo", "default"), j.optString("plan"))
fun leerVivo(j: JSONObject): Vivo {
    val t = j.optJSONObject("tokens")
    return Vivo(j.optBoolean("trabajando"), leerAjustes(j.optJSONObject("ajustes")), j.medida("contexto"), j.medida("uso"), j.medida("semana"), leerGasto(t?.optJSONObject("hoy")), leerGasto(t?.optJSONObject("conversacion")))
}

data class Modelo(val id: String, val nombre: String, val descripcion: String, val esfuerzos: List<String>)
data class Comando(val nombre: String, val descripcion: String, val pista: String)
/** Una skill o un agente. Si `plugin` no está vacío, se maneja desde su plugin. */
data class Pieza(val nombre: String, val descripcion: String, val origen: String, val encendida: Boolean, val plugin: String = "", val tokens: Int = 0)
data class Equipo(val modelos: List<Modelo> = emptyList(), val comandos: List<Comando> = emptyList(), val skills: List<Pieza> = emptyList(), val agentes: List<Pieza> = emptyList(), val permisos: List<String> = emptyList())
fun leerEquipo(j: JSONObject) = Equipo(
    j.optJSONArray("modelos").lista { Modelo(it.optString("id"), it.optString("nombre"), it.optString("descripcion"), it.optJSONArray("esfuerzos").textos()) },
    j.optJSONArray("comandos").lista { Comando(it.optString("nombre"), it.optString("descripcion"), it.optString("pista")) },
    j.optJSONArray("skills").lista { Pieza(it.optString("nombre"), it.optString("descripcion"), it.optString("origen"), it.optBoolean("encendida"), it.optString("plugin"), it.optInt("tokens")) },
    j.optJSONArray("agentes").lista { Pieza(it.optString("nombre"), it.optString("descripcion"), it.optString("origen"), it.optBoolean("encendido"), it.optString("plugin")) },
    j.optJSONArray("permisos").textos(),
)

data class Plugin(val id: String, val version: String, val encendido: Boolean, val propio: Boolean)
data class Oferta(val id: String, val nombre: String, val descripcion: String, val tienda: String, val instalaciones: Long, val puesto: Boolean)
data class Conexion(val nombre: String, val estado: String, val origen: String)
fun leerPlugins(j: JSONArray?) = j.lista { Plugin(it.optString("id"), it.optString("version"), it.optBoolean("encendido"), it.optBoolean("propio")) }
fun leerOfertas(j: JSONArray?) = j.lista { Oferta(it.optString("id"), it.optString("nombre"), it.optString("descripcion"), it.optString("tienda"), it.optLong("instalaciones"), it.optBoolean("puesto")) }
fun leerConexiones(j: JSONArray?) = j.lista { Conexion(it.optString("nombre"), it.optString("estado"), it.optString("origen")) }

data class Cambio(val ruta: String, val mas: Int, val menos: Int, val nuevo: Boolean)
data class Cambios(val rama: String = "", val archivos: List<Cambio> = emptyList())
fun leerCambios(j: JSONObject) = Cambios(j.optString("rama"), j.optJSONArray("archivos").lista { Cambio(it.optString("ruta"), it.optInt("mas"), it.optInt("menos"), it.optBoolean("nuevo")) })

data class Suceso(val t: Long, val nivel: String, val texto: String)
fun leerRegistro(j: JSONArray?) = j.lista { Suceso(it.optLong("t"), it.optString("nivel"), it.optString("texto")) }

data class Dia(val dia: String, val gasto: Gasto)
data class Consumo(val hoy: Map<String, Gasto> = emptyMap(), val conversacion: Map<String, Gasto> = emptyMap(), val total: Map<String, Gasto> = emptyMap(), val dias: List<Dia> = emptyList())
private fun JSONObject.porModelo(k: String) = optJSONObject(k)?.let { m -> m.keys().asSequence().associateWith { leerGasto(m.optJSONObject(it)) } }.orEmpty()
fun leerConsumo(j: JSONObject) = Consumo(j.porModelo("hoy"), j.porModelo("conversacion"), j.porModelo("total"), j.optJSONArray("dias").lista { Dia(it.optString("dia"), leerGasto(it)) })

/** 950 → "950", 12.345 → "12,3 mil", 2.100.000 → "2,1 M". */
fun corto(n: Long): String = when {
    n < 1_000 -> "$n"
    n < 999_950 -> dec(n / 1_000.0) + " mil"
    else -> dec(n / 1_000_000.0) + " M"
}
private fun dec(x: Double) = String.format(Locale.US, if (x >= 100) "%.0f" else "%.1f", x).removeSuffix(".0").replace('.', ',')

/** "claude-opus-5-6" → "Opus 5.6"; lo que no entiende lo deja igual. */
fun nombreModelo(id: String): String {
    val p = id.removePrefix("claude-").substringBefore('[').split('-').filter { it.length < 8 || !it.all(Char::isDigit) }
    if (p.size < 2 || !p[0].all(Char::isLetter)) return id
    return p[0].replaceFirstChar(Char::uppercase) + " " + p.drop(1).joinToString(".")
}

/** "en 2 h 15 min", contado desde ahora. Acepta segundos o milisegundos. */
private fun enMs(t: Long) = if (t < 100_000_000_000) t * 1000 else t
/** Si la hora de renovarse ya pasó, lo gastado vuelve a cero aunque Claude no haya avisado todavía. */
fun Medida.alDia(ahora: Long = System.currentTimeMillis()) = if (vuelve > 0 && enMs(vuelve) <= ahora) Medida(0) else this
fun faltan(vuelve: Long, ahora: Long): String? {
    if (vuelve <= 0) return null
    val min = (enMs(vuelve) - ahora) / 60_000
    return when {
        min <= 0 -> null
        min < 60 -> "en $min min"
        min < 48 * 60 -> "en ${min / 60} h ${min % 60} min"
        else -> "en ${min / 1440} días"
    }
}

val ESFUERZOS = listOf("" to "Recomendado", "low" to "Bajo", "medium" to "Medio", "high" to "Alto", "xhigh" to "Muy alto", "max" to "Máximo")
fun nombreEsfuerzo(id: String) = ESFUERZOS.firstOrNull { it.first == id }?.second ?: id
val PLANES = listOf(
    Triple("completo", "🚀 Alto rendimiento", "Todo encendido: skills, agentes, plugins y conexiones. Esfuerzo alto. Es el que más gasta."),
    Triple("medio", "⚖️ Medio", "Solo 4 skills y 2 agentes, los que más le sirven a tu bot. Esfuerzo medio. Gasta menos."),
    Triple("original", "🌱 Original de Claude", "Claude como viene, sin nada agregado. Es el más liviano."),
)
fun nombrePlan(id: String) = PLANES.firstOrNull { it.first == id }?.second ?: ""
val MODOS = listOf(
    Triple("default", "Preguntar", "Edita la copia solo; para lo demás te pide permiso."),
    Triple("auto", "Automático", "Claude decide sin preguntarte. Instalar y reiniciar sí te lo pregunta."),
    Triple("plan", "Planear", "No cambia nada: primero te muestra un plan para aprobar."),
)
fun nombreModo(id: String) = MODOS.firstOrNull { it.first == id }?.second ?: id
