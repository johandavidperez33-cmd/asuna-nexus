// Panel web del Owner (https://asunabot.com/owner). Usa la misma API que la app Android.
// Sin librerías. Todo texto que viene del servidor se pinta con textContent (nunca innerHTML): nombres de grupos
// y de usuarios los escribe cualquiera en WhatsApp.
'use strict';

const $app = document.getElementById('app');
let token = sessionStorage.getItem('nexus.token') || '';
let vista = 'inicio';
let plugins = [];

// ---------- utilidades ----------
function h(tag, props, ...hijos) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
        if (v === undefined || v === null || v === false) continue;
        if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
        else if (k === 'clase') e.className = v;
        else if (k === 'estilo') e.style.cssText = v;
        else if (k in e && k !== 'list') e[k] = v;
        else e.setAttribute(k, v);
    }
    for (const c of hijos.flat()) if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return e;
}
function aviso(t) {
    const a = h('div', { clase: 'aviso' }, t);
    document.body.append(a);
    setTimeout(() => a.remove(), 3200);
}
async function api(metodo, ruta, cuerpo, extra) {
    const r = await fetch(ruta, {
        method: metodo,
        headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}), ...(extra || {}) },
        body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    });
    let j = {};
    try { j = await r.json(); } catch { /* sin cuerpo */ }
    if (r.status === 401 && ruta !== '/v1/sesion') { salir('Tu sesión venció. Entra otra vez.'); throw new Error('401'); }
    if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
    return j;
}
async function intentar(fn, ok) {
    try { const r = await fn(); if (ok) aviso(ok); return r; } catch (e) { if (e.message !== '401') aviso('⚠️ ' + e.message); return null; }
}
function interruptor(valor, cambiar, desactivado) {
    const i = h('input', { type: 'checkbox', checked: !!valor, disabled: !!desactivado, onchange: (ev) => cambiar(ev.target.checked) });
    return h('label', { clase: 'interruptor' }, i, h('i'));
}
function tarjeta(titulo, ...hijos) { return h('div', { clase: 'tarjeta' }, titulo ? h('h3', {}, titulo) : null, ...hijos); }
function fila(...hijos) { return h('div', { clase: 'fila' }, ...hijos); }
function crece(titulo, sub) { return h('div', { clase: 'crece' }, h('div', {}, titulo), sub ? h('div', { clase: 'suave' }, sub) : null); }
function cabecera(titulo, sub) { return h('div', { clase: 'cabecera' }, h('small', {}, '🌹 ASUNA NEXUS · OWNER'), h('h1', {}, titulo), sub ? h('p', {}, sub) : null); }
function colorEstado(e) { return e === 'abierta' ? 'var(--verde)' : ['conectando', 'reconectando', 'esperando_vinculo'].includes(e) ? 'var(--ambar)' : e === 'detenida' ? '#8a8296' : 'var(--rojo)'; }
function modal(contenido) {
    const m = h('div', { clase: 'modal', onclick: (ev) => { if (ev.target === m) m.remove(); } }, contenido);
    document.body.append(m);
    return m;
}
function confirmar(texto) { return window.confirm(texto); }
const enc = encodeURIComponent;

// ---------- entrar / salir ----------
function salir(msg) {
    token = '';
    sessionStorage.removeItem('nexus.token');
    pintarEntrar(msg);
}
function pintarEntrar(msg) {
    const clave = h('input', { type: 'password', placeholder: 'Clave del panel', autocomplete: 'current-password' });
    const boton = h('button', { clase: 'btn', type: 'submit', estilo: 'width:100%;margin-top:12px' }, 'Entrar');
    const form = h('form', {
        onsubmit: async (ev) => {
            ev.preventDefault();
            boton.disabled = true;
            const r = await intentar(() => api('POST', '/v1/sesion', { clave: clave.value }));
            boton.disabled = false;
            if (!r) return;
            token = r.token;
            sessionStorage.setItem('nexus.token', token);
            iniciar();
        },
    }, clave, boton);
    $app.replaceChildren(h('div', { clase: 'entrar' }, cabecera('Panel del Owner', 'Misma clave que la app'), tarjeta(null, msg ? h('p', { clase: 'suave' }, msg) : null, form)));
    clave.focus();
}

// ---------- marco ----------
const VISTAS = [
    ['inicio', '🏠 Inicio'], ['bots', '🤖 Bots'], ['grupos', '👥 Grupos'], ['ajustes', '🎛️ Ajustes'],
    ['comandos', '📜 Comandos'], ['usuarios', '👤 Usuarios'], ['seguridad', '🛡️ Seguridad'],
];
let $main;
function iniciar() {
    $main = h('main');
    const nav = h('nav', {}, h('div', { clase: 'logo' }, '🌹 ASUNA NEXUS'),
        VISTAS.map(([id, t]) => h('button', { clase: id === vista ? 'activo' : '', onclick: () => { vista = id; iniciar(); } }, t)),
        h('button', { onclick: () => salir() }, '🚪 Salir'));
    $app.replaceChildren(h('div', { clase: 'marco' }, nav, $main));
    pintar();
}
async function pintar() {
    // Cada vista pinta solo en su propio marco: si se cambió de pestaña mientras cargaba, no tapa la nueva.
    const $aqui = $main;
    $aqui.replaceChildren(h('p', { clase: 'suave' }, 'Cargando…'));
    const fn = { inicio: vInicio, bots: vBots, grupos: vGrupos, ajustes: vAjustes, comandos: vComandos, usuarios: vUsuarios, seguridad: vSeguridad }[vista];
    try { await fn($aqui); } catch (e) { if (e.message !== '401') $aqui.replaceChildren(tarjeta('Error', e.message)); }
}
async function cargarPlugins() { if (!plugins.length) plugins = await api('GET', '/v1/plugins'); return plugins; }

// ---------- vistas ----------
let refresco;
async function vInicio($main) {
    const r = await api('GET', '/v1/resumen');
    const rec = r.recursos || {};
    const ses = r.sesiones?.enMemoria || {};
    const barra = (et, usado, total, uni) => {
        const f = total > 0 ? Math.min(1, usado / total) : 0;
        const c = f >= 0.9 ? 'var(--rojo)' : f >= 0.75 ? 'var(--ambar)' : 'var(--verde)';
        return h('div', {}, h('div', { clase: 'suave' }, `${et}: ${Math.round(usado)} / ${Math.round(total)} ${uni}`), h('div', { clase: 'barra' }, h('div', { estilo: `width:${f * 100}%;background:${c}` })));
    };
    const presion = { normal: '🟢 Todo funciona bien', alta: '🟠 Servidor ocupado', critica: '🔴 Servidor al límite' }[rec.presion] || '…';
    $main.replaceChildren(
        cabecera('Inicio', `${presion} · encendido hace ${Math.floor((r.uptimeS || 0) / 3600)} h`),
        h('div', { clase: 'rejilla' },
            tarjeta('Bots', h('div', { clase: 'datos' }, Object.entries(ses).map(([e, n]) => h('div', { clase: 'dato' }, h('b', { estilo: `color:${colorEstado(e)}` }, n), h('span', {}, e))))),
            tarjeta('Usuarios', h('div', { clase: 'datos' }, h('div', { clase: 'dato' }, h('b', {}, r.usuarios?.registrados ?? 0), h('span', {}, 'registrados')), h('div', { clase: 'dato' }, h('b', {}, r.usuarios?.activos24h ?? 0), h('span', {}, 'activos 24 h')))),
            tarjeta('Mensajes', h('div', { clase: 'datos' }, Object.entries(r.mensajes || {}).slice(0, 6).map(([k, v]) => h('div', { clase: 'dato' }, h('b', {}, typeof v === 'number' ? v.toLocaleString('es-CO') : '—'), h('span', {}, k))))),
            tarjeta('Servidor', barra('RAM del bot', rec.rssMB || 0, rec.sistemaTotalMB || 1, 'MB'), barra('RAM usada del sistema', (rec.sistemaTotalMB || 0) - (rec.sistemaLibreMB || 0), rec.sistemaTotalMB || 1, 'MB'),
                h('div', { clase: 'suave' }, `CPU ${rec.cpu ?? 0}% · retraso p99 ${rec.lagP99ms ?? 0} ms · perfil ${r.perfil ?? ''}`)),
        ),
    );
    clearTimeout(refresco);
    // Se refresca sin parpadeo; si falla un momento, se deja lo que había y se vuelve a intentar.
    const refrescar = () => { if ($main.isConnected && vista === 'inicio' && token) vInicio($main).catch(() => { if (token) refresco = setTimeout(refrescar, 15_000); }); };
    refresco = setTimeout(refrescar, 15_000);
}

const MODOS = [['publico', '🌍 Público — responde a todos'], ['privado', '🔒 Privado — solo a su dueño'], ['grupos', '👥 Solo grupos'], ['chats', '💬 Solo chats privados'], ['pausa', '⏸️ En pausa']];

async function vBots($main) {
    const r = await api('GET', '/v1/sesiones?limite=200');
    const lista = r.items || [];
    $main.replaceChildren(
        cabecera('Bots', 'Principal y sub-bots: modo, horario, grupos y comandos'),
        h('div', { clase: 'acciones', estilo: 'margin-bottom:14px' },
            h('button', { clase: 'btn', onclick: nuevoSubbot }, '➕ Nuevo sub-bot'),
            h('button', { clase: 'btn borde', onclick: () => editarComandos(null) }, '🚫 Comandos prohibidos para TODOS los sub-bots'),
            h('button', { clase: 'btn borde', onclick: pintar }, '↻')),
        h('div', { clase: 'rejilla' }, lista.map((s) => {
            const est = s.enMemoria || s.estado;
            return tarjeta(null,
                fila(h('span', { clase: 'punto', estilo: `background:${colorEstado(est)}` }),
                    crece((s.tipo === 'principal' ? '⭐ ' : '🤖 ') + (s.nombre || s.id), `${s.numero || 'sin número'} · ${est} · ${s.mensajes ?? 0} msj · ${s.reconexiones ?? 0} reconexiones`)),
                s.ultimo_error ? h('div', { clase: 'suave', estilo: 'color:var(--rojo)' }, s.ultimo_error) : null,
                h('div', { clase: 'acciones' },
                    h('button', { clase: 'btn', onclick: () => editarBot(s.id) }, '⚙️ Configurar'),
                    h('button', { clase: 'btn borde', onclick: () => accion(s.id, 'reiniciar') }, 'Reiniciar'),
                    h('button', { clase: 'btn borde', onclick: () => accion(s.id, 'detener') }, 'Detener'),
                    s.tipo !== 'principal' ? h('button', { clase: 'btn peligro', onclick: () => accion(s.id, 'borrar') }, 'Borrar') : null));
        })),
    );
}
async function accion(id, a) {
    if (a === 'borrar') {
        if (!confirmar(`¿Borrar ${id}? Se borran sus credenciales. No se puede deshacer.`)) return;
        await intentar(() => api('DELETE', '/v1/sesiones/' + id, undefined, { 'x-confirmar': 'borrar' }), '🗑️ Borrado');
    } else {
        if (!confirmar(`¿${a} ${id}?`)) return;
        await intentar(() => api('POST', `/v1/sesiones/${id}/${a}`, {}), '✅ Hecho');
    }
    pintar();
}
async function nuevoSubbot() {
    const n = window.prompt('Número del sub-bot con código de país (ej 573001234567):');
    if (!n) return;
    const r = await intentar(() => api('POST', '/v1/subbots', { numero: n.replace(/\D/g, '') }));
    if (r?.codigo) modal(tarjeta('Código de vinculación', h('div', { estilo: 'font:700 30px monospace;letter-spacing:4px;color:var(--lila);margin:10px 0' }, r.codigo),
        h('p', { clase: 'suave' }, 'WhatsApp → Dispositivos vinculados → Vincular con número de teléfono → escribe el código.'),
        h('button', { clase: 'btn', onclick: () => navigator.clipboard.writeText(r.codigo).then(() => aviso('📋 Copiado')) }, '📋 Copiar')));
    pintar();
}

async function editarBot(id) {
    const [cfg, gr] = await Promise.all([api('GET', `/v1/sesiones/${id}/config`), api('GET', `/v1/sesiones/${id}/grupos`)]);
    const m = modal(h('div'));
    const guardar = async (c) => { const n = await intentar(() => api('PATCH', `/v1/sesiones/${id}/config`, c), '✅ Guardado'); if (n) { Object.assign(cfg, n); dibujar(); } };
    let grupos = gr.items || [];
    function dibujar() {
        const nombre = h('input', { type: 'text', value: cfg.nombre || '', maxLength: 40 });
        const prefijo = h('input', { type: 'text', value: cfg.prefijo || '', maxLength: 3 });
        const hora = (v, cambiar) => h('select', { onchange: (e) => cambiar(+e.target.value) }, Array.from({ length: 24 }, (_, i) => h('option', { value: i, selected: i === v }, String(i).padStart(2, '0') + ':00')));
        const permitidos = new Set(cfg.gruposPermitidos || []);
        m.replaceChildren(h('div', { clase: 'tarjeta' },
            fila(h('h2', { clase: 'crece', estilo: 'margin:0' }, cfg.tipo === 'principal' ? '⭐ Bot principal' : '🤖 ' + id), h('button', { clase: 'btn borde', onclick: () => m.remove() }, 'Cerrar')),
            h('div', { clase: 'rejilla', estilo: 'margin-top:12px' },
                tarjeta('Modo (cómo camina)', MODOS.map(([v, t]) => h('label', { clase: 'fila', estilo: 'cursor:pointer' }, h('input', { type: 'radio', name: 'modo', checked: cfg.modo === v, onchange: () => guardar({ modo: v }) }), t)),
                    h('div', { clase: 'suave' }, 'Tú (Owner) siempre puedes usarlo.')),
                tarjeta('Nombre y prefijo', h('label', { clase: 'campo' }, h('span', {}, 'Nombre'), nombre), h('label', { clase: 'campo' }, h('span', {}, 'Prefijo propio (vacío = los generales)'), prefijo),
                    h('button', { clase: 'btn', onclick: () => guardar({ nombre: nombre.value, prefijo: prefijo.value.trim() }) }, 'Guardar')),
                tarjeta('Control avanzado',
                    fila(crece('🛡️ Solo admins del grupo'), interruptor(cfg.soloAdmins, (v) => guardar({ soloAdmins: v }))),
                    fila(crece('👀 Marcar mensajes como leídos'), interruptor(cfg.autoLeer, (v) => guardar({ autoLeer: v }))),
                    fila(crece('📵 Rechazar llamadas'), interruptor(cfg.antiLlamadas, (v) => guardar({ antiLlamadas: v })))),
                tarjeta('Horario (hora de Colombia)',
                    h('div', { estilo: 'font-weight:600;margin-bottom:8px' }, cfg.horaInicio === cfg.horaFin ? '🕒 Todo el día' : `🕒 De ${cfg.horaInicio}:00 a ${cfg.horaFin}:00`),
                    fila(crece('Desde'), hora(cfg.horaInicio, (v) => guardar({ horaInicio: v }))),
                    fila(crece('Hasta'), hora(cfg.horaFin, (v) => guardar({ horaFin: v }))),
                    h('div', { clase: 'suave' }, 'Iguales = todo el día.')),
                tarjeta('Comandos', h('div', { clase: 'suave' }, `${(cfg.comandosOff || []).length} apagados en este bot` + ((cfg.comandosOffGlobal || []).length ? ` · ${(cfg.comandosOffGlobal || []).length} prohibidos para todos los sub-bots` : '')),
                    h('button', { clase: 'btn', estilo: 'margin-top:10px', onclick: () => editarComandos(id, cfg, (l) => guardar({ comandosOff: l })) }, '📜 Elegir comandos')),
            ),
            h('div', { estilo: 'margin-top:14px' }, tarjeta(`Grupos de este bot (${grupos.length})`,
                fila(crece(permitidos.size ? `Responde solo en ${permitidos.size} grupo(s)` : 'Responde en todos sus grupos'),
                    h('button', { clase: 'btn borde', onclick: async () => { const r = await intentar(() => api('POST', `/v1/sesiones/${id}/grupos/sincronizar`, {}), null); if (r) { grupos = (await api('GET', `/v1/sesiones/${id}/grupos`)).items || []; aviso(`👥 ${r.grupos} grupos`); dibujar(); } } }, '↻ WhatsApp'),
                    permitidos.size ? h('button', { clase: 'btn borde', onclick: () => guardar({ gruposPermitidos: [] }) }, '✅ Todos') : null),
                grupos.length ? null : h('div', { clase: 'suave' }, 'Sin datos todavía. Toca ↻ WhatsApp (el bot debe estar conectado).'),
                grupos.map((g) => fila(
                    crece(g.nombre || g.jid, `👥 ${g.miembros} miembros`),
                    h('input', { type: 'checkbox', title: 'Responde aquí', checked: !permitidos.size || permitidos.has(g.jid), onchange: (e) => {
                        const base = permitidos.size ? new Set(permitidos) : new Set(grupos.map((x) => x.jid));
                        if (e.target.checked) base.add(g.jid); else base.delete(g.jid);
                        guardar({ gruposPermitidos: base.size === grupos.length ? [] : [...base] });
                    } }),
                    h('button', { clase: 'btn peligro', onclick: async () => {
                        if (!confirmar(`¿El bot sale de "${g.nombre}"?`)) return;
                        if (await intentar(() => api('POST', `/v1/sesiones/${id}/grupos/${enc(g.jid)}/salir`, {}, { 'x-confirmar': 'salir' }), '👋 Salió del grupo')) { grupos = grupos.filter((x) => x.jid !== g.jid); dibujar(); }
                    } }, 'Salir'))),
            )),
        ));
    }
    dibujar();
}

/** Elegir comandos apagados: de un bot (id) o para todos los sub-bots (id = null). */
async function editarComandos(id, cfg, guardarBot) {
    await cargarPlugins();
    const apagados = new Set(id ? cfg.comandosOff || [] : (await api('GET', '/v1/subbots/comandos')).comandosOff || []);
    const m = modal(h('div'));
    let buscar = '';
    function dibujar() {
        const porCat = {};
        for (const p of plugins) {
            if (p.permiso === 'owner') continue;
            if (buscar && !(p.nombre + ' ' + p.descripcion).toLowerCase().includes(buscar)) continue;
            (porCat[p.categoria || 'Otros'] ??= []).push(p);
        }
        const caja = h('input', { type: 'text', clase: 'buscar', placeholder: '🔎 Buscar comando', value: buscar, oninput: (e) => { buscar = e.target.value.toLowerCase().trim(); dibujar(); m.querySelector('.buscar')?.focus(); } });
        m.replaceChildren(h('div', { clase: 'tarjeta' },
            fila(h('h2', { clase: 'crece', estilo: 'margin:0' }, id ? '📜 Comandos de este bot' : '🚫 Prohibidos para todos los sub-bots'), h('button', { clase: 'btn borde', onclick: () => m.remove() }, 'Cancelar')),
            h('p', { clase: 'suave' }, id ? 'Apaga los que este bot no debe atender.' : 'NINGÚN sub-bot podrá usar los apagados. El principal no se afecta.'),
            caja,
            Object.keys(porCat).sort().map((cat) => h('div', {},
                fila(h('b', { clase: 'crece' }, cat),
                    h('button', { clase: 'btn borde', onclick: () => { porCat[cat].forEach((p) => apagados.delete(p.id)); dibujar(); } }, 'Todos ✅'),
                    h('button', { clase: 'btn borde', onclick: () => { porCat[cat].forEach((p) => apagados.add(p.id)); dibujar(); } }, 'Ninguno 🚫')),
                porCat[cat].map((p) => fila(crece('#' + p.nombre, p.descripcion), interruptor(!apagados.has(p.id), (v) => { if (v) apagados.delete(p.id); else apagados.add(p.id); }))))),
            h('button', { clase: 'btn', estilo: 'margin-top:14px;width:100%', onclick: async () => {
                if (id) guardarBot([...apagados]);
                else await intentar(() => api('PUT', '/v1/subbots/comandos', { comandosOff: [...apagados] }), '✅ Guardado');
                m.remove();
            } }, `💾 Guardar`),
        ));
    }
    dibujar();
}

const PROTECCION = [['links', '🔗 Anti links (todos)'], ['spam', '🌀 Anti spam'], ['imagenes', '🖼️ Anti imágenes'], ['videos', '🎬 Anti videos'], ['stickers', '🎭 Anti stickers'],
    ['audios', '🎙️ Anti audios'], ['documentos', '📄 Anti archivos'], ['contactos', '👤 Anti contactos'], ['expulsar', '🚪 Sacar a la 3.ª advertencia']];

async function vGrupos($main) {
    const r = await api('GET', '/v1/grupos?limite=200');
    let lista = r.items || [];
    let buscar = '';
    const cuerpo = h('div', { clase: 'rejilla' });
    const cambiar = (g, c) => intentar(() => api('PATCH', '/v1/grupos/' + enc(g.jid), c), '✅ Guardado');
    function dibujar() {
        cuerpo.replaceChildren(...lista.filter((g) => !buscar || (g.nombre || '').toLowerCase().includes(buscar)).map((g) => tarjeta(null,
            fila(crece(g.nombre || g.jid, `👥 ${g.miembros ?? 0} miembros`)),
            fila(crece('Bot encendido aquí'), interruptor(g.activo, (v) => cambiar(g, { activo: v }))),
            fila(crece('🤖 #code permitido'), interruptor(g.code, (v) => cambiar(g, { code: v }))),
            fila(crece('🔞 +18'), interruptor(g.mas18, (v) => cambiar(g, { mas18: v }))),
            h('details', {}, h('summary', { estilo: 'cursor:pointer;font-weight:600;padding:8px 0' }, '🛡️ Protección del grupo'),
                h('div', { clase: 'suave' }, 'Borra lo prohibido y manda una advertencia. No aplica a los admins. El bot debe ser admin del grupo.'),
                PROTECCION.map(([k, t]) => fila(crece(t), interruptor(g.proteccion?.[k], async (v) => { if (await cambiar(g, { proteccion: { [k]: v } })) g.proteccion = { ...g.proteccion, [k]: v }; })))),
            h('button', { clase: 'btn peligro', onclick: async () => {
                if (!confirmar(`¿El bot principal sale de "${g.nombre}"?`)) return;
                await intentar(() => api('POST', `/v1/grupos/${enc(g.jid)}/salir`, {}, { 'x-confirmar': 'salir' }), '👋 Salió');
                pintar();
            } }, 'Salir del grupo'))));
    }
    $main.replaceChildren(
        cabecera('Grupos', 'Grupos del bot principal'),
        h('div', { clase: 'acciones', estilo: 'margin-bottom:12px' },
            h('input', { type: 'text', placeholder: '🔎 Buscar grupo', estilo: 'max-width:320px', oninput: (e) => { buscar = e.target.value.toLowerCase().trim(); dibujar(); } }),
            h('button', { clase: 'btn', onclick: async () => { const x = await intentar(() => api('POST', '/v1/grupos/sincronizar', {})); if (x) { aviso(`👥 ${x.grupos} grupos traídos`); pintar(); } } }, '↻ Traer de WhatsApp')),
        cuerpo);
    dibujar();
}

async function vAjustes($main) {
    const r = await api('GET', '/v1/ajustes');
    // Tras guardar se vuelve a dibujar: si el servidor cambió el proveedor solo (por la clave o el modelo), se ve.
    const guardar = async (id, v) => { const x = await intentar(() => api('PATCH', '/v1/ajustes', { [id]: v }), '✅ Guardado'); if (x && id.startsWith('ia.')) pintar(); return x; };
    const campo = (a) => {
        if (a.tipo === 'bool') return fila(crece(a.titulo, a.ayuda), interruptor(a.valor, (v) => guardar(a.id, v)));
        let input;
        if (a.tipo === 'opcion') input = h('select', { onchange: (e) => guardar(a.id, e.target.value) }, a.opciones.map((o) => h('option', { value: o, selected: o === a.valor }, o)));
        else if (a.tipo === 'textoLargo') input = h('textarea', { value: a.valor ?? '', maxLength: a.largo || 2000 });
        else if (a.tipo === 'secreto' && a.largo > 1000) input = h('textarea', { value: '', maxLength: a.largo, placeholder: a.puesto ? '•••••• (ya puestas; pega otras para cambiarlas)' : 'Pega aquí el contenido de cookies.txt', autocomplete: 'off', spellcheck: false });
        else if (a.tipo === 'numero') input = h('input', { type: 'number', value: a.valor, min: a.min, max: a.max });
        else input = h('input', { type: a.tipo === 'secreto' ? 'password' : 'text', value: a.tipo === 'secreto' ? '' : a.valor ?? '', placeholder: a.tipo === 'secreto' ? (a.puesto ? '•••••• (ya puesta; escribe para cambiarla)' : 'Sin poner') : '', maxLength: a.largo || 200, autocomplete: 'off' });
        const boton = a.tipo === 'opcion' ? null : h('button', { clase: 'btn', estilo: 'margin-top:6px', onclick: () => guardar(a.id, a.tipo === 'numero' ? Number(input.value) : input.value) }, 'Guardar');
        const borrar = a.tipo === 'secreto' && a.puesto ? h('button', { clase: 'btn peligro', estilo: 'margin:6px 0 0 6px', onclick: async () => { if (confirmar('¿Borrar ' + a.titulo + '?') && await guardar(a.id, '')) pintar(); } }, 'Borrar') : null;
        return h('div', { clase: 'campo' }, h('span', { estilo: 'display:block;font-weight:600;margin-bottom:4px' }, a.titulo), input, boton, borrar, h('div', { clase: 'suave' }, a.ayuda));
    };
    const probar = () => {
        const salida = h('div', { clase: 'suave', estilo: 'margin-top:8px' }, '⏳ Probando…');
        boton.after(salida);
        api('POST', '/v1/ia/probar', {}).then((x) => {
            salida.replaceChildren(...(x.todas?.length ? x.todas : [{ proveedor: x.proveedor, modelo: x.modelo, ok: x.ok, detalle: x.error || x.respuesta }]).map((r, i) =>
                h('div', { estilo: `color:${r.ok ? 'var(--verde)' : 'var(--rojo)'};margin:3px 0` }, `${i + 1}. ${r.ok ? '✅' : '❌'} ${r.proveedor} · ${r.modelo || 'sin modelo'}: ${r.detalle}`)));
        }).catch((e) => { salida.textContent = '❌ ' + e.message; });
    };
    const boton = h('button', { clase: 'btn', estilo: 'margin-top:10px', onclick: probar }, '🧪 Probar IA');
    $main.replaceChildren(cabecera('Ajustes', 'Todo el bot, por secciones. Se aplica al instante.'),
        h('div', { clase: 'rejilla' }, r.secciones.map((sec) => tarjeta(sec, r.ajustes.filter((a) => a.seccion === sec).map(campo), sec.includes('Inteligencia') ? boton : null))));
}

async function vComandos($main) {
    plugins = await api('GET', '/v1/plugins');
    const porCat = {};
    for (const p of plugins) (porCat[p.categoria || 'Otros'] ??= []).push(p);
    let abierta = null;
    const cuerpo = h('div');
    function dibujar() {
        cuerpo.replaceChildren(...Object.keys(porCat).sort().map((cat) => {
            const l = porCat[cat];
            const activos = l.filter((p) => p.activo).length;
            return h('div', {},
                h('div', { clase: 'cat' + (abierta === cat ? ' abierta' : ''), onclick: () => { abierta = abierta === cat ? null : cat; dibujar(); } },
                    h('b', { clase: 'crece', estilo: 'flex:1' }, cat), h('span', { clase: 'pastilla', estilo: `color:${activos === l.length ? 'var(--verde)' : 'var(--ambar)'}` }, `${activos}/${l.length}`), abierta === cat ? '▲' : '▼'),
                abierta === cat ? h('div', { clase: 'tarjeta', estilo: 'margin:6px 0 12px' }, l.map((p) => fila(
                    crece('#' + p.nombre, `${p.descripcion || ''} · ${p.usos} usos · ${p.errores} errores · ${p.msPromedio} ms`),
                    interruptor(p.activo, async (v) => { if (await intentar(() => api('POST', '/v1/plugins/' + p.id, { activo: v }), v ? '✅ Encendido' : '⏸️ Apagado')) { p.activo = v; dibujar(); } })))) : null);
        }));
    }
    $main.replaceChildren(cabecera('Comandos', 'Apagar un comando lo apaga en TODOS los bots'), cuerpo);
    dibujar();
}

const dolares = (n) => (Number(n) >= Number.MAX_VALUE ? '$∞' : '$' + Math.floor(Number(n) || 0).toLocaleString('es-CO'));
async function vUsuarios($main) {
    let buscar = '';
    // Cantidad positiva = dar, negativa = quitar
    async function darDinero(destino, nombre) {
        const txt = prompt(`💵 Dinero para ${nombre}\nEscribe la cantidad (con - adelante para quitar, o "max" para infinito):`);
        const t = String(txt || '').trim().toLowerCase();
        const limpio = t.replace(/[.,$\s]/g, '');
        const cantidad = ['max', 'infinito', '∞'].includes(t) ? 'max' : /^-?\d+$/.test(limpio) && !/^-?0+$/.test(limpio) ? limpio : 0;
        if (!cantidad) return;
        const r = await intentar(() => api('POST', '/v1/usuarios/' + enc(destino) + '/dinero', { cantidad }));
        if (r) { aviso('💵 Listo. Saldo: ' + dolares(r.monedas)); await cargar(); }
    }
    const numero = h('input', { type: 'tel', placeholder: 'Número con código (57…)', estilo: 'max-width:240px' });
    const cuerpo = h('div', { clase: 'tarjeta' });
    const listaOwners = h('div', {});
    const nuevoOwner = h('input', { type: 'tel', placeholder: 'Número con código (57…)', estilo: 'max-width:240px' });
    async function ponerOwner(destino, nombre, si) {
        if (!confirmar(si ? `👑 ¿Hacer Owner a ${nombre}?\n\nTendrá control total del bot: apagar y borrar sub-bots, dinero infinito y todos los comandos.` : `¿Quitarle Owner a ${nombre}?`)) return;
        const r = await intentar(() => api(si ? 'PUT' : 'DELETE', '/v1/owners/' + enc(destino), undefined, { 'x-confirmar': si ? 'dar' : 'quitar' }), si ? '👑 Ya es Owner' : '✅ Ya no es Owner');
        if (!r) return;
        nuevoOwner.value = '';
        pintarOwners(r.items);
        await intentar(cargar);
    }
    function pintarOwners(items) {
        listaOwners.replaceChildren(...items.map((o) => fila(
            crece('👑 ' + (o.nombre || (o.numero ? '+' + o.numero : 'Sin nombre')), (o.numero ? '+' + o.numero : 'número oculto') + (o.fijo ? ' · principal' : o.activo ? '' : ' · bloqueado')),
            o.fijo ? null : h('button', { clase: 'btn peligro', onclick: () => ponerOwner(o.jid, o.nombre || o.numero || 'esta persona', false) }, 'Quitar'))));
    }
    let pedido = 0;
    async function cargar() {
        const mio = ++pedido;
        const r = await api('GET', '/v1/usuarios?limite=100' + (buscar ? '&buscar=' + enc(buscar) : ''));
        if (mio !== pedido) return; // ya se escribió otra búsqueda
        cuerpo.replaceChildren(...(r.items || []).map((u) => fila(
            crece(u.nombre || u.jid, `${u.jid} · ${u.rol || 'usuario'} · ${dolares(u.monedas)}`),
            u.rol === 'owner' ? null : h('button', { clase: 'btn borde', title: 'Hacer Owner', onclick: () => ponerOwner(u.jid, u.nombre || u.jid, true) }, '👑'),
            h('button', { clase: 'btn borde', title: 'Dar o quitar dinero', onclick: () => darDinero(u.jid, u.nombre || u.jid) }, '💵'),
            interruptor(u.activo !== 0 && u.activo !== false, (v) => intentar(() => api('PATCH', '/v1/usuarios/' + enc(u.jid), { activo: v }), v ? '✅ Activado' : '🚫 Bloqueado')))));
        if (!cuerpo.children.length) cuerpo.append(h('div', { clase: 'suave' }, 'Sin resultados.'));
    }
    let t;
    $main.replaceChildren(cabecera('Usuarios', 'Buscar, bloquear, dar dinero y elegir Owners'),
        tarjeta('👑 Owners del bot', listaOwners, fila(nuevoOwner, h('button', { clase: 'btn', onclick: () => {
            const n = nuevoOwner.value.replace(/\D/g, '');
            if (n.length >= 8) ponerOwner(n, '+' + n, true); else aviso('⚠️ Escribe el número con código de país');
        } }, 'Hacer Owner'))),
        tarjeta('💵 Dar dinero a cualquier número', fila(numero, h('button', { clase: 'btn', onclick: () => {
            const n = numero.value.replace(/\D/g, '');
            if (n.length >= 8) darDinero(n, '+' + n); else aviso('⚠️ Escribe el número con código de país');
        } }, 'Dar'))),
        h('input', { type: 'text', clase: 'buscar', placeholder: '🔎 Nombre o número', estilo: 'max-width:360px', oninput: (e) => { buscar = e.target.value.trim(); clearTimeout(t); t = setTimeout(() => intentar(cargar), 300); } }),
        cuerpo);
    await Promise.all([cargar(), api('GET', '/v1/owners').then((r) => pintarOwners(r.items))]);
}

async function vSeguridad($main) {
    const [disp, aud, inc, cop] = await Promise.all([api('GET', '/v1/dispositivos'), api('GET', '/v1/auditoria?limite=40'), api('GET', '/v1/incidentes?limite=30'), api('GET', '/v1/copias')]);
    const fecha = (ms) => new Date(ms).toLocaleString('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const items = (x) => Array.isArray(x) ? x : x.items || [];
    $main.replaceChildren(cabecera('Seguridad', 'Accesos, incidentes, copias y últimas acciones'),
        h('div', { clase: 'rejilla' },
            tarjeta('Dispositivos con acceso', items(disp).map((d) => fila(crece(d.nombre, d.revocado ? 'revocado' : 'usado ' + fecha(d.usado)),
                d.revocado ? null : h('button', { clase: 'btn peligro', onclick: async () => { if (confirmar('¿Quitar este dispositivo?')) { await intentar(() => api('DELETE', '/v1/dispositivos/' + d.id), '🔒 Quitado'); pintar(); } } }, 'Quitar'))),
                h('button', { clase: 'btn peligro', estilo: 'margin-top:10px', onclick: async () => { if (confirmar('¿Cerrar TODAS las sesiones? Todos (incluido este navegador) tendrán que entrar otra vez.')) { await intentar(() => api('POST', '/v1/sesion/revocar', {})); salir('Sesiones cerradas.'); } } }, '🔒 Cerrar TODAS las sesiones')),
            tarjeta('Copias de seguridad', items(cop).slice(0, 7).map((c) => h('div', { clase: 'suave' }, `${fecha(c.instante)} · ${Math.round((c.bytes || 0) / 1024)} KB`)),
                h('button', { clase: 'btn', estilo: 'margin-top:10px', onclick: async () => { aviso('💾 Haciendo copia…'); await intentar(() => api('POST', '/v1/copias', {}), '✅ Copia lista'); pintar(); } }, '💾 Hacer copia ahora')),
            tarjeta('Incidentes', items(inc).length ? items(inc).map((i) => h('div', { clase: 'suave', estilo: i.nivel === 'grave' ? 'color:var(--rojo)' : '' }, `${fecha(i.instante)} · ${i.tipo} · ${i.detalle}`)) : h('div', { clase: 'suave' }, 'Sin incidentes 🎉')),
            tarjeta('Últimas acciones', items(aud).map((a) => h('div', { clase: 'suave' }, `${fecha(a.instante)} · ${a.accion} ${a.objetivo || ''}`))),
        ));
}

// ---------- arranque ----------
if (token) iniciar(); else pintarEntrar();
