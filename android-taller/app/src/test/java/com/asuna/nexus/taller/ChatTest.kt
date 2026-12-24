package com.asuna.nexus.taller

import java.time.LocalDate
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

class ChatTest {
    private fun m(n: Long, tipo: String = "claude") = Mensaje(n, tipo)

    @Test fun `al reconectar no repite ni pierde mensajes`() {
        assertEquals(listOf(1L, 2L, 3L), unir(listOf(m(1), m(2)), listOf(m(2), m(3))).map { it.n })
        assertEquals(listOf(5L), unir(listOf(m(1), m(2)), listOf(m(5)), primero = 5).map { it.n })
        assertEquals(listOf(3L, 4L), unir(listOf(m(1)), listOf(m(3, "nueva"), m(4))).map { it.n })
    }

    @Test fun `separa negrita y codigo`() {
        assertEquals(listOf(Trozo("a "), Trozo("b", negrita = true), Trozo(" "), Trozo("c", codigo = true)), trozos("a **b** `c`"))
        assertEquals(listOf(Parte.Texto("hola"), Parte.Codigo("ls -l"), Parte.Texto("fin")), partes("hola\n```bash\nls -l\n```\nfin"))
        assertEquals(listOf(Parte.Codigo("sin cerrar")), partes("```\nsin cerrar"))
    }

    @Test fun `saca las vistas previas del texto`() {
        val id = "0123abcd-0123-0123-0123-0123456789ab"
        assertEquals(listOf(Parte.Texto("Así queda:"), Parte.Vista("$id.png", "El menú"), Parte.Texto("¿Te gusta?")), partes("Así queda:\n![El menú](muestra:$id.png)\n¿Te gusta?"))
        assertEquals(true, (partes("![](muestra:$id.html)").single() as Parte.Vista).esPagina)
        assertEquals(listOf(Parte.WhatsApp("Opción 1", "$id.jpg", "*Hola*\n\n> cita")), partes("```whatsapp Opción 1\n![b](muestra:$id.jpg)\n*Hola*\n\n> cita\n```"))
        assertEquals(listOf(Parte.WhatsApp("", null, "a medias")), partes("```whatsapp\na medias"))
        assertEquals(listOf(Parte.Codigo("![x](muestra:$id.png)")), partes("```md\n![x](muestra:$id.png)\n```"))
        assertEquals("Mira:\n🖼️ Preparando la vista previa…", escribiendose("Mira:\n![El menú](.muestras/me"))
        assertEquals("Mira:\n🖼️ Preparando la vista previa…\nfin", escribiendose("Mira:\n![El menú](a.png)\nfin"))
        assertEquals("Mira la vista previa en la pantalla.", paraVoz("![x](muestra:$id.png)"))
    }

    @Test fun `usa las reglas de letra de WhatsApp`() {
        val t = deWhatsApp("*Hola _Ana_* 2*3*4 ~no~ `.menu`")
        assertEquals("Hola Ana 2*3*4 no .menu", t.text)
        assertEquals(listOf("Hola Ana", "Ana", "no", ".menu"), t.spanStyles.sortedBy { it.start }.map { t.text.substring(it.start, it.end) })
    }

    @Test fun `lee el flujo e ignora los latidos`() {
        val v = mutableListOf<Pair<String, JSONObject>>()
        leerFlujo(": ok\n\nevent: parcial\ndata: {\"texto\":\"ho\"}\n\n".reader().buffered()) { t, d -> v += t to d }
        assertEquals("parcial" to "ho", v.single().let { it.first to it.second.getString("texto") })
    }

    @Test fun `cada accion lleva su resultado y cada permiso su respuesta`() {
        val l = listOf(m(1, "nueva"), Mensaje(2, "accion", id = "a"), Mensaje(3, "permiso", id = "a"), Mensaje(4, "permiso_respuesta", id = "a", si = true), Mensaje(5, "resultado", id = "a", salida = "ok"), Mensaje(6, "plan", id = "b"))
        val r = renglones(l)
        assertEquals(listOf("accion", "permiso", "plan"), r.map { it.m.tipo })
        assertEquals("ok", r[0].resultado?.salida)
        assertEquals(null, r[1].resultado)
        assertEquals(listOf("b"), pendientes(r).map { it.id })
    }

    @Test fun `lee mensajes viejos y nuevos del servidor`() {
        val v = leerMensaje(JSONObject("""{"n":7,"tipo":"pregunta","id":"x","siempre":null,"preguntas":[{"pregunta":"¿Color?","tema":"Menú","varias":true,"opciones":[{"nombre":"Rojo","explica":"vivo"}]}],"campoNuevo":1}"""))
        assertEquals("", v.siempre)
        assertEquals(Pregunta("¿Color?", "Menú", true, listOf(Opcion("Rojo", "vivo"))), v.preguntas.single())
        assertEquals(Mensaje(8, "turno"), leerMensaje(JSONObject("""{"n":8,"tipo":"turno"}""")))
        assertEquals(Vivo(), leerVivo(JSONObject("{}")))
        val vivo = leerVivo(JSONObject("""{"trabajando":true,"contexto":{"porcentaje":31},"tokens":{"hoy":{"entrada":10,"salida":5,"cache":900}}}"""))
        assertEquals(31 to 15L, vivo.contexto?.porcentaje to vivo.hoy.nuevos)
    }

    @Test fun `la barra busca comandos solo al comienzo`() {
        assertEquals("rev", buscando("/Rev"))
        assertEquals("", buscando("/"))
        assertEquals(null, buscando("/review el menú"))
        assertEquals(null, buscando("mira /opt"))
    }

    @Test fun `numeros nombres y tiempos cortos`() {
        assertEquals(listOf("950", "12,3 mil", "120 mil", "1 M", "2,1 M"), listOf(950L, 12_345L, 120_400L, 999_990L, 2_100_000L).map(::corto))
        assertEquals("Opus 5.6", nombreModelo("claude-opus-5-6"))
        assertEquals("Haiku 5.5", nombreModelo("claude-haiku-5-5-20261001"))
        assertEquals("default", nombreModelo("default"))
        assertEquals("en 2 h 15 min", faltan(8_100, 0))
        assertEquals("en 5 min", faltan(1_800_000_300_000, 1_800_000_000_000))
        assertEquals(null, faltan(1, 5_000_000))
    }

    @Test fun `la sesion actual vuelve a cero cuando se renueva`() {
        assertEquals(42, Medida(42, 8_100).alDia(8_099_000).porcentaje)
        assertEquals(0, Medida(42, 8_100).alDia(8_100_000).porcentaje)
        assertEquals(42, Medida(42).alDia(8_100_000).porcentaje)
    }

    @Test fun `los dias sin gasto van en cero y sin huecos`() {
        val d = seguidos(listOf(Dia("2026-12-30", Gasto(5)), Dia("2027-01-02", Gasto(7)), Dia("2026-01-01", Gasto(9))), LocalDate.of(2027, 1, 2), 4)
        assertEquals(listOf("2026-12-30" to 5L, "2026-12-31" to 0L, "2027-01-01" to 0L, "2027-01-02" to 7L), d.map { it.dia to it.gasto.entrada })
        assertEquals("2 ene", fecha("2027-01-02"))
    }

    @Test fun `la apariencia se guarda y aguanta datos rotos`() {
        val a = Apariencia(tema = PALETAS.last().id, letra = 1.3f, mono = !Apariencia().mono, leer = true, sola = false, pestanas = listOf(Pestana.CONSUMO, Pestana.CHAT), rapidos = listOf(Rapido("A", "b")))
        assertEquals(a, Apariencia.de(a.aJson().toString()))
        assertEquals(Apariencia(), Apariencia.de(null))
        assertEquals(Apariencia(), Apariencia.de("{roto"))
        assertEquals(listOf(2, 1, 3), listOf(1, 2, 3).mover(0, 1))
        assertEquals(listOf(1), listOf(1).mover(0, 5))
    }

    @Test fun `el dictado junta frases con mayusculas y puntos`() {
        assertEquals("Hola", juntar("", "hola"))
        assertEquals("Hola qué tal", juntar("Hola", "qué tal"))
        assertEquals("Listo. Ahora el menú", juntar("Listo.", "ahora el menú"))
    }

    @Test fun `lee en voz alta sin codigo ni simbolos`() {
        val t = paraVoz("**Listo**, cambié `menu.ts`.\n```ts\nconst x = 1\n```\nPrueba el menú.")
        assertEquals(false, t.contains("const") || t.contains("*") || t.contains("`"))
        assertEquals(true, t.contains("Listo") && t.contains("Prueba el menú"))
        assertEquals(true, paraVoz("palabra ".repeat(500), 200).length <= 260)
    }

    @Test fun `el filtro de errores tambien muestra los graves`() {
        assertEquals(listOf("error", "grave"), listOf("detalle", "info", "aviso", "error", "grave").filter { pasa(it, "error") })
    }

    @Test fun `los pasos seguidos se juntan en un renglon`() {
        val l = renglones(listOf(
            Mensaje(1, "usuario", "hola"),
            Mensaje(2, "accion", titulo = "Editar menu.ts", id = "a", cambio = "- uno\n+ dos\n+ tres"), Mensaje(3, "resultado", id = "a"),
            Mensaje(4, "permiso", titulo = "Subir", id = "p"), Mensaje(5, "permiso_respuesta", id = "p", si = false),
            Mensaje(6, "accion", titulo = "Correr todas las pruebas", id = "b"),
            Mensaje(7, "claude", "Listo"),
        ))
        val g = agrupar(l)
        assertEquals(listOf(1, 3, 1), g.map { it.size })
        assertEquals(Resumen("Correr todas las pruebas… · 1 sin tu permiso", 2, 1, true), resumen(g[1], true))
        assertEquals(Resumen("Hizo 2 pasos · 1 sin tu permiso", 2, 1), resumen(g[1], false))
        assertEquals("No aprobaste: Subir", resumen(g[1].subList(1, 2), false).texto)
    }
}
