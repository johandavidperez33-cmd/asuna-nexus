package com.asuna.nexus.taller

import org.json.JSONArray
import org.json.JSONObject

data class Opcion(val nombre: String, val explica: String)
data class Pregunta(val pregunta: String, val tema: String, val varias: Boolean, val opciones: List<Opcion>)
data class Ficha(val nombre: String, val clase: String, val mini: String = "")

data class Mensaje(
    val n: Long, val tipo: String, val texto: String = "", val herramienta: String = "", val titulo: String = "", val detalle: String = "",
    val cambio: String = "", val salida: String = "", val error: Boolean = false, val id: String = "", val padre: String = "", val si: Boolean = false,
    val cortado: Boolean = false, val siempre: String = "", val preguntas: List<Pregunta> = emptyList(), val respuestas: Map<String, String> = emptyMap(),
    val adjuntos: List<Ficha> = emptyList(), val tokens: Gasto = Gasto(), val segundos: Int = 0, val t: Long = 0,
)

internal fun <T> JSONArray?.lista(f: (JSONObject) -> T): List<T> = if (this == null) emptyList() else List(length()) { f(getJSONObject(it)) }
internal fun JSONArray?.textos(): List<String> = if (this == null) emptyList() else List(length()) { getString(it) }

fun leerMensaje(j: JSONObject): Mensaje = Mensaje(
    n = j.getLong("n"), tipo = j.getString("tipo"), texto = j.optString("texto"), herramienta = j.optString("herramienta"),
    titulo = j.optString("titulo"), detalle = j.optString("detalle"), cambio = j.optString("cambio"), salida = j.optString("salida"), error = j.optBoolean("error"),
    id = j.optString("id"), padre = j.optString("padre"), si = j.optBoolean("si"), cortado = j.optBoolean("cortado"),
    siempre = j.opt("siempre") as? String ?: "",
    preguntas = j.optJSONArray("preguntas").lista { p ->
        Pregunta(p.optString("pregunta"), p.optString("tema"), p.optBoolean("varias"), p.optJSONArray("opciones").lista { Opcion(it.optString("nombre"), it.optString("explica")) })
    },
    respuestas = j.optJSONObject("respuestas")?.let { r -> r.keys().asSequence().associateWith { r.optString(it) } }.orEmpty(),
    adjuntos = j.optJSONArray("adjuntos").lista { Ficha(it.optString("nombre"), it.optString("clase"), it.optString("mini")) },
    tokens = leerGasto(j.optJSONObject("tokens")), segundos = j.optInt("segundos"), t = j.optLong("t"),
)

/** Une lo nuevo sin repetir ni desordenar. "nueva" borra lo anterior: el Owner empezó de cero. */
fun unir(antes: List<Mensaje>, nuevos: List<Mensaje>, primero: Long = 0): List<Mensaje> {
    val ultimo = antes.lastOrNull()?.n ?: 0
    val todo = antes.filter { it.n >= primero } + nuevos.filter { it.n > ultimo }
    val corte = todo.indexOfLast { it.tipo == "nueva" }
    return if (corte >= 0) todo.drop(corte) else todo
}

/** Lo que se dibuja: cada herramienta lleva pegado su resultado y cada permiso su respuesta. */
data class Renglon(val m: Mensaje, val resultado: Mensaje? = null, val respuesta: Mensaje? = null)

fun renglones(l: List<Mensaje>): List<Renglon> {
    val resultados = l.filter { it.tipo == "resultado" }.associateBy { it.id }
    val respuestas = l.filter { it.tipo == "permiso_respuesta" }.associateBy { it.id }
    return l.filter { it.tipo != "resultado" && it.tipo != "permiso_respuesta" && it.tipo != "nueva" }.map { Renglon(it, resultados[it.id].takeIf { _ -> it.tipo == "accion" }, respuestas[it.id]) }
}

val PIDEN = setOf("permiso", "pregunta", "plan")
fun pendientes(l: List<Renglon>): List<Mensaje> = l.filter { it.m.tipo in PIDEN && it.respuesta == null }.map { it.m }

/** Lo que Claude hace por dentro (y lo que hacen sus agentes) va junto en un solo grupo; lo que se dice queda aparte. */
fun esPaso(m: Mensaje) = m.tipo == "accion" || m.tipo == "permiso" || m.padre.isNotEmpty()
fun agrupar(l: List<Renglon>): List<List<Renglon>> {
    val r = mutableListOf<MutableList<Renglon>>()
    for (x in l) if (esPaso(x.m) && r.isNotEmpty() && esPaso(r.last().last().m)) r.last() += x else r += mutableListOf(x)
    return r
}

/** Un grupo de pasos dicho en un renglón. `va` es que todavía está en eso. */
data class Resumen(val texto: String, val mas: Int = 0, val menos: Int = 0, val va: Boolean = false, val fallos: Int = 0)
fun resumen(l: List<Renglon>, trabajando: Boolean): Resumen {
    val a = l.filter { it.m.tipo == "accion" }
    val sigue = if (trabajando) a.lastOrNull { it.resultado == null } else null
    val fallos = a.count { it.resultado?.error == true }
    val no = l.count { it.m.tipo == "permiso" && it.respuesta?.si == false }
    fun nombre(m: Mensaje) = m.titulo.ifEmpty { m.herramienta }
    val texto = when {
        sigue != null -> nombre(sigue.m) + "…"
        a.isEmpty() -> l.firstOrNull { it.m.tipo == "permiso" }?.let { (if (it.respuesta?.si == true) "Aprobaste: " else "No aprobaste: ") + nombre(it.m) } ?: "Un agente ayudó"
        a.size == 1 -> nombre(a[0].m)
        else -> "Hizo ${a.size} pasos"
    } + (if (fallos > 0) " · $fallos con fallo" else "") + if (no > 0 && a.isNotEmpty()) " · $no sin tu permiso" else ""
    fun lineas(c: Char) = a.sumOf { r -> r.m.cambio.lines().count { it.startsWith(c) } }
    return Resumen(texto, lineas('+'), lineas('-'), sigue != null, fallos)
}

/** Trozos de un texto: normal, **negrita** o `código`. */
data class Trozo(val texto: String, val negrita: Boolean = false, val codigo: Boolean = false)

private val MARCAS = Regex("""\*\*(.+?)\*\*|`([^`]+)`""")
fun trozos(linea: String): List<Trozo> {
    val r = mutableListOf<Trozo>()
    var i = 0
    for (m in MARCAS.findAll(linea)) {
        if (m.range.first > i) r += Trozo(linea.substring(i, m.range.first))
        r += if (m.groupValues[1].isNotEmpty()) Trozo(m.groupValues[1], negrita = true) else Trozo(m.groupValues[2], codigo = true)
        i = m.range.last + 1
    }
    if (i < linea.length) r += Trozo(linea.substring(i))
    return r
}

/** Lo que puede traer una respuesta de Claude. */
sealed interface Parte {
    data class Texto(val texto: String) : Parte
    data class Codigo(val texto: String) : Parte
    /** Un mensaje de ejemplo, para dibujarlo como lo verá la gente. `banner` es el id de su imagen. */
    data class WhatsApp(val titulo: String, val banner: String?, val texto: String) : Parte
    /** Una imagen o una página que Claude dejó lista para mirar. */
    data class Vista(val id: String, val pie: String) : Parte { val esPagina get() = id.endsWith(".html") }
}

private val VISTA = Regex("""!\[([^]\n]*)]\(muestra:([0-9a-f-]{36}\.[a-z]{3,4})\)""")

/** Separa los bloques ``` y las vistas previas del texto. */
fun partes(texto: String): List<Parte> = texto.split("```").flatMapIndexed { i, s ->
    val tipo = s.substringBefore('\n', "").trim()
    when {
        i % 2 == 0 -> conVistas(s)
        tipo == "whatsapp" || tipo.startsWith("whatsapp ") -> {
            val t = s.substringAfter('\n')
            val banner = VISTA.find(t)
            listOf(Parte.WhatsApp(tipo.removePrefix("whatsapp").trim(), banner?.groupValues?.get(2), t.replace(VISTA, "").trim('\n').trimEnd()))
        }
        else -> listOf(Parte.Codigo(s.substringAfter('\n', s).trim('\n')))
    }
}.filterNot { it is Parte.Texto && it.texto.isBlank() || it is Parte.Codigo && it.texto.isBlank() }

private fun conVistas(s: String): List<Parte> = buildList {
    var i = 0
    for (m in VISTA.findAll(s)) { add(Parte.Texto(s.substring(i, m.range.first).trim('\n'))); add(Parte.Vista(m.groupValues[2], m.groupValues[1].trim())); i = m.range.last + 1 }
    add(Parte.Texto(s.substring(i).trim('\n')))
}

private val POR_LLEGAR = Regex("""!\[[^]\n]*(?:](?:\([^)\n]*\)?)?)?""")
/** Mientras Claude escribe, la ruta de una imagen no se muestra: la vista llega con el mensaje terminado. */
fun escribiendose(parcial: String): String = parcial.replace(POR_LLEGAR, "🖼️ Preparando la vista previa…")

/** Lo que se escribe después de "/" al inicio, o null si no se está buscando nada. */
fun buscando(borrador: String): String? = borrador.takeIf { it.startsWith("/") && it.none(Char::isWhitespace) }?.drop(1)?.lowercase()
