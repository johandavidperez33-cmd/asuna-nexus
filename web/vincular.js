'use strict';
// Página para vincular un número. Todo texto se pinta con textContent.
const vista = document.getElementById('vista'), pasos = [...document.querySelectorAll('.pasos li')];
const GUARDA = 'asuna.turno';
let turno = null, reloj = 0, pintado = '';

function h(tag, props, ...hijos) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) { if (k === 'clase') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e[k] = v; }
    e.append(...hijos.filter((x) => x != null));
    return e;
}
function paso(n) { pasos.forEach((li, i) => { li.className = i < n ? 'hecho' : i === n ? 'ahora' : ''; }); }
function pintar(id, n, ...hijos) { if (pintado === id) return; pintado = id; paso(n); vista.replaceChildren(...hijos.filter((x) => x != null)); }
async function api(accion, ticket, numero) {
    const r = await fetch('/cliente/vincular', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion, ticket, numero }) });
    const d = await r.json().catch(() => null);
    if (!r.ok) throw Object.assign(new Error((d && d.error) || 'No hay conexión con el bot. Intenta de nuevo.'), { estado: r.status, confirmar: !!(d && d.confirmar) });
    return d;
}
function guardar(t) { turno = t; try { t ? sessionStorage.setItem(GUARDA, JSON.stringify(t)) : sessionStorage.removeItem(GUARDA); } catch { /* sin almacenamiento: sigue en memoria */ } }
async function copiar(boton, texto) {
    try { await navigator.clipboard.writeText(texto); boton.textContent = '✅ Copiado'; } catch { boton.textContent = 'Mantén presionado el código para copiarlo'; }
}

/** El formulario viene en la página: se guarda para volver a mostrarlo con lo que ya se escribió. */
const portada = [...vista.children], forma = document.getElementById('pedir'), aviso = document.getElementById('aviso');
const confirmar = h('button', { type: 'button', onclick: porMensaje }, 'Confirmar con un mensaje');

function inicio(texto, conMensaje) {
    clearTimeout(reloj); guardar(null);
    pintado = 'inicio'; paso(0);
    vista.replaceChildren(...portada);
    aviso.textContent = texto || ''; aviso.hidden = !texto;
    confirmar.remove();
    if (conMensaje) aviso.after(confirmar);
}
/** Número con país. Si lo escriben con + o 00 se respeta tal cual. */
function leerNumero() {
    const crudo = document.getElementById('numero').value.trim(), pais = document.getElementById('pais').value;
    const d = crudo.replace(/\D/g, '');
    if (crudo.startsWith('+')) return d;
    if (crudo.startsWith('00')) return d.slice(2);
    return pais + d.replace(/^0+/, '');
}
async function pedir(ev) {
    ev.preventDefault();
    const numero = leerNumero(), boton = forma.querySelector('.principal');
    if (!/^[1-9]\d{7,14}$/.test(numero)) return inicio('Revisa el número: elige el país y escríbelo completo.');
    boton.disabled = true; boton.textContent = 'Pidiendo tu código…';
    try { guardar(await api('numero', undefined, numero)); mirar(); } catch (e) { inicio(e.message, e.confirmar); }
    boton.disabled = false; boton.textContent = 'Pedir mi código';
}
async function porMensaje() {
    confirmar.disabled = true;
    try { guardar(await api('crear')); mirar(); } catch (e) { inicio(e.message); }
    confirmar.disabled = false;
}
function esperando() {
    pintar('esperando', 0,
        h('h2', {}, 'Envía el mensaje'),
        h('p', {}, 'Abre WhatsApp con el número que quieres vincular y envía el mensaje sin cambiarlo.'),
        h('a', { clase: 'boton principal', href: turno.enlace, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir WhatsApp y enviar'),
        h('p', { clase: 'espera' }, 'Esperando tu mensaje…'),
        h('details', {}, h('summary', {}, '¿Estás en un computador?'),
            h('p', {}, `Desde tu teléfono, envía este mensaje al +${turno.bot}:`), h('div', { clase: 'mensaje' }, turno.texto)),
        h('button', { onclick: () => inicio() }, 'Empezar de nuevo'));
}
function codigo(e) {
    const vencido = !e.segundos;
    pintar('codigo' + e.codigo + vencido, 1,
        h('h2', {}, vencido ? 'El código venció' : 'Pon este código en WhatsApp'),
        vencido ? null : h('div', { clase: 'codigo', role: 'text', ariaLabel: 'Código ' + e.codigo.split('').join(' ') }, ...[...e.codigo].map((x) => h('span', {}, x))),
        vencido ? null : h('progress', { id: 'barra', max: 60, value: e.segundos }),
        h('p', { clase: 'reloj', id: 'reloj' }),
        vencido ? null : h('button', { clase: 'principal', onclick: (ev) => copiar(ev.target, e.codigo) }, 'Copiar código'),
        vencido && e.otro ? h('button', { clase: 'principal', onclick: otro }, 'Pedir otro código') : null,
        vencido && !e.otro ? h('button', { onclick: () => inicio() }, 'Empezar de nuevo') : null,
        vencido ? null : h('ol', { clase: 'lista' },
            h('li', {}, 'Abre WhatsApp y entra a Dispositivos vinculados (en Android, menú ⋮; en iPhone, Configuración).'),
            h('li', {}, 'Toca Vincular un dispositivo.'),
            h('li', {}, 'Toca Vincular con número de teléfono y pega el código.')));
    document.getElementById('reloj').textContent = vencido ? 'Si ya lo pusiste en WhatsApp, espera unos segundos.' : `Vence en ${e.segundos} segundos`;
    const barra = document.getElementById('barra');
    if (barra) barra.value = e.segundos;
}
async function otro(ev) { ev.target.disabled = true; try { await api('otro', turno.ticket); } catch { /* el estado lo explica */ } mirar(); }
function listo() {
    clearTimeout(reloj); guardar(null);
    pintar('listo', 2,
        h('h2', { clase: 'bien' }, 'Tu número quedó vinculado'),
        h('p', {}, 'La app y los pasos para usarlo te llegan a tu propio chat de WhatsApp.'),
        h('ol', { clase: 'lista' },
            h('li', {}, 'Abre WhatsApp y busca tu número o tu nombre: es el chat que tienes contigo y dice «Tú».'),
            h('li', {}, 'Abre el mensaje de Asuna Nexus. Puede tardar un minuto en llegar.'),
            h('li', {}, 'Sigue los pasos. Hasta entonces, tu bot no le responde a nadie.')));
}

let ronda = 0;
async function mirar() {
    clearTimeout(reloj);
    if (!turno) return;
    const mia = ++ronda; // solo sigue la consulta más nueva: al volver a la pestaña no se duplican
    let pausa = 3000;
    try {
        const e = await api('estado', turno.ticket);
        if (mia !== ronda || !turno) return;
        if (e.fase === 'esperando') esperando();
        else if (e.fase === 'generando') pintar('generando', 1, h('h2', {}, 'Preparando tu código'), h('p', { clase: 'espera' }, 'Tarda unos segundos…'));
        else if (e.fase === 'codigo') { codigo(e); pausa = 1500; }
        else if (e.fase === 'vinculado') return listo();
        else if (e.otro) pintar('fallo' + e.motivo, 1, h('h2', {}, 'No salió el código'), h('p', {}, e.motivo), h('button', { clase: 'principal', onclick: otro }, 'Pedir otro código'));
        else return inicio(e.motivo);
    } catch (e) {
        if (mia !== ronda || !turno) return;
        if (e.estado === 404) return inicio('Tu turno venció. Empieza de nuevo.');
        pausa = 6000; // sin internet un momento: sigue intentando
    }
    reloj = setTimeout(mirar, pausa);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) mirar(); });
paso(0);
forma.addEventListener('submit', pedir);
try { turno = JSON.parse(sessionStorage.getItem(GUARDA)); } catch { /* nada guardado */ }
if (turno) mirar();
