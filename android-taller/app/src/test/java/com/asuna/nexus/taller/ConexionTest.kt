package com.asuna.nexus.taller

import android.app.Application
import android.os.Looper
import java.net.InetAddress
import java.net.ServerSocket
import java.time.Duration
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** La app contra un servidor de mentira que falla como han fallado las redes de verdad. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class ConexionTest {
    private val estadoVacio = """{"trabajando":false}"""
    private fun historial(n: Int) = """{"eventos":[{"n":$n,"tipo":"claude","texto":"hola"}],"parcial":"","primero":1}"""

    /** `responder` devuelve el texto completo, o null para abrir y quedarse callado. */
    private fun probar(responder: (String) -> String?, fin: (Estado) -> Boolean): Pair<Estado, List<String>> {
        val pedidos = CopyOnWriteArrayList<String>()
        ServerSocket(0, 50, InetAddress.getLoopbackAddress()).use { s ->
            thread(isDaemon = true) {
                runCatching {
                    while (true) {
                        val c = s.accept()
                        thread(isDaemon = true) {
                            runCatching {
                                val entrada = c.getInputStream().bufferedReader()
                                val ruta = entrada.readLine().split(' ')[1]
                                while (entrada.readLine().isNotEmpty()) Unit
                                pedidos += ruta
                                val r = responder(ruta)
                                c.getOutputStream().apply { write((r ?: "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\r\n").toByteArray()); flush() }
                                if (r != null && !r.contains("event-stream")) c.close()
                            }
                        }
                    }
                }
            }
            val e = Estado(RuntimeEnvironment.getApplication(), Api("http://127.0.0.1:${s.localPort}/taller").apply { token = "x" })
            e.pantalla = Pantalla.CHAT
            e.conectar()
            val limite = System.currentTimeMillis() + 15_000
            while (!fin(e) && System.currentTimeMillis() < limite) { shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(200)); Thread.sleep(20) }
            assertTrue("no llegó: conectado=${e.conectado} pedidos=$pedidos", fin(e))
            e.desconectar()
            return e to pedidos
        }
    }

    private fun json(s: String, codigo: Int = 200) = "HTTP/1.1 $codigo X\r\nContent-Type: application/json\r\nContent-Length: ${s.toByteArray().size}\r\nConnection: close\r\n\r\n$s"

    @Test fun `con la conexion en vivo atascada el chat sigue por el respaldo`() {
        val (e) = probar({ if ("/aldia" in it) json("""{"historial":${historial(7)},"estado":$estadoVacio}""") else if ("/eventos" in it) null else json("{}", 500) }) { it.conectado }
        assertEquals(listOf(7L), e.mensajes.map { it.n })
    }

    @Test fun `el modelo y el plan elegidos se ven al volver a abrir, sin esperar la conexion`() {
        val puesto = """{"trabajando":false,"ajustes":{"modelo":"sonnet","esfuerzo":"medium","modo":"auto","plan":"medio"}}"""
        probar({ if ("/aldia" in it) json("""{"historial":${historial(1)},"estado":$puesto}""") else json("{}", 503) }) { it.conectado }
        val otra = Estado(RuntimeEnvironment.getApplication(), Api("http://127.0.0.1:1/taller"))
        assertEquals(Ajustes("sonnet", "medium", "auto", "medio"), otra.vivo.ajustes)
    }

    @Test fun `si el servidor esta lleno tambien sigue`() {
        probar({ if ("/aldia" in it) json("""{"historial":${historial(3)},"estado":$estadoVacio}""") else json("""{"error":"Demasiadas conexiones"}""", 503) }) { it.conectado }
    }

    @Test fun `sin respuesta lo dice y al volver se conecta sola`() {
        var caido = true
        probar({ ruta ->
            if (caido) json("{}", 502)
            else if ("/eventos" in ruta) "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\r\nevent: historial\ndata: ${historial(2)}\n\n"
            else json("{}", 500)
        }) { if (it.sinRed) caido = false; !caido && it.conectado && !it.sinRed }
    }
}
