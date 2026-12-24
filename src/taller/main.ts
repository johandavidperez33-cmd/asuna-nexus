// Servicio "taller": la app para programar a Asuna con Claude. Va aparte del bot: si uno se cae, el otro sigue.

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { Adjuntos } from './adjuntos.ts';
import { Conversacion } from './claude.ts';
import { Codigo, registro } from './codigo.ts';
import { Equipo } from './equipo.ts';
import { Muestras } from './muestras.ts';
import { crearTaller } from './servidor.ts';

const ejecutar = promisify(execFile);
const env = process.env;
const datos = env.TALLER_DATOS ?? '/var/lib/asuna-taller';
const copia = env.TALLER_COPIA ?? '/opt/asuna-taller';
const base = env.TALLER_BASE ?? '/var/lib/asuna-nexus/nexus.db';
const vivo = env.TALLER_VIVO ?? '/opt/asuna-nexus';
const programa = [env.TALLER_CLAUDE ?? '/usr/local/bin/claude'];
const puerto = Number(env.TALLER_PUERTO ?? 8790);

const instrucciones = [
    'Hablas con el Owner por su app "Taller de Asuna", desde el celular. Respuestas cortas, en español sencillo.',
    'Trabaja como un ingeniero experto: busca la causa real, haz el cambio más pequeño que lo resuelva bien, pruébalo y di con honestidad qué no comprobaste.',
    `Trabajas en ${copia}, una copia aparte del bot; ahí editas sin pedir permiso. El bot en vivo es ${vivo} (servicio asuna-nexus) y corre en este mismo servidor.`,
    'Cada comando que cambia algo le sale al Owner con botones Aprobar y Rechazar. En "description" explica en español sencillo qué hace y qué riesgo tiene.',
    'Aunque estés en modo automático, pregunta antes de tocar el bot en vivo, reiniciarlo, borrar datos, subir a GitHub o publicar algo.',
    'Para instalar un cambio: pruebas en verde, copia de los datos, pasar el cambio al bot en vivo, reiniciar, comprobar http://127.0.0.1:8787/v1/listo y volver atrás si falla.',
    `La app con la que te habla el Owner también la puedes cambiar: está en ${copia}/android-taller (Kotlin y Compose). Prueba el cambio, mira cómo quedan las pantallas en app/build/pantallas y publícalo con android-taller/publicar.sh "qué cambió"; el teléfono se actualiza solo.`,
    'VISTAS PREVIAS. El Owner solo ve lo que escribes en el chat; no ve archivos, ni lo que sale de los comandos. Todo lo que se ve (menú, mensaje, banner, imagen, página o pantalla de la app) se lo muestras así:',
    '1) Mensaje de WhatsApp: un bloque ```whatsapp (sin título si ya va dentro de una opción) con el texto tal como lo manda el bot (*negrita*, _cursiva_, > cita) y, si lleva banner, ![banner](ruta) en la primera línea. El celular lo dibuja: no hagas una imagen.',
    '2) Imagen o pantalla de la app: ![qué es](ruta.png). 3) Página: ![qué es](ruta.html), un solo archivo con todo adentro, sin nada de internet. Las rutas son de la copia; lo temporal va en .muestras/.',
    'Para que elija o apruebe, pregunta con AskUserQuestion y pon cada vista completa en el campo preview de su opción (si es una sola, en la opción de aprobar). Lo que escribas en el chat justo antes de una pregunta no le llega: todo lo que necesite para contestar va en la pregunta, en las opciones y en preview. Si no hay nada que elegir, pon las vistas en tu mensaje final. No instales nada que se vea sin haberlo mostrado y sin su sí.',
    'Nunca muestres claves ni toques otros proyectos del servidor.',
].join('\n');

async function estadoBot(): Promise<Record<string, unknown>> {
    const { stdout } = await ejecutar('systemctl', ['show', 'asuna-nexus', '-p', 'ActiveState', '-p', 'MemoryCurrent'], { timeout: 5000 });
    const v = Object.fromEntries(stdout.trim().split('\n').map((l) => l.split('=', 2) as [string, string]));
    const listo = await fetch('http://127.0.0.1:8787/v1/listo', { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);
    let subbots: number | null = null, total: number | null = null;
    try {
        const db = new DatabaseSync(base, { readOnly: true });
        try {
            const f = db.prepare("SELECT count(*) total, coalesce(sum(estado = 'abierta'), 0) abiertas FROM sesiones WHERE tipo = 'subbot' AND activa = 1").get() as { total: number; abiertas: number };
            subbots = f.abiertas; total = f.total;
        } finally { db.close(); }
    } catch { /* sin dato: la app muestra "—" */ }
    return { encendido: v.ActiveState === 'active' && listo, memoriaMb: Math.round(Number(v.MemoryCurrent) / 1048576) || null, libreMb: Math.round(os.freemem() / 1048576), subbots, total };
}

// Serena está configurada para el bot en vivo; en el taller debe trabajar sobre la copia.
const serena = `${os.homedir()}/.local/bin/serena`;
const mcp = fs.existsSync(serena) ? { serena: { type: 'stdio', command: serena, args: ['start-mcp-server', '--context', 'ide-assistant', '--project', copia, '--enable-web-dashboard', 'false'] } } : undefined;

const adjuntos = new Adjuntos(`${datos}/adjuntos`);
const muestras = new Muestras(`${datos}/muestras`, copia, [vivo, adjuntos.carpeta, os.tmpdir()]);
const conversacion = new Conversacion({ programa, copia, datos, instrucciones, lectura: vivo, adjuntos: adjuntos.carpeta, mcp, mostrar: (t) => muestras.poner(t) });
const servidor = crearTaller({
    claveHash: env.TALLER_CLAVE_HASH ?? '', datos, conversacion, adjuntos, muestras, estadoBot, app: env.TALLER_APP ?? `${datos}/app`,
    equipo: new Equipo({ programa, copia }), codigo: new Codigo(copia, env.TALLER_RAMA ?? 'piloto-cliente'), registro: () => registro('asuna-nexus'),
});
servidor.listen(puerto, '127.0.0.1', () => console.log(`Taller listo en 127.0.0.1:${puerto}`));
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => { conversacion.cerrar(); servidor.close(() => process.exit(0)); servidor.closeAllConnections(); });
