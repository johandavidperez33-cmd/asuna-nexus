// Almacenamiento: SQLite (node:sqlite, incluido en Node) en modo WAL.
// Un solo archivo para los datos del bot. Las credenciales de cada sesión van en su propio archivo
// (lo maneja Baileys con useSqliteAuthState), para aislar sesiones y poder borrarlas una por una.

import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { leerProteccion } from '../messages/proteccion.ts';
import { cambiarIdentidad, fusionarJuego } from './fusion.ts';

/** Lo que se guarda por sub-bot y se va con él. */
const DATOS_DE_SESION = "'cliente', 'dispositivoCliente', 'cfgsesion', 'gruposbot', 'reenvioCliente', 'envioApp'";

// Migraciones versionadas: nunca se edita una ya publicada, solo se agregan nuevas al final.
const MIGRACIONES: string[] = [
    `CREATE TABLE usuarios (
        jid TEXT PRIMARY KEY,
        nombre TEXT NOT NULL DEFAULT '',
        rol TEXT NOT NULL DEFAULT 'usuario' CHECK (rol IN ('usuario','moderador','admin','owner')),
        activo INTEGER NOT NULL DEFAULT 1,
        monedas INTEGER NOT NULL DEFAULT 0 CHECK (monedas >= 0),
        mensajes INTEGER NOT NULL DEFAULT 0,
        creado INTEGER NOT NULL,
        visto INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX usuarios_visto ON usuarios(visto);
    CREATE TABLE sesiones (
        id TEXT PRIMARY KEY,
        tipo TEXT NOT NULL CHECK (tipo IN ('principal','subbot')),
        numero TEXT NOT NULL DEFAULT '',
        dueno TEXT NOT NULL DEFAULT '',
        activa INTEGER NOT NULL DEFAULT 1,
        estado TEXT NOT NULL DEFAULT 'nueva',
        ultimo_error TEXT NOT NULL DEFAULT '',
        reconexiones INTEGER NOT NULL DEFAULT 0,
        mensajes INTEGER NOT NULL DEFAULT 0,
        creada INTEGER NOT NULL,
        actualizada INTEGER NOT NULL
    ) STRICT;
    CREATE UNIQUE INDEX sesiones_numero ON sesiones(numero) WHERE numero <> '';
    CREATE TABLE arriendos (
        sesion TEXT PRIMARY KEY REFERENCES sesiones(id) ON DELETE CASCADE,
        nodo TEXT NOT NULL,
        vence INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE grupos (
        jid TEXT PRIMARY KEY,
        nombre TEXT NOT NULL DEFAULT '',
        activo INTEGER NOT NULL DEFAULT 1,
        ajustes TEXT NOT NULL DEFAULT '{}',
        actualizado INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE ajustes (
        clave TEXT PRIMARY KEY,
        valor TEXT NOT NULL
    ) STRICT;
    CREATE TABLE auditoria (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        instante INTEGER NOT NULL,
        actor TEXT NOT NULL,
        accion TEXT NOT NULL,
        objetivo TEXT NOT NULL DEFAULT '',
        detalle TEXT NOT NULL DEFAULT ''
    ) STRICT;
    CREATE INDEX auditoria_instante ON auditoria(instante);`,
    // v2: dispositivos (la app Android). Se guarda solo el SHA-256 del token de renovación.
    `CREATE TABLE dispositivos (
        id TEXT PRIMARY KEY,
        nombre TEXT NOT NULL,
        hash TEXT NOT NULL UNIQUE,
        creado INTEGER NOT NULL,
        usado INTEGER NOT NULL,
        vence INTEGER NOT NULL,
        revocado INTEGER NOT NULL DEFAULT 0
    ) STRICT;`,
    // v3: mensajes ya atendidos (para no repetir comandos tras un reinicio) e historial de incidentes.
    `CREATE TABLE procesados (clave TEXT PRIMARY KEY, instante INTEGER NOT NULL) STRICT, WITHOUT ROWID;
    CREATE INDEX procesados_instante ON procesados(instante);
    CREATE TABLE incidentes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        instante INTEGER NOT NULL,
        nivel TEXT NOT NULL CHECK (nivel IN ('info','aviso','grave')),
        tipo TEXT NOT NULL,
        detalle TEXT NOT NULL DEFAULT ''
    ) STRICT;
    CREATE INDEX incidentes_instante ON incidentes(instante);`,
    // v4: datos de los juegos (un registro JSON por usuario/grupo/tema) y actividad por grupo (sin contenido).
    `CREATE TABLE datos (ambito TEXT NOT NULL, clave TEXT NOT NULL, valor TEXT NOT NULL, actualizado INTEGER NOT NULL,
        PRIMARY KEY (ambito, clave)) STRICT, WITHOUT ROWID;
    CREATE TABLE actividad (
        grupo TEXT NOT NULL, jid TEXT NOT NULL,
        mensajes INTEGER NOT NULL DEFAULT 0, ultimo INTEGER NOT NULL DEFAULT 0,
        semana INTEGER NOT NULL DEFAULT 0, semana_id INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (grupo, jid)) STRICT, WITHOUT ROWID;`,
    // Dinero sin límite: monedas pasa de entero (máx. ~9 × 10^18) a REAL (hasta ~1,8 × 10^308)
    `CREATE TABLE usuarios_nueva (
        jid TEXT PRIMARY KEY,
        nombre TEXT NOT NULL DEFAULT '',
        rol TEXT NOT NULL DEFAULT 'usuario' CHECK (rol IN ('usuario','moderador','admin','owner')),
        activo INTEGER NOT NULL DEFAULT 1,
        monedas REAL NOT NULL DEFAULT 0 CHECK (monedas >= 0),
        mensajes INTEGER NOT NULL DEFAULT 0,
        creado INTEGER NOT NULL,
        visto INTEGER NOT NULL
    ) STRICT;
    INSERT INTO usuarios_nueva (jid, nombre, rol, activo, monedas, mensajes, creado, visto)
        SELECT jid, nombre, rol, activo, monedas, mensajes, creado, visto FROM usuarios;
    DROP TABLE usuarios;
    ALTER TABLE usuarios_nueva RENAME TO usuarios;
    CREATE INDEX usuarios_visto ON usuarios(visto);`,
    // v6: conservar subbots anteriores sin exigirles un registro nuevo.
    `CREATE TABLE subbots_previos (id TEXT PRIMARY KEY REFERENCES sesiones(id) ON DELETE CASCADE) STRICT;
    INSERT INTO subbots_previos SELECT id FROM sesiones WHERE tipo='subbot';
    CREATE TRIGGER limpiar_cliente AFTER DELETE ON sesiones BEGIN
        DELETE FROM datos WHERE ambito='cliente' AND clave=OLD.id;
    END;`,
    // v7: varios procesos (nodos) con la misma base. Un solo latido por nodo renueva todos sus arriendos.
    `CREATE TABLE nodos (
        id TEXT PRIMARY KEY, rol TEXT NOT NULL, vence INTEGER NOT NULL,
        sesiones INTEGER NOT NULL DEFAULT 0, maximo INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE ordenes (
        id INTEGER PRIMARY KEY AUTOINCREMENT, nodo TEXT NOT NULL, sesion TEXT NOT NULL,
        accion TEXT NOT NULL, detalle TEXT NOT NULL DEFAULT '', actor TEXT NOT NULL, instante INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX ordenes_nodo ON ordenes(nodo, id);
    CREATE INDEX arriendos_nodo ON arriendos(nodo);
    CREATE INDEX sesiones_dueno ON sesiones(dueno);
    CREATE INDEX clientes_pendientes ON datos(clave) WHERE ambito = 'cliente' AND json_extract(valor, '$.fase') = 'pendiente';`,
    // v8: una sola cuenta por persona. Qué número real hay detrás de cada número oculto (LID).
    `CREATE TABLE identidades (lid TEXT PRIMARY KEY, pn TEXT NOT NULL) STRICT, WITHOUT ROWID;
    CREATE INDEX usuarios_ocultos ON usuarios(jid) WHERE substr(jid, -4) = '@lid';
    CREATE INDEX juego_ocultos ON datos(clave) WHERE ambito = 'u' AND substr(clave, -4) = '@lid';
    CREATE INDEX actividad_jid ON actividad(jid);
    -- Quien solo recibió un premio o un regalo no ha usado el bot (WhatsApp siempre manda el nombre de quien escribe).
    UPDATE usuarios SET mensajes = 0 WHERE nombre = '';
    -- Última vez que el sub-bot estuvo activo (conectado y activado). Los que ya existen empiezan a contar hoy.
    ALTER TABLE sesiones ADD COLUMN viva INTEGER NOT NULL DEFAULT 0;
    UPDATE sesiones SET viva = CAST(unixepoch() AS INTEGER) * 1000;`,
];

export interface Dispositivo {
    id: string;
    nombre: string;
    creado: number;
    usado: number;
    vence: number;
    revocado: number;
}

export interface Usuario {
    jid: string;
    nombre: string;
    rol: 'usuario' | 'moderador' | 'admin' | 'owner';
    activo: number;
    monedas: number;
    mensajes: number;
    creado: number;
    visto: number;
}

export interface Sesion {
    id: string;
    tipo: 'principal' | 'subbot';
    numero: string;
    dueno: string;
    activa: number;
    estado: string;
    ultimo_error: string;
    reconexiones: number;
    mensajes: number;
    creada: number;
    actualizada: number;
    viva: number;
}

export interface Pagina<T> {
    items: T[];
    /** Cursor para pedir la página siguiente; null si no hay más. */
    siguiente: string | null;
}

const enc = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const dec = (s: string) => Buffer.from(s, 'base64url').toString('utf8');

export class Almacen {
    readonly db: DatabaseSync;
    readonly dirSesiones: string;

    constructor(dirDatos: string) {
        fs.mkdirSync(dirDatos, { recursive: true, mode: 0o700 });
        this.dirSesiones = path.join(dirDatos, 'sesiones');
        fs.mkdirSync(this.dirSesiones, { recursive: true, mode: 0o700 });
        this.db = new DatabaseSync(path.join(dirDatos, 'nexus.db'));
        this.db.exec(`PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA foreign_keys = ON;
            PRAGMA busy_timeout = 5000;
            PRAGMA cache_size = -8000;
            PRAGMA temp_store = MEMORY;
            PRAGMA journal_size_limit = 67108864;`);
        // Preparar una consulta cuesta más que ejecutarla: cada texto SQL se prepara una sola vez.
        const preparar = this.db.prepare.bind(this.db);
        const listas = new Map<string, StatementSync>();
        this.db.prepare = (sql: string) => {
            let st = listas.get(sql);
            if (!st) {
                if (listas.size >= 500) listas.delete(listas.keys().next().value!);
                listas.set(sql, st = preparar(sql));
            }
            return st;
        };
        this.#migrar();
    }

    #migrar(): void {
        const fila = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
        for (let v = fila.user_version; v < MIGRACIONES.length; v++) {
            this.transaccion(() => {
                this.db.exec(MIGRACIONES[v]!);
                this.db.exec(`PRAGMA user_version = ${v + 1}`);
            });
        }
    }

    get version(): number {
        return (this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    }

    #oyentesDato = new Map<string, (clave: string | null) => void>();
    /** Avisa cuando este proceso cambia un dato del ámbito (null = pudo cambiar cualquiera). */
    alCambiarDato(ambito: string, fn: (clave: string | null) => void): void { this.#oyentesDato.set(ambito, fn); }

    transaccion<T>(fn: () => T): T {
        this.db.exec('BEGIN IMMEDIATE');
        try {
            const r = fn();
            this.db.exec('COMMIT');
            return r;
        } catch (e) {
            // Si SQLite ya deshizo la transacción, ROLLBACK falla: no debe tapar el error de verdad.
            try { this.db.exec('ROLLBACK'); } catch { /* ya deshecha */ }
            for (const f of this.#oyentesDato.values()) f(null);
            throw e;
        }
    }

    cerrar(): void {
        this.db.close();
    }

    // ── Ajustes ──────────────────────────────────────────────
    ajuste<T>(clave: string, porDefecto: T): T {
        const f = this.db.prepare('SELECT valor FROM ajustes WHERE clave = ?').get(clave) as { valor: string } | undefined;
        if (!f) return porDefecto;
        try { return JSON.parse(f.valor) as T; } catch { return porDefecto; }
    }

    guardarAjuste(clave: string, valor: unknown): void {
        this.db.prepare('INSERT INTO ajustes(clave, valor) VALUES(?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor')
            .run(clave, JSON.stringify(valor));
    }

    // ── Usuarios ─────────────────────────────────────────────
    /** Registra que el usuario escribió (lo crea si no existe). Una sola sentencia. */
    /** Le abre cuenta a alguien que recibe dinero sin haber usado el bot: no cuenta como usuario hasta que lo use. */
    asegurarUsuario(jid: string): void {
        const t = Date.now();
        this.db.prepare('INSERT OR IGNORE INTO usuarios(jid, nombre, creado, visto, mensajes) VALUES(?, ?, ?, ?, 0)').run(this.persona(jid), '', t, t);
    }

    /** Alguien usó un comando. */
    tocarUsuario(jid: string, nombre: string): void {
        const t = Date.now();
        this.db.prepare(`INSERT INTO usuarios(jid, nombre, creado, visto, mensajes) VALUES(?, ?, ?, ?, 1)
            ON CONFLICT(jid) DO UPDATE SET visto = excluded.visto, mensajes = mensajes + 1,
            nombre = CASE WHEN excluded.nombre <> '' THEN excluded.nombre ELSE nombre END`)
            .run(this.persona(jid), nombre.slice(0, 60), t, t);
    }

    /** La cuenta de esa persona: su número real si ya se conoce; si no, el mismo identificador. */
    persona(jid: string): string {
        if (!jid.endsWith('@lid')) return jid;
        const lid = jid.replace(/:\d+@/, '@');
        return (this.db.prepare('SELECT pn FROM identidades WHERE lid = ?').get(lid) as { pn: string } | undefined)?.pn ?? lid;
    }

    /** Lo mismo dentro de una clave guardada ("123@lid" o "123@lid|456@s.whatsapp.net"). */
    #clave(clave: string): string {
        return clave.includes('@lid') ? clave.split('|').map((p) => this.persona(p)).join('|') : clave;
    }

    /** Cuentas que siguen con número oculto (para buscarles el real). */
    ocultos(limite = 1_000): string[] {
        return (this.db.prepare(`SELECT jid FROM usuarios WHERE substr(jid, -4) = '@lid'
            UNION SELECT clave FROM datos WHERE ambito = 'u' AND substr(clave, -4) = '@lid' LIMIT ?`).all(limite) as { jid: string }[]).map((f) => f.jid);
    }

    /**
     * Recuerda de quién es cada LID y une sus dos cuentas en la del número real: dinero, banco, inventario,
     * colecciones, actividad, pareja, clan… Todo o nada. Repetirlo no cambia nada.
     */
    unirIdentidades(parejas: [lid: string, pn: string][]): number {
        const nuevas = parejas.filter(([lid, pn]) => lid.endsWith('@lid') && pn.endsWith('@s.whatsapp.net')
            && (this.db.prepare('SELECT pn FROM identidades WHERE lid = ?').get(lid) as { pn: string } | undefined)?.pn !== pn);
        if (!nuevas.length) return 0;
        let unidas = 0;
        this.transaccion(() => {
            for (const [lid, pn] of nuevas) {
                if (this.#unir(lid, pn)) unidas++;
                this.db.prepare('INSERT INTO identidades(lid, pn) VALUES(?, ?) ON CONFLICT(lid) DO UPDATE SET pn = excluded.pn').run(lid, pn);
            }
        });
        return unidas;
    }

    #unir(lid: string, pn: string): boolean {
        const fila = (j: string) => this.db.prepare('SELECT * FROM usuarios WHERE jid = ?').get(j) as Usuario | undefined;
        const crudo = (ambito: string, clave: string) => (this.db.prepare('SELECT valor FROM datos WHERE ambito = ? AND clave = ?').get(ambito, clave) as { valor: string } | undefined)?.valor;
        const poner = (ambito: string, clave: string, valor: unknown) => {
            this.db.prepare(`INSERT INTO datos(ambito, clave, valor, actualizado) VALUES(?, ?, ?, ?)
                ON CONFLICT(ambito, clave) DO UPDATE SET valor = excluded.valor, actualizado = excluded.actualizado`).run(ambito, clave, JSON.stringify(valor), Date.now());
        };
        const quitar = (ambito: string, clave: string) => { this.db.prepare('DELETE FROM datos WHERE ambito = ? AND clave = ?').run(ambito, clave); };

        const a = fila(lid), b = fila(pn);
        if (a && !b) this.db.prepare('UPDATE usuarios SET jid = ? WHERE jid = ?').run(pn, lid);
        else if (a && b) {
            const rango = ['usuario', 'moderador', 'admin', 'owner'];
            this.db.prepare(`UPDATE usuarios SET monedas = CAST(? AS REAL), mensajes = ?, creado = ?, visto = ?, nombre = ?, activo = ?, rol = ? WHERE jid = ?`).run(
                String(Math.min(a.monedas + b.monedas, Number.MAX_VALUE)), a.mensajes + b.mensajes, Math.min(a.creado, b.creado), Math.max(a.visto, b.visto),
                (a.visto > b.visto ? a.nombre || b.nombre : b.nombre || a.nombre), a.activo && b.activo ? 1 : 0,
                rango[Math.max(rango.indexOf(a.rol), rango.indexOf(b.rol))]!, pn);
            this.db.prepare('DELETE FROM usuarios WHERE jid = ?').run(lid);
            this.auditar('sistema', 'usuario.unir', pn, `$${a.monedas} + $${b.monedas}`);
        }
        const juego = crudo('u', lid);
        if (juego !== undefined) {
            const real = crudo('u', pn);
            poner('u', pn, real === undefined ? JSON.parse(juego) : fusionarJuego(JSON.parse(juego), JSON.parse(real)));
            quitar('u', lid);
        }
        // Menciones de esa persona en lo demás. Los datos de otros jugadores solo se miran si ella usó el bot.
        const conocido = !!a || juego !== undefined;
        const ambitos = conocido ? ['advertencias', 'temporada', 'u', 'pareja', 'clan', 'clanes', 'mercado', 'codigos', 'polla', 'wordle', 'mayor18', 'sr', 'packNombre', 'equipo'] : this.db.prepare('SELECT 1 FROM actividad WHERE jid = ?').get(lid) ? ['advertencias', 'temporada'] : ['advertencias'];
        for (const ambito of ambitos) {
            const filas = this.db.prepare('SELECT clave, valor FROM datos WHERE ambito = ? AND (instr(valor, ?) OR instr(clave, ?))').all(ambito, lid, lid) as { clave: string; valor: string }[];
            for (const f of filas) {
                let clave = String(cambiarIdentidad(f.clave, lid, pn));
                if (ambito === 'pareja') clave = clave.split('|').sort().join('|');
                const valor = cambiarIdentidad(JSON.parse(f.valor), lid, pn);
                if (clave === f.clave) { poner(ambito, clave, valor); continue; }
                const previo = crudo(ambito, clave);
                if (previo === undefined) poner(ambito, clave, valor);
                else if (ambito === 'pareja') { const p = JSON.parse(previo) as { banco: number }; poner(ambito, clave, { ...(valor as object), ...p, banco: p.banco + (valor as { banco: number }).banco }); }
                quitar(ambito, f.clave);
            }
        }
        this.db.prepare(`INSERT INTO actividad(grupo, jid, mensajes, ultimo, semana, semana_id) SELECT grupo, ?, mensajes, ultimo, semana, semana_id FROM actividad WHERE jid = ?
            ON CONFLICT(grupo, jid) DO UPDATE SET mensajes = mensajes + excluded.mensajes, ultimo = MAX(ultimo, excluded.ultimo),
            semana = CASE WHEN semana_id = excluded.semana_id THEN semana + excluded.semana WHEN semana_id > excluded.semana_id THEN semana ELSE excluded.semana END,
            semana_id = MAX(semana_id, excluded.semana_id)`).run(pn, lid);
        this.db.prepare('DELETE FROM actividad WHERE jid = ?').run(lid);
        return conocido;
    }

    /** Owners elegidos en la app. */
    ownersElegidos(): Usuario[] {
        return this.db.prepare("SELECT * FROM usuarios WHERE rol = 'owner' ORDER BY nombre, jid").all() as unknown as Usuario[];
    }

    usuario(jid: string): Usuario | undefined {
        return this.db.prepare('SELECT * FROM usuarios WHERE jid = ?').get(this.persona(jid)) as Usuario | undefined;
    }

    /** Pone el saldo exacto (solo el Owner desde la app, p. ej. para quitarle el infinito a alguien). */
    fijarMonedas(jid: string, monedas: number): void {
        // Se pasa como texto y SQLite lo convierte: así caben números gigantes (un entero normal se desborda)
        this.db.prepare('UPDATE usuarios SET monedas = CAST(? AS REAL) WHERE jid = ?').run(String(Math.max(0, Math.min(Math.floor(monedas), Number.MAX_VALUE))), this.persona(jid));
    }

    /** Suma (o resta, si es negativo) monedas sin dejar el saldo bajo cero. Devuelve el saldo o null si no alcanza. */
    sumarMonedas(jid: string, cantidad: number): number | null {
        if (!Number.isInteger(cantidad)) throw new RangeError('cantidad inválida'); // enteros gigantes también (hasta ~10^308)
        // Tope: el número más grande que se maneja sin errores (9.007.199.254.740.991). Nunca se pasa ni se vuelve raro.
        // Saldo en el tope = dinero INFINITO: nunca baja ni sube (gastar o perder no le quita nada).
        const tope = Number.MAX_VALUE;
        // Números como texto + CAST: así caben cantidades gigantes (hasta ~10^308) sin desbordar
        const f = this.db.prepare(`UPDATE usuarios SET monedas = CASE WHEN monedas >= CAST(?1 AS REAL) THEN CAST(?1 AS REAL)
                ELSE MIN(monedas + CAST(?2 AS REAL), CAST(?1 AS REAL)) END
            WHERE jid = ?3 AND (monedas >= CAST(?1 AS REAL) OR monedas + CAST(?2 AS REAL) >= 0) RETURNING monedas`)
            .get(String(tope), String(cantidad), this.persona(jid)) as { monedas: number } | undefined;
        return f ? f.monedas : null;
    }

    actualizarUsuario(jid: string, cambios: { rol?: Usuario['rol']; activo?: boolean }): boolean {
        const sets: string[] = [];
        const vals: SQLInputValue[] = [];
        if (cambios.rol) { sets.push('rol = ?'); vals.push(cambios.rol); }
        if (cambios.activo !== undefined) { sets.push('activo = ?'); vals.push(cambios.activo ? 1 : 0); }
        if (!sets.length) return false;
        const r = this.db.prepare(`UPDATE usuarios SET ${sets.join(', ')} WHERE jid = ?`).run(...vals, this.persona(jid));
        return Number(r.changes) > 0;
    }

    contarUsuarios(desdeVisto = 0): number {
        return (this.db.prepare('SELECT COUNT(*) AS n FROM usuarios WHERE visto >= ? AND mensajes > 0').get(desdeVisto) as { n: number }).n;
    }

    /** Paginación por cursor (clave jid): no carga toda la tabla. */
    /** Sin búsqueda, solo quienes usan el bot (y Owners o bloqueados). Buscando aparecen todos. */
    listarUsuarios(o: { cursor?: string | null; limite?: number; buscar?: string }): Pagina<Usuario> {
        const limite = Math.min(200, Math.max(1, o.limite ?? 50));
        const desde = o.cursor ? dec(o.cursor) : '';
        const patron = o.buscar ? `%${o.buscar.replace(/[%_\\]/g, (c) => '\\' + c)}%` : '%';
        const solo = o.buscar ? '' : "AND (mensajes > 0 OR rol <> 'usuario' OR activo = 0)";
        const filas = this.db.prepare(`SELECT * FROM usuarios WHERE jid > ? ${solo} AND (jid LIKE ? ESCAPE '\\' OR nombre LIKE ? ESCAPE '\\')
            ORDER BY jid LIMIT ?`).all(desde, patron, patron, limite + 1) as unknown as Usuario[];
        const hayMas = filas.length > limite;
        if (hayMas) filas.pop();
        return { items: filas, siguiente: hayMas ? enc(filas[filas.length - 1]!.jid) : null };
    }

    // ── Sesiones ─────────────────────────────────────────────
    crearSesion(s: { id: string; tipo: Sesion['tipo']; numero: string; dueno: string }): Sesion {
        const t = Date.now();
        this.db.prepare(`INSERT INTO sesiones(id, tipo, numero, dueno, creada, actualizada, viva) VALUES(?, ?, ?, ?, ?, ?, ?)`)
            .run(s.id, s.tipo, s.numero, s.dueno, t, t, t);
        return this.sesion(s.id)!;
    }

    sesion(id: string): Sesion | undefined {
        return this.db.prepare('SELECT * FROM sesiones WHERE id = ?').get(id) as Sesion | undefined;
    }

    sesionPorNumero(numero: string): Sesion | undefined {
        return this.db.prepare('SELECT * FROM sesiones WHERE numero = ?').get(numero) as Sesion | undefined;
    }

    /**
     * El número tal como quedó guardado en la sesión, aunque la app lo mande con otro formato de país.
     * México usa el "1" de celular (52 ↔ 521) y Argentina el "9" (54 ↔ 549): si el formato no calza,
     * se prueba la variante para encontrar la misma cuenta. Si no hay sesión, devuelve el número igual.
     */
    numeroCanonico(numero: string): string {
        if (this.sesionPorNumero(numero)) return numero;
        const v: string[] = [];
        if (numero.startsWith('521') && numero.length === 13) v.push('52' + numero.slice(3));
        else if (numero.startsWith('52') && numero.length === 12) v.push('521' + numero.slice(2));
        if (numero.startsWith('549') && numero.length >= 12) v.push('54' + numero.slice(3));
        else if (numero.startsWith('54') && numero[2] !== '9' && numero.length >= 11) v.push('549' + numero.slice(2));
        for (const cand of v) if (this.sesionPorNumero(cand)) return cand;
        return numero;
    }

    sesionesActivas(): Sesion[] {
        return this.db.prepare('SELECT * FROM sesiones WHERE activa = 1 ORDER BY tipo = \'principal\' DESC, creada').all() as unknown as Sesion[];
    }

    idsSubbotsActivos(): string[] {
        return (this.db.prepare("SELECT id FROM sesiones WHERE activa = 1 AND tipo = 'subbot'").all() as { id: string }[]).map((f) => f.id);
    }

    /** Sub-bots de una persona: por su número o por quien los creó (JID telefónico o LID). */
    subbotsDe(numeros: string[]): Sesion[] {
        const st = this.db.prepare(`SELECT * FROM sesiones WHERE tipo = 'subbot' AND (numero = ? OR dueno IN (?, ?, ?) OR (dueno > ? AND dueno < ?)) LIMIT 200`);
        const r = new Map<string, Sesion>();
        for (const n of numeros) if (n) for (const s of st.all(n, n, n + '@s.whatsapp.net', n + '@lid', n + ':', n + ';') as unknown as Sesion[]) r.set(s.id, s);
        return [...r.values()];
    }

    /** Cuentas pendientes a las que ya les toca un envío (APK o aviso web). Índice parcial: no recorre todas las sesiones. */
    clientesPorAvisar(conApk: boolean, limite = 50): string[] {
        const t = Date.now(), v = (r: string) => `coalesce(json_extract(valor, '$.${r}'), 0)`;
        return (this.db.prepare(`SELECT clave FROM datos INDEXED BY clientes_pendientes WHERE ambito = 'cliente' AND json_extract(valor, '$.fase') = 'pendiente'
            AND ${v('entrega.lista')} = 0
            AND ((? = 1 AND ${v('entrega.veces')} < 3 AND ${v('entrega.siguiente')} <= ?)
                OR (${v('avisoWeb.lista')} = 0 AND ${v('avisoWeb.veces')} < 3 AND ${v('avisoWeb.siguiente')} <= ?))
            AND EXISTS (SELECT 1 FROM sesiones s WHERE s.id = clave AND s.activa = 1) LIMIT ?`)
            .all(conApk ? 1 : 0, t, t, limite) as { clave: string }[]).map((f) => f.clave);
    }

    actualizarSesion(id: string, c: { estado?: string; ultimo_error?: string; activa?: boolean; sumarReconexion?: boolean | number; sumarMensajes?: number }): void {
        const sets = ['actualizada = ?'];
        const vals: SQLInputValue[] = [Date.now()];
        if (c.estado !== undefined) { sets.push('estado = ?'); vals.push(c.estado); }
        if (c.ultimo_error !== undefined) { sets.push('ultimo_error = ?'); vals.push(c.ultimo_error.slice(0, 300)); }
        if (c.activa !== undefined) { sets.push('activa = ?'); vals.push(c.activa ? 1 : 0); }
        if (c.sumarReconexion) { sets.push('reconexiones = reconexiones + ?'); vals.push(Number(c.sumarReconexion)); }
        if (c.sumarMensajes) { sets.push('mensajes = mensajes + ?'); vals.push(c.sumarMensajes); }
        this.db.prepare(`UPDATE sesiones SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
    }

    borrarSesion(id: string): void {
        this.transaccion(() => {
            this.db.prepare('DELETE FROM sesiones WHERE id = ?').run(id);
            this.db.prepare(`DELETE FROM datos WHERE ambito IN (${DATOS_DE_SESION}) AND clave = ?`).run(id);
            this.db.prepare(`UPDATE datos SET valor = (SELECT json_group_array(value) FROM json_each(datos.valor) WHERE value <> ?1)
                WHERE ambito = 'suboff' AND instr(valor, ?1)`).run(id);
        });
        this.#oyentesDato.get('cliente')?.(id);
        this.#oyentesDato.get('cfgsesion')?.(id);
    }

    /**
     * Anota qué sub-bots están activos (conectados y activados) y devuelve los que llevan `dias` sin estarlo.
     * El tiempo con el servidor apagado o el bot principal desconectado no cuenta: nadie pierde su sub-bot por eso.
     */
    subbotsInactivos(dias: number, ahora = Date.now()): string[] {
        return this.transaccion(() => {
            const antes = this.ajuste<number>('inactividad.marca', ahora);
            const hueco = ahora - antes;
            if (hueco > 0 && (hueco > 30 * 60_000 || this.sesion('principal')?.estado !== 'abierta')) {
                this.db.prepare("UPDATE sesiones SET viva = viva + ? WHERE tipo = 'subbot'").run(hueco);
            }
            this.guardarAjuste('inactividad.marca', ahora);
            this.db.prepare(`UPDATE sesiones SET viva = ? WHERE tipo = 'subbot' AND activa = 1 AND estado = 'abierta'
                AND COALESCE((SELECT json_extract(valor, '$.fase') FROM datos WHERE ambito = 'cliente' AND clave = sesiones.id), 'activa') = 'activa'`).run(ahora);
            if (!(dias > 0)) return [];
            return (this.db.prepare("SELECT id FROM sesiones WHERE tipo = 'subbot' AND viva < ? LIMIT 200").all(ahora - dias * 86_400_000) as { id: string }[]).map((f) => f.id);
        });
    }

    /** Sub-bots que su dueño desvinculó desde WhatsApp. */
    desvinculados(): string[] {
        return (this.db.prepare("SELECT id FROM sesiones WHERE tipo = 'subbot' AND estado = 'cerrada_sesion' LIMIT 1000").all() as { id: string }[]).map((f) => f.id);
    }

    /** Datos de sub-bots que ya no existen. */
    limpiarDatosHuerfanos(): number {
        return Number(this.db.prepare(`DELETE FROM datos WHERE ambito IN (${DATOS_DE_SESION}) AND clave GLOB 'sb-*'
            AND NOT EXISTS (SELECT 1 FROM sesiones WHERE id = datos.clave)`).run().changes);
    }

    contarSesiones(): { tipo: string; estado: string; n: number }[] {
        return this.db.prepare('SELECT tipo, estado, COUNT(*) AS n FROM sesiones GROUP BY tipo, estado').all() as unknown as { tipo: string; estado: string; n: number }[];
    }

    listarSesiones(o: { cursor?: string | null; limite?: number; estado?: string; tipo?: string }): Pagina<Sesion> {
        const limite = Math.min(200, Math.max(1, o.limite ?? 50));
        const desde = o.cursor ? dec(o.cursor) : '';
        const filas = this.db.prepare(`SELECT * FROM sesiones WHERE id > ? AND (? = '' OR estado = ?) AND (? = '' OR tipo = ?)
            ORDER BY id LIMIT ?`).all(desde, o.estado ?? '', o.estado ?? '', o.tipo ?? '', o.tipo ?? '', limite + 1) as unknown as Sesion[];
        const hayMas = filas.length > limite;
        if (hayMas) filas.pop();
        return { items: filas, siguiente: hayMas ? enc(filas[filas.length - 1]!.id) : null };
    }

    // ── Arriendos: cada sesión tiene UN solo dueño activo (un nodo/servidor) ─────
    /**
     * Intenta quedarse con la sesión hasta `vence`. Funciona si nadie la tiene, si ya era de este nodo
     * o si el arriendo del otro nodo venció. Atómico (una sola sentencia).
     */
    tomarArriendo(sesion: string, nodo: string, duracionMs: number): boolean {
        const t = Date.now();
        const r = this.db.prepare(`INSERT INTO arriendos(sesion, nodo, vence) VALUES(?, ?, ?)
            ON CONFLICT(sesion) DO UPDATE SET nodo = excluded.nodo, vence = excluded.vence
            WHERE arriendos.nodo = excluded.nodo OR (arriendos.vence < ?
                AND NOT EXISTS (SELECT 1 FROM nodos n WHERE n.id = arriendos.nodo AND n.vence >= ?))`).run(sesion, nodo, t + duracionMs, t, t);
        return Number(r.changes) > 0;
    }

    /** Un arriendo vale mientras lata su nodo: esta única fila renueva los de miles de sesiones. */
    latido(nodo: string, rol: string, duracionMs: number, sesiones: number, maximo: number): void {
        this.db.prepare(`INSERT INTO nodos(id, rol, vence, sesiones, maximo) VALUES(?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET
            rol = excluded.rol, vence = excluded.vence, sesiones = excluded.sesiones, maximo = excluded.maximo`)
            .run(nodo, rol, Date.now() + duracionMs, sesiones, maximo);
    }

    nodos(): { id: string; rol: string; vence: number; sesiones: number; maximo: number; vivo: boolean }[] {
        const t = Date.now();
        return (this.db.prepare('SELECT * FROM nodos ORDER BY id LIMIT 1000').all() as unknown as { id: string; rol: string; vence: number; sesiones: number; maximo: number }[])
            .map((n) => ({ ...n, vivo: n.vence >= t }));
    }

    /** ¿Hay algún nodo que dejó de latir con sesiones a su nombre? De paso borra los que ya no tienen ninguna. */
    hayNodoCaido(): boolean {
        const t = Date.now();
        const caidos = this.db.prepare('SELECT id FROM nodos WHERE vence < ?').all(t) as { id: string }[];
        let hay = false;
        for (const { id } of caidos) {
            if (this.contarArriendos(id)) hay = true;
            else this.db.prepare('DELETE FROM nodos WHERE id = ? AND vence < ?').run(id, t);
        }
        return hay;
    }

    contarArriendos(nodo: string): number {
        return (this.db.prepare('SELECT COUNT(*) AS n FROM arriendos WHERE nodo = ?').get(nodo) as { n: number }).n;
    }

    arriendosDe(nodo: string): string[] {
        return (this.db.prepare('SELECT sesion FROM arriendos WHERE nodo = ?').all(nodo) as { sesion: string }[]).map((f) => f.sesion);
    }

    /** Nodo vivo que maneja la sesión ahora mismo (null = ninguno). */
    nodoDe(sesion: string): string | null {
        const t = Date.now();
        const f = this.db.prepare(`SELECT a.nodo FROM arriendos a LEFT JOIN nodos n ON n.id = a.nodo
            WHERE a.sesion = ? AND (a.vence >= ? OR n.vence >= ?)`).get(sesion, t, t) as { nodo: string } | undefined;
        return f?.nodo ?? null;
    }

    /**
     * Toma de una vez hasta `limite` sesiones sin nodo vivo (el principal primero) y devuelve sus ids.
     * `inicial`: también las detenidas o a medio vincular, como al encender el servidor.
     */
    reclamarSesiones(nodo: string, duracionMs: number, limite: number, o: { inicial: boolean; principal: boolean }): string[] {
        const t = Date.now();
        const estados = o.inicial ? "NOT (s.tipo = 'subbot' AND s.estado = 'cerrada_sesion')"
            : "s.estado IN ('abierta', 'conectando', 'reconectando', 'cuarentena')";
        const propias = o.inicial ? 'a.nodo = ? OR' : '? IS NULL OR';
        return this.transaccion(() => {
            const ids = (this.db.prepare(`SELECT s.id FROM sesiones s LEFT JOIN arriendos a ON a.sesion = s.id LEFT JOIN nodos n ON n.id = a.nodo
                WHERE s.activa = 1 AND ${estados} ${o.principal ? '' : "AND s.tipo <> 'principal'"}
                    AND (a.sesion IS NULL OR ${propias} (a.vence < ? AND (n.id IS NULL OR n.vence < ?)))
                ORDER BY s.tipo = 'principal' DESC, s.creada LIMIT ?`).all(nodo, t, t, limite) as { id: string }[]).map((f) => f.id);
            const tomar = this.db.prepare(`INSERT INTO arriendos(sesion, nodo, vence) VALUES(?, ?, ?)
                ON CONFLICT(sesion) DO UPDATE SET nodo = excluded.nodo, vence = excluded.vence`);
            for (const id of ids) tomar.run(id, nodo, t + duracionMs);
            return ids;
        });
    }

    /** Apagado ordenado de un nodo: suelta todo en dos sentencias; otro nodo (o este al volver) las retoma. */
    soltarNodo(nodo: string): void {
        this.transaccion(() => {
            this.db.prepare(`UPDATE sesiones SET estado = 'reconectando', actualizada = ? WHERE estado IN ('abierta', 'conectando')
                AND id IN (SELECT sesion FROM arriendos WHERE nodo = ?)`).run(Date.now(), nodo);
            this.db.prepare('DELETE FROM arriendos WHERE nodo = ?').run(nodo);
            this.db.prepare('DELETE FROM nodos WHERE id = ?').run(nodo);
        });
    }

    // ── Órdenes entre nodos ──────────────────────────────────
    ordenar(nodo: string, sesion: string, accion: string, actor: string, detalle = ''): void {
        this.db.prepare('INSERT INTO ordenes(nodo, sesion, accion, detalle, actor, instante) VALUES(?, ?, ?, ?, ?, ?)').run(nodo, sesion, accion, detalle, actor, Date.now());
    }

    /** Entrega (y borra) las órdenes para este nodo. Las de más de 10 minutos ya no se ejecutan. */
    tomarOrdenes(nodo: string): { sesion: string; accion: string; detalle: string; actor: string }[] {
        if (!this.db.prepare('SELECT 1 FROM ordenes WHERE nodo = ? LIMIT 1').get(nodo)) return [];
        const filas = this.db.prepare('DELETE FROM ordenes WHERE nodo = ? RETURNING id, sesion, accion, detalle, actor, instante').all(nodo) as
            { id: number; sesion: string; accion: string; detalle: string; actor: string; instante: number }[];
        return filas.filter((f) => f.instante > Date.now() - 600_000).sort((a, b) => a.id - b.id);
    }

    /** Sube cada vez que cambia la configuración, para que los demás procesos la vuelvan a leer. */
    versionConfig(): number { return this.ajuste<number>('config.version', 0); }
    subirVersionConfig(): number {
        const v = this.versionConfig() + 1;
        this.guardarAjuste('config.version', v);
        return v;
    }

    soltarArriendo(sesion: string, nodo: string): void {
        this.db.prepare('DELETE FROM arriendos WHERE sesion = ? AND nodo = ?').run(sesion, nodo);
    }

    // ── Grupos ───────────────────────────────────────────────
    grupo(jid: string): { jid: string; nombre: string; activo: number; ajustes: Record<string, unknown> } | undefined {
        const f = this.db.prepare('SELECT * FROM grupos WHERE jid = ?').get(jid) as { jid: string; nombre: string; activo: number; ajustes: string } | undefined;
        if (!f) return undefined;
        let ajustes: Record<string, unknown> = {};
        try { ajustes = JSON.parse(f.ajustes) as Record<string, unknown>; } catch { /* se queda vacío */ }
        return { ...f, ajustes };
    }

    guardarGrupo(jid: string, c: { nombre?: string; activo?: boolean; ajustes?: Record<string, unknown> }): void {
        const actual = this.grupo(jid);
        this.db.prepare(`INSERT INTO grupos(jid, nombre, activo, ajustes, actualizado) VALUES(?, ?, ?, ?, ?)
            ON CONFLICT(jid) DO UPDATE SET nombre = excluded.nombre, activo = excluded.activo, ajustes = excluded.ajustes, actualizado = excluded.actualizado`)
            .run(jid, c.nombre ?? actual?.nombre ?? '', (c.activo ?? (actual ? actual.activo === 1 : true)) ? 1 : 0,
                JSON.stringify({ ...(actual?.ajustes ?? {}), ...(c.ajustes ?? {}) }), Date.now());
    }

    // ── Dispositivos ─────────────────────────────────────────
    crearDispositivo(id: string, nombre: string, hash: string, venceMs: number): void {
        const t = Date.now();
        this.db.prepare('INSERT INTO dispositivos(id, nombre, hash, creado, usado, vence) VALUES(?, ?, ?, ?, ?, ?)').run(id, nombre.slice(0, 60), hash, t, t, t + venceMs);
    }

    /** Cambia el token de renovación (rotación): el viejo deja de servir en la misma sentencia. */
    rotarDispositivo(hashViejo: string, hashNuevo: string, venceMs: number): Dispositivo | undefined {
        const t = Date.now();
        return this.db.prepare(`UPDATE dispositivos SET hash = ?, usado = ?, vence = ? WHERE hash = ? AND revocado = 0 AND vence > ?
            RETURNING id, nombre, creado, usado, vence, revocado`).get(hashNuevo, t, t + venceMs, hashViejo, t) as Dispositivo | undefined;
    }

    listarDispositivos(): Dispositivo[] {
        return this.db.prepare('SELECT id, nombre, creado, usado, vence, revocado FROM dispositivos ORDER BY usado DESC LIMIT 100').all() as unknown as Dispositivo[];
    }

    revocarDispositivo(id: string): boolean {
        return Number(this.db.prepare('UPDATE dispositivos SET revocado = 1 WHERE id = ?').run(id).changes) > 0;
    }

    revocarDispositivos(): void {
        this.db.prepare('UPDATE dispositivos SET revocado = 1').run();
    }

    // ── Mensajes procesados (idempotencia tras reinicios) ────
    /** Marca el mensaje como atendido. Devuelve false si ya lo estaba (otra sesión o antes del reinicio). */
    marcarProcesado(clave: string): boolean {
        const r = this.db.prepare('INSERT INTO procesados(clave, instante) VALUES(?, ?) ON CONFLICT DO NOTHING').run(clave, Date.now());
        return Number(r.changes) > 0;
    }

    limpiarProcesados(maxEdadMs: number): number {
        return Number(this.db.prepare('DELETE FROM procesados WHERE instante < ?').run(Date.now() - maxEdadMs).changes);
    }

    // ── Incidentes ───────────────────────────────────────────
    incidente(nivel: 'info' | 'aviso' | 'grave', tipo: string, detalle = ''): void {
        this.db.prepare('INSERT INTO incidentes(instante, nivel, tipo, detalle) VALUES(?, ?, ?, ?)').run(Date.now(), nivel, tipo.slice(0, 60), detalle.slice(0, 300));
    }

    incidentes(limite = 50): { id: number; instante: number; nivel: string; tipo: string; detalle: string }[] {
        return this.db.prepare('SELECT * FROM incidentes ORDER BY id DESC LIMIT ?').all(Math.min(500, Math.max(1, limite))) as unknown as
            { id: number; instante: number; nivel: string; tipo: string; detalle: string }[];
    }

    limpiarIncidentes(dias: number): number {
        return Number(this.db.prepare('DELETE FROM incidentes WHERE instante < ?').run(Date.now() - dias * 86_400_000).changes);
    }

    // ── Grupos (lista) ───────────────────────────────────────
    tocarGrupo(jid: string): void {
        this.db.prepare(`INSERT INTO grupos(jid, actualizado) VALUES(?, ?) ON CONFLICT(jid) DO NOTHING`).run(jid, Date.now());
    }

    /** Solo los grupos donde está el bot principal; los de cada sub-bot se ven en su ficha. Antes de la primera sincronización, todos. */
    listarGrupos(o: { cursor?: string | null; limite?: number }): Pagina<{ jid: string; nombre: string; activo: number; actualizado: number; code: boolean; mas18: boolean; miembros: number; proteccion: Record<string, boolean>; comandosBloqueados: string[] }> {
        const limite = Math.min(200, Math.max(1, o.limite ?? 50));
        const desde = o.cursor ? dec(o.cursor) : '';
        const filas = this.db.prepare(`SELECT jid, nombre, activo, actualizado, ajustes FROM grupos WHERE jid > ?1
            AND (NOT EXISTS (SELECT 1 FROM datos WHERE ambito = 'gruposbot' AND clave = 'principal')
                OR jid IN (SELECT json_extract(j.value, '$.jid') FROM datos d, json_each(d.valor) j WHERE d.ambito = 'gruposbot' AND d.clave = 'principal'))
            ORDER BY jid LIMIT ?2`).all(desde, limite + 1) as unknown as
            { jid: string; nombre: string; activo: number; actualizado: number; ajustes: string }[];
        const hayMas = filas.length > limite;
        if (hayMas) filas.pop();
        const items = filas.map(({ ajustes, ...f }) => {
            let a: Record<string, unknown> = {};
            try { a = JSON.parse(ajustes || '{}'); } catch { /* vacío */ }
            return { ...f, code: a.code === true, mas18: a['18'] === true, miembros: Number(a.miembros) || 0, proteccion: leerProteccion(a), comandosBloqueados: Array.isArray(a.comandosBloqueados) ? a.comandosBloqueados as string[] : [] };
        });
        return { items, siguiente: hayMas ? enc(filas[filas.length - 1]!.jid) : null };
    }

    // ── Datos de juegos (JSON) ───────────────────────────────
    dato<T>(ambito: string, clave: string, defecto: T): T {
        const f = this.db.prepare('SELECT valor FROM datos WHERE ambito = ? AND clave = ?').get(ambito, this.#clave(clave)) as { valor: string } | undefined;
        if (!f) return defecto;
        try { return JSON.parse(f.valor) as T; } catch { return defecto; }
    }

    guardarDato(ambito: string, clave: string, valor: unknown): void {
        this.db.prepare(`INSERT INTO datos(ambito, clave, valor, actualizado) VALUES(?, ?, ?, ?)
            ON CONFLICT(ambito, clave) DO UPDATE SET valor = excluded.valor, actualizado = excluded.actualizado`).run(ambito, this.#clave(clave), JSON.stringify(valor), Date.now());
        this.#oyentesDato.get(ambito)?.(clave);
    }

    borrarDato(ambito: string, clave: string): void {
        this.db.prepare('DELETE FROM datos WHERE ambito = ? AND clave = ?').run(ambito, this.#clave(clave));
        this.#oyentesDato.get(ambito)?.(clave);
    }

    /** Todos los registros de un ámbito (por ejemplo, los anuncios del mercado). Máx. 500. */
    datosDe<T>(ambito: string): { clave: string; valor: T }[] {
        const filas = this.db.prepare('SELECT clave, valor FROM datos WHERE ambito = ? ORDER BY clave LIMIT 500').all(ambito) as { clave: string; valor: string }[];
        return filas.flatMap((f) => { try { return [{ clave: f.clave, valor: JSON.parse(f.valor) as T }]; } catch { return []; } });
    }

    /** Lee, cambia y guarda en una sola transacción (sin carreras). */
    cambiarDato<T, R>(ambito: string, clave: string, defecto: T, fn: (v: T) => R): R {
        return this.transaccion(() => {
            const v = this.dato<T>(ambito, clave, defecto);
            const r = fn(v);
            this.guardarDato(ambito, clave, v);
            return r;
        });
    }

    // ── Actividad por grupo (contadores en lote) ─────────────
    sumarActividad(lote: { grupo: string; jid: string; n: number; ultimo: number }[], semanaId: number): void {
        const st = this.db.prepare(`INSERT INTO actividad(grupo, jid, mensajes, ultimo, semana, semana_id) VALUES(?, ?, ?, ?, ?, ?)
            ON CONFLICT(grupo, jid) DO UPDATE SET mensajes = mensajes + excluded.mensajes, ultimo = excluded.ultimo,
            semana = CASE WHEN semana_id = excluded.semana_id THEN semana + excluded.semana ELSE excluded.semana END,
            semana_id = excluded.semana_id`);
        this.transaccion(() => { for (const f of lote) st.run(f.grupo, this.persona(f.jid), f.n, f.ultimo, f.n, semanaId); });
    }

    actividad(grupo: string, orden: 'mensajes' | 'semana' | 'ultimo', limite = 10, semanaId = 0, asc = false): { jid: string; mensajes: number; ultimo: number; semana: number }[] {
        const col = orden === 'mensajes' ? 'mensajes' : orden === 'semana' ? 'semana' : 'ultimo';
        const filtro = orden === 'semana' ? 'AND semana_id = ?' : '';
        const args: (string | number)[] = [grupo];
        if (orden === 'semana') args.push(semanaId);
        args.push(Math.min(100, Math.max(1, limite)));
        return this.db.prepare(`SELECT jid, mensajes, ultimo, semana FROM actividad WHERE grupo = ? ${filtro} ORDER BY ${col} ${asc ? 'ASC' : 'DESC'} LIMIT ?`)
            .all(...args) as { jid: string; mensajes: number; ultimo: number; semana: number }[];
    }

    actividadDe(grupo: string, jid: string): { mensajes: number; ultimo: number; semana: number; semana_id: number } | undefined {
        return this.db.prepare('SELECT mensajes, ultimo, semana, semana_id FROM actividad WHERE grupo = ? AND jid = ?').get(grupo, this.persona(jid)) as
            { mensajes: number; ultimo: number; semana: number; semana_id: number } | undefined;
    }

    /** Grupo donde esa persona escribió por última vez (para #confesion desde el privado). */
    ultimoGrupo(jid: string): string | null {
        const f = this.db.prepare('SELECT grupo FROM actividad WHERE jid = ? ORDER BY ultimo DESC LIMIT 1').get(jid) as { grupo: string } | undefined;
        return f?.grupo ?? null;
    }

    /** Ranking de dinero entre una lista de personas (los del grupo). */
    masRicos(jids: string[], limite = 10): { jid: string; nombre: string; monedas: number }[] {
        if (!jids.length) return [];
        const out: { jid: string; nombre: string; monedas: number }[] = [];
        const st = this.db.prepare('SELECT jid, nombre, monedas FROM usuarios WHERE jid = ? AND mensajes > 0');
        for (const j of new Set(jids.slice(0, 2000).map((x) => this.persona(x)))) { const f = st.get(j) as { jid: string; nombre: string; monedas: number } | undefined; if (f) out.push(f); }
        return out.sort((a, b) => b.monedas - a.monedas).slice(0, limite);
    }

    // ── Auditoría ────────────────────────────────────────────
    auditar(actor: string, accion: string, objetivo = '', detalle = ''): void {
        this.db.prepare('INSERT INTO auditoria(instante, actor, accion, objetivo, detalle) VALUES(?, ?, ?, ?, ?)')
            .run(Date.now(), actor.slice(0, 80), accion.slice(0, 80), objetivo.slice(0, 120), detalle.slice(0, 500));
    }

    ultimaAuditoria(limite = 50): { id: number; instante: number; actor: string; accion: string; objetivo: string; detalle: string }[] {
        return this.db.prepare('SELECT * FROM auditoria ORDER BY id DESC LIMIT ?').all(Math.min(500, Math.max(1, limite))) as unknown as
            { id: number; instante: number; actor: string; accion: string; objetivo: string; detalle: string }[];
    }

    /** Retención: borra auditoría más vieja que `dias`. */
    limpiarAuditoria(dias: number): number {
        const r = this.db.prepare('DELETE FROM auditoria WHERE instante < ?').run(Date.now() - dias * 86_400_000);
        return Number(r.changes);
    }

    /** Copia de seguridad consistente (API de backup de SQLite) a `destino`. */
    async copiaSeguridad(destino: string): Promise<void> {
        const { backup } = await import('node:sqlite');
        await backup(this.db, destino);
    }
}
