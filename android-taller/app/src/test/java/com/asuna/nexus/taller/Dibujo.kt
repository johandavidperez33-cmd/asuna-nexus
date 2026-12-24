package com.asuna.nexus.taller

import android.app.Application
import android.graphics.Bitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import java.io.File
import java.time.LocalDate
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Dibuja cada pantalla con datos de ejemplo en app/build/pantallas: así se revisa un cambio de diseño sin tener el teléfono. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w393dp-h852dp-xxhdpi", application = Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class Dibujo {
    @get:Rule val r = createComposeRule()

    private val opus = Modelo("opus", "Opus 5.6", "El más capaz, para lo difícil", listOf("low", "medium", "high", "xhigh", "max"))
    private val charla = listOf(
        Mensaje(1, "usuario", "Haz que el menú salude con el nombre de la persona"),
        Mensaje(2, "claude", "Voy a mirar cómo arma el saludo `menu.ts`."),
        Mensaje(3, "accion", herramienta = "Read", titulo = "Leer menu.ts", detalle = "src/plugins/builtin/menu.ts", id = "a"),
        Mensaje(4, "resultado", id = "a", salida = "120 líneas"),
        Mensaje(5, "accion", herramienta = "Edit", titulo = "Editar menu.ts", detalle = "src/plugins/builtin/menu.ts", id = "b", cambio = "- const saludo = `Hola`;\n+ const saludo = `Hola, *\${nombre}*`;"),
        Mensaje(6, "resultado", id = "b", salida = "Editado"),
        Mensaje(7, "accion", herramienta = "Bash", titulo = "Correr todas las pruebas", detalle = "npm test", id = "c"),
        Mensaje(8, "resultado", id = "c", salida = "# tests 212\n# pass 212\n# fail 0"),
        Mensaje(9, "claude", "Listo en la copia. **Las pruebas pasaron.**\nFalta instalarlo en el bot."),
        Mensaje(10, "turno", tokens = Gasto(4_200, 1_900, 88_000, 0.21), segundos = 48),
    ).map { it.copy(t = TARDE + it.n * 9_000) }

    private fun estado(f: Estado.() -> Unit = {}) = Estado(RuntimeEnvironment.getApplication()).apply {
        pantalla = Pantalla.CHAT; conectado = true; novedades = null
        mensajes = charla
        bot = Bot(true, 11, 12, 410, 5_400)
        vivo = Vivo(false, Ajustes("opus", "high", "default", "completo"), Medida(31), Medida(42, System.currentTimeMillis() + 8_100_000), Medida(18, System.currentTimeMillis() + 300_000_000), Gasto(182_000, 64_000, 4_100_000, 3.9), Gasto(41_000, 12_000, 900_000, 0.9))
        equipo = Equipo(
            listOf(Modelo("default", "Recomendado", "El que mejor rinde con tu plan", listOf("low", "medium", "high")), opus, Modelo("haiku", "Haiku 5.5", "El más rápido y barato", emptyList())),
            listOf(Comando("code-review", "Revisa los cambios buscando errores", "[nivel]"), Comando("security-review", "Revisión de seguridad de los cambios", ""), Comando("simplify", "Simplifica el código cambiado", "")),
            listOf(Pieza("ponytail", "El cambio más pequeño que resuelve todo el encargo", "tuya", true, tokens = 90), Pieza("dataviz", "Gráficos claros", "de Claude", false, tokens = 240), Pieza("caveman:lean-build", "Construir sin exagerar", "plugin", true, "caveman", 60)),
            listOf(Pieza("Explore", "Busca en todo el código sin cambiar nada", "de Claude", true), Pieza("revisor-asuna", "Revisa un cambio antes de instalarlo", "tuyo", true), Pieza("Plan", "Diseña el plan", "de Claude", false)),
            listOf("Bash(npm run check:*)", "WebFetch(domain:github.com)"),
        )
        plugins = listOf(Plugin("caveman@synced", "1.4.0", true, false), Plugin("typescript-lsp@oficial", "1.0.0", false, true))
        ofertas = listOf(Oferta("context7@oficial", "context7", "Documentación al día de cualquier librería", "oficial", 482_000, false))
        conexiones = listOf(Conexion("serena", "connected", "proyecto"), Conexion("claude.ai Google Drive", "needs-auth", "claude.ai"), Conexion("context-mode", "disabled", "plugin"))
        cambios = Cambios("taller", listOf(Cambio("src/plugins/builtin/menu.ts", 4, 2, false), Cambio("test/menu.test.ts", 31, 0, true)))
        archivos = listOf("package.json", "src/core/ajustes.ts", "src/plugins/builtin/menu.ts", "test/menu.test.ts")
        registro = listOf(Suceso(1_798_100_000_000, "info", "Sub-bot conectado"), Suceso(1_798_100_060_000, "aviso", "Reintentando la conexión"), Suceso(1_798_100_120_000, "grave", "No se pudo guardar la sesión"))
        consumo = Consumo(
            total = mapOf("claude-opus-5-6" to Gasto(900_000, 310_000, 21_000_000, 19.4), "claude-haiku-5-5" to Gasto(120_000, 22_000, 800_000, 0.4)),
            dias = listOf(3L to 240_000L, 2L to 610_000L, 5L to 90_000L, 0L to 246_000L, 9L to 420_000L).map { (d, t) -> Dia(HOY.minusDays(d).toString(), Gasto(t * 3 / 4, t / 4)) },
        )
        f()
    }

    private fun foto(nombre: String, e: Estado) {
        r.setContent { App(e) {} }
        r.waitForIdle()
        val f = File("build/pantallas/$nombre.png").apply { parentFile!!.mkdirs() }
        f.outputStream().use { r.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it) }
        assertTrue(f.length() > 10_000)
    }

    @Test fun entrar() = foto("01-entrar", estado { pantalla = Pantalla.ENTRAR })
    @Test fun vacio() = foto("02-vacio", estado { mensajes = emptyList() })
    @Test fun chat() = foto("03-chat", estado())
    @Test fun usoCasiLleno() = foto("29-uso-casi-lleno", estado { vivo = vivo.copy(contexto = Medida(92)); borrador = "Agrega un comando de sorteos" })
    @Test fun usoAbierto() {
        r.setContent { App(estado()) {} }
        r.onNodeWithContentDescription("Uso, memoria del chat al 31 %").performClick()
        r.waitForIdle()
        r.onNodeWithText("Ver todo el consumo").assertExists()
        // captureToImage fotografía la ventana principal; la ventanita se dibuja desde su propia vista.
        val v = (r.onAllNodes(isRoot())[1].fetchSemanticsNode().root as androidx.compose.ui.platform.ViewRootForTest).view
        val b = r.runOnIdle { Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888).also { v.draw(android.graphics.Canvas(it)) } }
        File("build/pantallas/30-uso-abierto.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
    @Test fun menu() = foto("24-menu", estado { panel = Panel.MENU })
    @Test fun trabajando() = foto("25-trabajando", estado {
        vivo = vivo.copy(trabajando = true)
        mensajes = charla.dropLast(1) + Mensaje(11, "usuario", "Dale, instálalo y reinicia", t = TARDE + 200_000)
    })
    @Test fun permiso() = foto("04-permiso", estado {
        vivo = vivo.copy(trabajando = true)
        mensajes = charla + Mensaje(11, "permiso", herramienta = "Bash", id = "p", titulo = "Bajar la lista de versiones de Baileys", detalle = "npm view baileys versions --json", siempre = "npm view")
    })
    @Test fun pregunta() = foto("05-pregunta", estado {
        vivo = vivo.copy(trabajando = true)
        mensajes = charla + Mensaje(11, "pregunta", id = "q", preguntas = listOf(Pregunta("¿Cómo quieres el saludo?", "Saludo", false, listOf(Opcion("Con corona", "👑 Bienvenida, Ana"), Opcion("Sencillo", "Hola, Ana")))))
    })
    @Test fun plan() = foto("06-plan", estado {
        vivo = vivo.copy(trabajando = true, ajustes = Ajustes("opus", "high", "plan"))
        mensajes = charla + Mensaje(11, "plan", id = "l", texto = "**Plan**\n1. Agregar el nombre al saludo\n2. Probar con nombres largos\n3. Instalar cuando lo apruebes")
    })
    @Test fun vistaPrevia() = foto("26-vista-previa", estado {
        foto()
        vivo = vivo.copy(trabajando = true)
        mensajes = listOf(charla[0], Mensaje(2, "claude", "Así quedaría el saludo nuevo:\n```whatsapp\n![banner](muestra:$BANNER)\n👑 *Bienvenida, Ana*\n_El Reino de Asuna Nexus_\n\n*1* ➜ 🎮 Juegos\n*2* ➜ 🎵 Música\n\n> Escribe el número del salón\n```", t = TARDE)) +
            Mensaje(3, "pregunta", id = "q", preguntas = listOf(Pregunta("¿Lo instalo así?", "Vista previa", false, listOf(Opcion("Sí, me gusta", ""), Opcion("Cámbialo", "")))))
    })
    @Test fun imagenes() = foto("27-imagenes", estado {
        foto()
        mensajes = listOf(charla[0], Mensaje(2, "claude", "Dos ideas:\n```whatsapp Opción 1\n👑 *Hola, Ana*\n```\n```whatsapp Opción 2\n┏━━━━━━━━━━━━━━━━━━━┓\n🌙 *Buenas noches, Ana*\n┗━━━━━━━━━━━━━━━━━━━┛\n```\n![Banner nuevo](muestra:$BANNER)\n![Página para vincular](muestra:${BANNER.replace("jpg", "html")})", t = TARDE))
    })
    @Test fun vistaEntera() = foto("28-vista-entera", estado { foto(); vistas.abierta = Parte.Vista(BANNER, "Banner nuevo") })
    private fun Estado.foto() = vistas.recordar(BANNER, android.graphics.BitmapFactory.decodeFile("../../assets/banner.jpg"))
    @Test fun comandos() = foto("07-comandos", estado { borrador = "/" })
    @Test fun adjuntos() = foto("08-adjuntos", estado {
        borrador = "Pon esta foto en el menú"
        subidas += Subida("1", "menu.jpg", "foto", 1f, "x", Bitmap.createBitmap(144, 144, Bitmap.Config.ARGB_8888).apply { eraseColor(0xFF8855CC.toInt()) })
        subidas += Subida("2", "asi-se-ve-el-error.mp4", "video", 0.4f)
    })
    @Test fun dictando() = foto("09-dictando", estado { dictado.oyendo = true; dictado.nivel = 0.7f; dictado.firme = "Quiero que el menú salude con el nombre" })
    @Test fun manosLibres() = foto("10-manos-libres", estado { manosLibres = true; voz.hablando = true })
    @Test fun codigo() = foto("11-codigo", estado { pestana = Pestana.CODIGO })
    @Test fun visor() = foto("12-visor", estado {
        visor = Visor("src/plugins/builtin/menu.ts", "@@ -10,3 +10,3 @@ export const menu\n const hora = ahora();\n-const saludo = `Hola`;\n+const saludo = `Hola, *\${nombre}*`;\n return saludo;", true); panel = Panel.VISOR
    })
    @Test fun bot() = foto("13-bot", estado { pestana = Pestana.BOT })
    @Test fun equipo() = foto("14-equipo", estado { pestana = Pestana.EQUIPO })
    @Test fun agentes() = lista("15-agentes", "Agentes")
    @Test fun plugins() = lista("16-plugins", "Plugins")
    @Test fun conexiones() = lista("17-conexiones", "Conexiones")
    @Test fun permisos() = lista("18-permisos", "Permisos")
    @Test fun consumo() = lista("19-consumo") { PantallaConsumo(it, HOY) }
    @Test fun ajustes() = foto("20-ajustes", estado { panel = Panel.AJUSTES })
    @Test fun apariencia() = foto("21-apariencia", estado { panel = Panel.APARIENCIA })
    @Test fun otroTema() = foto("22-otro-tema-letra-grande", estado { apariencia = Apariencia(tema = PALETAS.last().id, letra = 1.4f); version = Version(9, "1.1.7", "Botones más grandes", ""); lista = true })
    @Test @Config(qualifiers = "w320dp-h568dp-xhdpi") fun pequeno() = foto("23-telefono-pequeno", estado {
        vivo = vivo.copy(trabajando = true)
        mensajes = charla + Mensaje(11, "permiso", herramienta = "Bash", id = "p", titulo = "Instalar el menú nuevo y reiniciar el bot (se apaga unos segundos)", detalle = "git -C /opt/asuna-nexus merge --ff-only taller\nsystemctl restart asuna-nexus")
    })

    private fun lista(nombre: String, parte: String) = lista(nombre) { PantallaEquipo(it, parte) }
    private fun lista(nombre: String, que: @androidx.compose.runtime.Composable (Estado) -> Unit) {
        val e = estado()
        r.setContent { Tema(e.apariencia) { androidx.compose.material3.Surface { que(e) } } }
        val f = File("build/pantallas/$nombre.png").apply { parentFile!!.mkdirs() }
        f.outputStream().use { r.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it) }
        assertTrue(f.length() > 10_000)
    }

    private companion object { val HOY: LocalDate = LocalDate.of(2026, 12, 24); const val TARDE = 1_798_142_400_000; const val BANNER = "0123abcd-0123-0123-0123-0123456789ab.jpg" }
}
