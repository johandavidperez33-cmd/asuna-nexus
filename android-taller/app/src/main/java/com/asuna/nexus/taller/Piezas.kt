package com.asuna.nexus.taller

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

val Redondo = RoundedCornerShape(12.dp)
val Chico = RoundedCornerShape(8.dp)

/** La letra elegida en Apariencia. */
val Letra: FontFamily? @Composable get() = MaterialTheme.typography.bodyMedium.fontFamily

/** Texto corto: títulos, estados y datos. `mono` es para código y comandos. */
@Composable
fun Mini(texto: String, modifier: Modifier = Modifier, tinta: Color = color.suave, tamano: Int = 12, negrita: Boolean = false, lineas: Int = Int.MAX_VALUE, mono: Boolean = false) =
    Text(texto, modifier, color = tinta, fontFamily = if (mono) Mono else Letra, fontSize = tamano.sp, lineHeight = (tamano * 1.45f).sp, fontWeight = if (negrita) FontWeight.Bold else null, maxLines = lineas, overflow = TextOverflow.Ellipsis)

@Composable
fun Carta(modifier: Modifier = Modifier, borde: Color = color.borde, dentro: PaddingValues = PaddingValues(12.dp), contenido: @Composable () -> Unit) =
    Column(modifier.fillMaxWidth().clip(Redondo).background(color.carta).border(1.dp, borde, Redondo).padding(dentro), Arrangement.spacedBy(8.dp)) { contenido() }

@Composable
fun Titulo(texto: String, modifier: Modifier = Modifier) = Mini(texto.replaceFirstChar(Char::uppercase), modifier.padding(top = 10.dp), tinta = color.acento, tamano = 14, negrita = true)

@Composable
fun BotonIcono(icono: ImageVector, nombre: String, tinta: Color = color.suave, activo: Boolean = true, alTocar: () -> Unit) =
    IconButton(alTocar, enabled = activo) { Icon(icono, nombre, Modifier.size(22.dp), tint = if (activo) tinta else tinta.copy(alpha = 0.4f)) }

@Composable
fun Principal(texto: String, modifier: Modifier = Modifier, activo: Boolean = true, fondo: Color = color.barra, tinta: Color = color.sobre, alTocar: () -> Unit) =
    Button(alTocar, modifier.heightIn(min = 46.dp), enabled = activo, shape = Redondo, contentPadding = PaddingValues(horizontal = 14.dp), colors = ButtonDefaults.buttonColors(containerColor = fondo, contentColor = tinta)) {
        Text(texto, fontFamily = Letra, fontSize = 14.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }

@Composable
fun Segundo(texto: String, modifier: Modifier = Modifier, activo: Boolean = true, tinta: Color = color.texto, alTocar: () -> Unit) =
    OutlinedButton(alTocar, modifier.heightIn(min = 46.dp), enabled = activo, shape = Redondo, contentPadding = PaddingValues(horizontal = 14.dp), border = androidx.compose.foundation.BorderStroke(1.dp, color.borde), colors = ButtonDefaults.outlinedButtonColors(contentColor = tinta)) {
        Text(texto, fontFamily = Letra, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }

@Composable
fun Etiqueta(texto: String, elegida: Boolean = false, icono: ImageVector? = null, tinta: Color = if (elegida) color.texto else color.suave, modifier: Modifier = Modifier, alTocar: (() -> Unit)? = null) =
    Row(
        modifier.clip(Chico).background(if (elegida) color.hondo else color.carta).border(1.dp, if (elegida) color.barra else color.borde, Chico)
            .then(if (alTocar != null) Modifier.clickable(role = Role.Button, onClick = alTocar) else Modifier).heightIn(min = 34.dp).padding(horizontal = 10.dp),
        Arrangement.spacedBy(6.dp), Alignment.CenterVertically,
    ) {
        if (icono != null) Icon(icono, null, Modifier.size(15.dp), tint = tinta)
        Mini(texto, tinta = tinta, lineas = 1)
    }

@Composable
fun Interruptor(nombre: String, si: Boolean, activo: Boolean = true, alCambiar: (Boolean) -> Unit) = Switch(
    si, alCambiar, Modifier.semantics { contentDescription = nombre }, enabled = activo,
    colors = SwitchDefaults.colors(checkedTrackColor = color.barra, checkedThumbColor = color.sobre, uncheckedTrackColor = color.fondo, uncheckedThumbColor = color.suave, uncheckedBorderColor = color.borde),
)

/** Renglón con interruptor: tocar cualquier parte lo cambia. */
@Composable
fun Opcional(titulo: String, explica: String, si: Boolean, activo: Boolean = true, alCambiar: (Boolean) -> Unit) =
    Row(Modifier.fillMaxWidth().clip(Chico).clickable(enabled = activo, role = Role.Switch) { alCambiar(!si) }.padding(vertical = 4.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(titulo, color = color.texto, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
            if (explica.isNotBlank()) Text(explica, color = color.suave, style = MaterialTheme.typography.bodySmall)
        }
        Interruptor(titulo, si, activo, alCambiar)
    }

/** Renglón para elegir uno solo. */
@Composable
fun Elegible(titulo: String, explica: String, elegido: Boolean, activo: Boolean = true, alTocar: () -> Unit) =
    Row(
        Modifier.fillMaxWidth().clip(Redondo).background(if (elegido) color.hondo else Color.Transparent).border(1.dp, if (elegido) color.barra else color.borde, Redondo)
            .clickable(enabled = activo, role = Role.RadioButton, onClick = alTocar).padding(horizontal = 12.dp, vertical = 10.dp),
        Arrangement.spacedBy(10.dp), Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Mini(titulo, tinta = color.texto, tamano = 15, negrita = true)
            if (explica.isNotBlank()) Text(explica, color = if (elegido) color.texto else color.suave, style = MaterialTheme.typography.bodySmall)
        }
        if (elegido) Icon(Iconos.Visto, "Elegido", Modifier.size(20.dp), tint = color.acento)
    }

@Composable
fun Campo(valor: String, alCambiar: (String) -> Unit, pista: String, modifier: Modifier = Modifier, icono: ImageVector? = null, lineas: Int = 1, alBuscar: (() -> Unit)? = null) =
    Row(modifier.fillMaxWidth().clip(Redondo).background(color.fondo).border(1.dp, color.borde, Redondo).padding(horizontal = 12.dp, vertical = 11.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        if (icono != null) Icon(icono, null, Modifier.size(18.dp), tint = color.suave)
        Box(Modifier.weight(1f)) {
            if (valor.isEmpty()) Mini(pista, tamano = 13, lineas = 1)
            BasicTextField(
                valor, alCambiar, Modifier.fillMaxWidth().semantics { contentDescription = pista }, singleLine = lineas == 1, maxLines = lineas, cursorBrush = SolidColor(color.acento),
                textStyle = MaterialTheme.typography.bodyMedium.copy(color = color.texto, fontSize = 14.sp),
                keyboardOptions = KeyboardOptions(imeAction = if (alBuscar != null) ImeAction.Search else ImeAction.Default), keyboardActions = KeyboardActions(onSearch = { alBuscar?.invoke() }),
            )
        }
    }

@Composable
fun Esperando(texto: String = "Cargando…") = Row(Modifier.fillMaxWidth().padding(20.dp), Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally), Alignment.CenterVertically) {
    CircularProgressIndicator(Modifier.size(18.dp), color = color.acento, strokeWidth = 2.dp)
    Mini(texto)
}

@Composable
fun Vacio(texto: String) = Mini(texto, Modifier.fillMaxWidth().padding(20.dp))

@Composable
fun Barra(porcentaje: Int, modifier: Modifier = Modifier) {
    val p = porcentaje.coerceIn(0, 100)
    // El color solo avisa cuando queda poco, y el número siempre está escrito al lado.
    Box(modifier.fillMaxWidth().height(8.dp).clip(CircleShape).background(color.borde)) { Box(Modifier.fillMaxHeight().fillMaxWidth(p / 100f).clip(CircleShape).background(if (p >= 90) Rojo else if (p >= 75) Ambar else color.barra)) }
}

@Composable
fun Confirmar(titulo: String, texto: String, boton: String, alSi: () -> Unit, alNo: () -> Unit) = AlertDialog(
    onDismissRequest = alNo, containerColor = color.carta,
    title = { Text(titulo, fontFamily = Letra, fontSize = 18.sp, color = color.texto) }, text = { Text(texto, color = color.suave) },
    confirmButton = { TextButton({ alNo(); alSi() }) { Text(boton, color = color.acento, fontFamily = Letra) } }, dismissButton = { TextButton(alNo) { Text("Cancelar", color = color.suave, fontFamily = Letra) } },
)

/** Un panel que tapa la pantalla: encabezado con cerrar y lo que lleve dentro. */
@Composable
fun Cabeza(titulo: String, alCerrar: () -> Unit, acciones: @Composable RowScope.() -> Unit = {}) = Row(Modifier.fillMaxWidth().padding(end = 6.dp), verticalAlignment = Alignment.CenterVertically) {
    BotonIcono(Iconos.Atras, "Volver", color.texto, alTocar = alCerrar)
    Mini(titulo, Modifier.weight(1f), tinta = color.texto, tamano = 18, negrita = true, lineas = 1)
    acciones()
}

// ── Código ──

private val FICHAS = Regex("""(//.*|#(?!\w{3,8}\b).*|/\*.*?\*/)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(\d[\d_.]*)\b|\b(import|export|from|const|let|var|function|return|if|else|for|while|switch|case|break|continue|new|class|extends|async|await|try|catch|finally|throw|type|interface|typeof|in|of|null|undefined|true|false|this|public|private|readonly|static|val|fun|when|object|override|def|then|fi|do|done|echo|default)\b""")

/** Colorea una línea: comentarios, textos, números y palabras del lenguaje. */
fun AnnotatedString.Builder.colorear(linea: String, p: Paleta) {
    var i = 0
    for (m in FICHAS.findAll(linea)) {
        append(linea.substring(i, m.range.first))
        val c = when { m.groups[1] != null -> p.suave; m.groups[2] != null -> Color(0xFF86D9A0); m.groups[3] != null -> Color(0xFFF2B867); else -> p.acento }
        withStyle(SpanStyle(color = c)) { append(m.value) }
        i = m.range.last + 1
    }
    append(linea.substring(i))
}

/** Los cambios de un archivo como en git: verde lo que entra, rojo lo que sale. */
fun diferencia(texto: String, p: Paleta, max: Int = 400): AnnotatedString = buildAnnotatedString {
    val l = texto.lines()
    l.take(max).forEachIndexed { i, s ->
        if (i > 0) append('\n')
        when (s.firstOrNull()) {
            '+' -> withStyle(SpanStyle(color = Color(0xFF86EFAC), background = Color(0x3322C55E))) { append(s) }
            '-' -> withStyle(SpanStyle(color = Color(0xFFFCA5A5), background = Color(0x33EF4444))) { append(s) }
            '@' -> withStyle(SpanStyle(color = p.acento)) { append(s) }
            else -> append(s)
        }
    }
    if (l.size > max) append("\n… ${l.size - max} líneas más")
}

@Composable
fun CajaCodigo(texto: AnnotatedString, modifier: Modifier = Modifier, copiar: String? = null, entero: Boolean = false) {
    val portapapeles = LocalClipboardManager.current
    Box(modifier.fillMaxWidth().clip(Chico).background(color.fondo).border(1.dp, color.borde, Chico)) {
        Text(texto, (if (entero) Modifier.fillMaxWidth() else Modifier.horizontalScroll(rememberScrollState())).padding(10.dp).padding(end = if (copiar != null) 34.dp else 0.dp), color = color.texto, fontFamily = Mono, fontSize = 12.sp, lineHeight = 17.sp, softWrap = entero)
        if (copiar != null) Box(Modifier.align(Alignment.TopEnd).padding(4.dp).clip(Chico).background(color.carta).clickable(role = Role.Button) { portapapeles.setText(AnnotatedString(copiar)) }.padding(7.dp)) {
            Icon(Iconos.Copiar, "Copiar código", Modifier.size(16.dp), tint = color.suave)
        }
    }
}

/** Con `entero` el texto baja de renglón: lo que se va a aprobar se ve completo, sin nada escondido a un lado. */
@Composable
fun Codigo(texto: String, modifier: Modifier = Modifier, entero: Boolean = false) {
    val p = color
    CajaCodigo(remember(texto, p) { buildAnnotatedString { texto.lines().forEachIndexed { i, l -> if (i > 0) append('\n'); colorear(l, p) } } }, modifier, copiar = texto, entero = entero)
}

/** El texto de Claude: títulos, viñetas, negritas, código y vistas previas. */
@Composable
fun Escrito(texto: String, modifier: Modifier = Modifier) {
    val p = color
    val partes = remember(texto) { partes(texto) }
    Column(modifier, Arrangement.spacedBy(8.dp)) {
        partes.forEach { x ->
            when (x) {
                is Parte.Codigo -> Codigo(x.texto)
                is Parte.WhatsApp -> MensajeWhatsApp(x)
                is Parte.Vista -> VistaPrevia(x)
                is Parte.Texto -> Text(remember(x, p) { buildAnnotatedString { x.texto.lines().forEachIndexed { i, l -> if (i > 0) append('\n'); renglon(l, p) } } }, color = p.texto, style = MaterialTheme.typography.bodyMedium, lineHeight = 21.sp)
            }
        }
    }
}

private val VINETA = Regex("""^(\s*)[-*] (.*)""")
private fun AnnotatedString.Builder.renglon(l: String, p: Paleta) {
    if (l.startsWith("#")) return withStyle(SpanStyle(color = p.acento, fontWeight = FontWeight.Bold, fontFamily = Mono)) { append(l.trimStart('#', ' ').replace("**", "")) }
    if (l.startsWith("|")) return withStyle(SpanStyle(fontFamily = Mono, fontSize = 11.sp)) { append(l) }
    val v = VINETA.find(l)
    if (v != null) { append(v.groupValues[1]); withStyle(SpanStyle(color = p.acento)) { append("• ") } }
    trozos(v?.groupValues?.get(2) ?: l).forEach { t ->
        when {
            t.negrita -> withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append(t.texto) }
            t.codigo -> withStyle(SpanStyle(fontFamily = Mono, color = p.acento, background = p.hondo.copy(alpha = 0.45f), fontSize = 13.sp)) { append(t.texto) }
            else -> append(t.texto)
        }
    }
}

@Composable fun Hueco(dp: Int) = Spacer(Modifier.height(dp.dp).width(dp.dp))
