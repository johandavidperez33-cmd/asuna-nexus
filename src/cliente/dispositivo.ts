import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Cuentas } from './cuentas.ts';

const duracion = 30 * 86400;
const nombre = '__Secure-asunaCliente';
const ambito = 'dispositivoCliente';
type Registro = { firma: string; vence: number };

// Un dispositivo recordado por cuenta. El secreto solo viaja en la cookie HTTPS.
// El identificador público evita aplicar cambios de una pestaña a otra cuenta.
export function dispositivo(auth: Cuentas, req: IncomingMessage, res: ServerResponse) {
    const cookie = req.headers.cookie?.split(/; */).find(x => x.startsWith(nombre + '='))?.slice(nombre.length + 1);
    const escribir = (valor: string) => res.setHeader('Set-Cookie',
        nombre + '=' + valor + '; Path=/cliente/api; HttpOnly; Secure; SameSite=Strict; Max-Age=' + (valor ? duracion : 0));
    function leer() {
        if (!cookie || !/^[a-zA-Z0-9_-]{1,100}\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(cookie)) return;
        const [id, selector] = cookie.split('.') as [string,string,string];
        const registro = auth.db.dato<Registro|null>(ambito,id,null);
        if (!registro || registro.vence <= Date.now()) return;
        const c = auth.resolver(id);
        if (!c?.sal || registro.firma !== auth.firma('sesion:' + c.sal + ':' + cookie)) return;
        return {id,c,selector};
    }
    function cerrar() {
        const previa = leer();
        if (previa) auth.db.borrarDato(ambito,previa.id);
        escribir('');
    }
    function guardar(token: string, recordar: boolean) {
        const a = auth.autorizar(token);
        if (!a?.c.sal) throw Error();
        cerrar();
        auth.db.borrarDato(ambito,a.id);
        if (!recordar) return;
        const selector = randomBytes(16).toString('hex');
        const valor = a.id + '.' + selector + '.' + randomBytes(32).toString('hex');
        auth.db.guardarDato(ambito,a.id,{
            firma:auth.firma('sesion:' + a.c.sal + ':' + valor), vence:Date.now()+duracion*1000
        });
        auth.tokens.delete(token);
        escribir(valor);
        return selector;
    }
    return {leer,cerrar,guardar};
}
