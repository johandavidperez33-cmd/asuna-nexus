import { randomBytes, randomInt, createHmac, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { CacheLRU } from '../core/cache.ts';
import type { Almacen } from '../storage/db.ts';

export type Preferencias = {
    apagado?: boolean; enlaces?: boolean; spam?: boolean; privado?: boolean; categorias?: string[];
    entrada?: string; salida?: string; fotoEntrada?: string; fotoSalida?: string;
};
export interface Cuenta {
    numero: string; dueno: string; fase: 'vinculo'|'pendiente'|'activa'|'revocada';
    pin?: string; sal?: string; fallos?: number; bloqueo?: number;
    otp?: { solicitud: string; firma: string; vence: number; intentos: number; pin: string; sal: string; olvido?: boolean };
    envios?: number[]; entrega?: { veces: number; siguiente: number; lista?: boolean };
    general?: Preferencias; grupos?: Record<string, Preferencias>;
}
export const cuenta = (db: Almacen, id: string) => db.dato<Cuenta|null>('cliente', id, null);
const FRESCO_MS = 2_000;
type Lectura = { valor: Cuenta | null; hasta: number };
const lecturas = new WeakMap<Almacen, CacheLRU<string, Lectura>>();
/**
 * Cuenta SOLO PARA LEER, para lo que se consulta en cada mensaje: sin fotos y compartida (no modificar).
 * Los cambios de este proceso se ven al instante; los de otro nodo, en máximo 2 segundos.
 */
export function cuentaLectura(db: Almacen, id: string): Cuenta | null {
    let c = lecturas.get(db);
    if (!c) {
        const nueva = c = new CacheLRU<string, Lectura>({ max: 20_000 });
        lecturas.set(db, nueva);
        db.alCambiarDato('cliente', (clave) => { if (clave === null) nueva.clear(); else nueva.delete(clave); });
    }
    const ya = c.get(id), ahora = Date.now();
    if (ya && ya.hasta > ahora) return ya.valor;
    const valor = cuenta(db, id);
    if (valor?.grupos) for (const p of Object.values(valor.grupos)) { delete p.fotoEntrada; delete p.fotoSalida; }
    c.set(id, { valor, hasta: ahora + FRESCO_MS });
    return valor;
}
export function revocar(db: Almacen, id: string) {
    const c = cuenta(db,id);
    if (c) db.guardarDato('cliente',id,{numero:c.numero,dueno:c.dueno,fase:'revocada'});
}
export function confirmar(db: Almacen,id:string,jid?:string) {
    const c = cuenta(db,id), s = db.sesion(id);
    if (!c) return;
    if (!s || s.numero !== c.numero || s.dueno !== c.dueno ||
        !new RegExp('^'+c.numero+'(:[0-9]+)?@s[.]whatsapp[.]net$').test(jid ?? '')) return revocar(db,id);
    if (c.fase==='vinculo' || c.fase==='revocada') db.guardarDato('cliente',id,{...c,fase:'pendiente'});
}
const azar = () => randomBytes(32).toString('hex');
const derivar = promisify(scrypt);
export class Cuentas {
    db: Almacen;
    clave: string;
    tokens = new Map<string,{id:string;sal:string;vence:number}>();
    constructor(db:Almacen, clave:string) {
        if(clave.length<32) throw Error('Falta CLAVE_CLIENTE segura');
        this.db=db; this.clave=clave;
    }
    firma(valor:string) { return createHmac('sha256',this.clave).update(valor).digest('hex'); }
    resolver(id:string) {
        const c=cuenta(this.db,id), s=this.db.sesion(id);
        if(!s?.activa || s.tipo!=='subbot' || !c || c.numero!==s.numero || c.dueno!==s.dueno ||
            !['pendiente','activa'].includes(c.fase)) return null;
        return c;
    }
    async iniciar(numero:string,pin:string,registro:boolean,enviar:(numero:string,texto:string)=>Promise<void>,olvido=false) {
        const solicitud=azar(), s=this.db.sesionPorNumero(numero), id=s?.id ?? '';
        const antes=this.resolver(id), ahora=Date.now();
        // PIN olvidado: sal nueva, así se cierran las sesiones abiertas con el PIN anterior.
        const sal=olvido?azar():antes?.sal ?? azar();
        const hash=(await derivar(this.firma(pin),sal,32) as Buffer).toString('hex');
        const codigo=String(randomInt(100000,1000000));
        const resultado=this.db.transaccion(()=>{
            const c=this.resolver(id);
            if(!c || c.numero!==numero || c.sal!==antes?.sal || (!olvido && (c.bloqueo??0)>ahora)) return;
            if(registro) {
                const envios=(c.envios??[]).filter(t=>t>ahora-3600000);
                if((olvido?!c.pin:!!c.pin) || envios.length>=3 || (envios.at(-1)??0)>ahora-60000) return;
                c.envios=[...envios,ahora];
                c.otp={solicitud,firma:this.firma(id+numero+solicitud+codigo),vence:ahora+300000,intentos:5,pin:hash,sal,...(olvido?{olvido}:{})};
                this.db.guardarDato('cliente',id,c);
                return 'enviar';
            }
            if(!c.pin || !timingSafeEqual(Buffer.from(hash),Buffer.from(c.pin))) {
                if(c.pin) {
                    c.fallos=(c.fallos??0)+1;
                    if(c.fallos>=5){c.bloqueo=ahora+900000;c.fallos=0;}
                    this.db.guardarDato('cliente',id,c);
                }
                return;
            }
            c.fallos=0;
            this.db.guardarDato('cliente',id,c);
            return 'ok';
        });
        if(registro) {
            if(resultado==='enviar') {
                try {
                    await enviar(numero,olvido?'🔐 Asuna Nexus · Código para cambiar tu PIN: '+codigo+' · Válido 5 minutos. Si no lo pediste tú, ignóralo y no lo compartas.':'💜 Asuna Nexus · Código de registro '+codigo+' · Válido 5 minutos. No lo compartas.');
                    console.info('registro_otp: envío aceptado');
                } catch {
                    console.warn('registro_otp: fallo al enviar por WhatsApp');
                    this.db.transaccion(()=>{
                        const actual=this.resolver(id);
                        if(actual?.otp?.solicitud!==solicitud) return;
                        delete actual.otp;
                        this.db.guardarDato('cliente',id,actual);
                    });
                    throw Error('No se pudo enviar el mensaje');
                }
            } else {
                console.info('registro_otp: '+(!antes?'sin vínculo válido':antes.pin?'cuenta registrada':'límite o bloqueo'));
            }
            return {solicitud};
        }
        return resultado==='ok'?this.emitir(id,sal):null;
    }
    verificar(numero:string,solicitud:string,codigo:string) {
        return this.db.transaccion(()=>{
            const id=this.db.sesionPorNumero(numero)?.id??'', c=this.resolver(id), o=c?.otp;
            if(!c || !o || !!c.pin!==!!o.olvido || o.solicitud!==solicitud || o.vence<=Date.now() || o.intentos<=0) return null;
            if(!timingSafeEqual(Buffer.from(o.firma),Buffer.from(this.firma(id+numero+solicitud+codigo)))) {
                o.intentos--; this.db.guardarDato('cliente',id,c); return null;
            }
            c.pin=o.pin;c.sal=o.sal;delete c.otp;delete c.bloqueo;c.fallos=0;
            this.db.guardarDato('cliente',id,c);
            return this.emitir(id,o.sal);
        });
    }
    emitir(id:string,sal:string) {
        const token=azar();
        for(const [k,v] of this.tokens) if(v.id===id || v.vence<=Date.now()) this.tokens.delete(k);
        this.tokens.set(token,{id,sal,vence:Date.now()+3600000});
        return {token,activa:this.resolver(id)?.fase==='activa'};
    }
    autorizar(token:string) {
        const t=this.tokens.get(token);
        if(!t || t.vence<=Date.now()) return;
        const c=this.resolver(t.id);
        if(c?.sal===t.sal) return {id:t.id,c};
    }
}
