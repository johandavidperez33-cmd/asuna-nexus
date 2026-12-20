package com.asuna.nexus.admin.data

import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.json.JSONObject

/**
 * Prueba de contrato contra un servidor Asuna Nexus REAL corriendo en la máquina
 * (lo levanta herramientas/servidor-prueba.ts). Si no hay servidor, la prueba se salta.
 * NEXUS_PRUEBA_URL=http://127.0.0.1:8798 NEXUS_PRUEBA_CLAVE=... ./gradlew testDebugUnitTest
 */
class ApiTest {
    private val base = System.getenv("NEXUS_PRUEBA_URL")
    private val clave = System.getenv("NEXUS_PRUEBA_CLAVE")

    @Test
    fun soloAceptaHttps() {
        assertEquals("https://a.b", Api.normalizar(" https://a.b/ "))
        assertTrue(runCatching { Api.normalizar("http://a.b") }.isFailure)
    }

    @Test
    fun contratoConElServidor() = runBlocking {
        assumeTrue(base != null && clave != null)
        val guardadas = mutableListOf<String>()
        val (_, ren) = Api.entrar(base!!, clave!!, "Prueba JVM")
        val api = Api(base, ren) { guardadas += it }

        val resumen = api.pedir("GET", "/v1/resumen")
        assertTrue(resumen.getJSONObject("recursos").getInt("rssMB") > 0)
        assertEquals(1, guardadas.size) // se renovó (y rotó) el token una vez

        val sb = api.pedir("POST", "/v1/subbots", JSONObject().put("numero", "573000000077"))
        assertEquals("ABCD1234", sb.getString("codigo"))

        val pag = api.pedir("GET", "/v1/sesiones?limite=1")
        assertEquals(1, pag.getJSONArray("items").length())
        assertNotNull(pag.optString("siguiente"))

        assertTrue(api.pedir("GET", "/v1/plugins").getJSONArray("lista").length() > 5)
        api.pedir("PATCH", "/v1/usuarios/573000000088%40s.whatsapp.net", JSONObject().put("activo", false))

        val grupos = api.pedir("GET", "/v1/grupos").getJSONArray("items")
        assertEquals(1, grupos.length())
        api.pedir("PATCH", "/v1/grupos/120363000000000099%40g.us", JSONObject().put("activo", false))
        assertTrue(api.pedir("POST", "/v1/copias", JSONObject()).has("carpeta"))
        assertTrue(api.pedir("GET", "/v1/copias").getJSONArray("items").length() >= 1)
        assertTrue(api.pedir("GET", "/v1/incidentes").getJSONArray("items").length() >= 1)

        api.pedir("DELETE", "/v1/sesiones/" + sb.getString("sesionId"), extra = mapOf("X-Confirmar" to "borrar"))

        var eventos = 0
        withTimeoutOrNull(3_000) { api.escucharEventos { e, _ -> if (e == "resumen") eventos++ } }
        assertTrue("llegó al menos un resumen en vivo", eventos >= 1)

        try { api.pedir("PUT", "/v1/recursos", JSONObject().put("perfil", "turbo")); throw AssertionError("debía fallar") }
        catch (e: ErrorApi) { assertEquals(400, e.codigo) }
    }
}
