import { createServer } from 'node:http';
import { cargarApk, entregarPendiente, MIME_APK } from './entrega.ts';
import { readFileSync } from 'node:fs';
import type { Nexus } from '../nexus.ts';
import { Cuentas, type Preferencias } from './cuentas.ts';
import { dispositivo } from './dispositivo.ts';
import { ajuste } from '../core/ajustes.ts';

type Socket = {
    sendMessage(jid:string,body:Record<string,unknown>):Promise<unknown>;
    groupFetchAllParticipating():Promise<Record<string,{id:string;subject:string}>>;
};
function conectado(n:Nexus,id:string) {
    const conn=n.sesiones.conexion(id);
    if(conn?.estado!=='abierta' || !conn.socket) throw Error();
    return conn.socket as unknown as Socket;
}
function preferencias(p:Preferencias,categorias:string[],grupo:boolean) {
    const r:Preferencias={};
    for(const k of ['apagado','enlaces','spam','privado'] as const) r[k]=p[k]===true;
    r.categorias=categorias.filter(x=>p.categorias?.includes(x));
    if(grupo) {
        for(const k of ['entrada','salida'] as const) {
            if(typeof p[k]==='string') r[k]=p[k].slice(0,1000);
        }
        for(const k of ['fotoEntrada','fotoSalida'] as const) {
            const foto=p[k];
            if(foto) {
                if(typeof foto!=='string'||foto.length>180000||!/^\/9j\/[a-zA-Z0-9+/]+=*$/.test(foto)) throw Error();
                r[k]=foto;
            }
        }
    }
    return r;
}
export function cliente(n:Nexus,clave:string,env: NodeJS.ProcessEnv = process.env) {
    const pagina=readFileSync(new URL('./movil.html',import.meta.url));
    const auth=new Cuentas(n.db,clave);
    const categorias=[...new Set(n.plugins.fichas().map(f=>f.categoria))];
    const apk = cargarApk(env, motivo => n.db.incidente('aviso', 'cliente.apk', motivo));
    const privado = async (numero: string, body: Record<string, unknown>) => {
        const enviado = await conectado(n, 'principal').sendMessage(numero + '@s.whatsapp.net', body);
        if (!enviado) throw Error('WhatsApp no confirmó el envío');
    };
    // La confirmación de WhatsApp dispara el envío. SQLite mantiene los
    // pendientes si el principal está desconectado o se reinicia el servidor.
    const nuevos = new Set<string>();
    let ocupado = false;
    async function procesar() {
        if (ocupado || n.sesiones.conexion('principal')?.estado !== 'abierta') return;
        ocupado = true;
        try {
            do {
                const id = nuevos.values().next().value;
                if (id !== undefined) nuevos.delete(id);
                await entregarPendiente(auth, apk, privado, id);
            } while (nuevos.size && n.sesiones.conexion('principal')?.estado === 'abierta');
        } finally {
            ocupado = false;
        }
    }
    const cancelar = n.alVincularCliente(id => {
        nuevos.add(id);
        void procesar();
    });
    const reloj = setInterval(procesar, 30_000);
    reloj.unref();
    const limites=new Map<string,number>();
    const limpiar=setInterval(()=>limites.clear(),60000);
    limpiar.unref();
    let ocupados=0;
    const server=createServer(async(req,res)=>{
        res.setHeader('Cache-Control','no-store');
        if(req.method==='GET' && ['/cliente','/cliente/'].includes(req.url?.split('?')[0] ?? '')) {
            res.writeHead(200,{
                'Content-Type':'text/html; charset=utf-8',
                'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
                'Referrer-Policy':'no-referrer',
                'X-Content-Type-Options':'nosniff'
            });
            res.end(pagina);return;
        }
        if (req.method === 'GET' && req.url === '/cliente/Asuna.apk') {
            if (!apk) {
                res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('APK no disponible. Activa tu sub-bot en https://asunabot.com/cliente/');
                return;
            }
            res.writeHead(200, { 'Content-Type': MIME_APK, 'Content-Disposition': 'attachment; filename="Asuna.apk"' });
            res.end(apk);
            return;
        }
        res.setHeader('Content-Type','application/json');
        const enviar=(x:unknown)=>{res.end(JSON.stringify(x));};
        const ip=String(req.headers['x-real-ip']??'local');
        const total=(limites.get(ip)??0)+1;
        if(total>45||limites.size>10000||ocupados>=12){res.writeHead(429);enviar(null);return;}
        limites.set(ip,total);ocupados++;
        try {
            if(req.url!=='/cliente/api'||req.method!=='POST'||req.headers['content-type']!=='application/json') throw Error();
            let raw='';
            for await(const chunk of req){raw+=chunk.toString('latin1');if(raw.length>400000)throw Error();}
            const {accion,numero,pin,solicitud,codigo,grupo,datos,recordar}=JSON.parse(Buffer.from(raw,'latin1').toString());
            const equipo=dispositivo(auth,req,res);
            if(accion==='reanudar'){
                const previa=equipo.leer();
                return enviar(previa ? {token:previa.selector,activa:previa.c.fase==='activa'} : {invitado:true});
            }
            function autenticar(r: {token:string;activa:boolean}|{solicitud:string}|null) {
                if(r && 'token' in r){
                    const selector=equipo.guardar(r.token,recordar===true);
                    if(selector) return enviar({token:selector,activa:r.activa});
                }
                return enviar(r);
            }
            if(['registro','login','verificar'].includes(accion)){
                if(typeof numero!=='string'||!/^\+[1-9]\d{7,14}$/.test(numero)) throw Error();
                if(accion==='verificar'){
                    if(typeof solicitud!=='string'||typeof codigo!=='string'||!/^\d{6}$/.test(codigo))throw Error();
                    return autenticar(auth.verificar(numero.slice(1),solicitud,codigo));
                }
                if(typeof pin!=='string'||!/^\d{4}$/.test(pin)) throw Error();
                return autenticar(await auth.iniciar(numero.slice(1),pin,accion==='registro',(num,text)=>privado(num,{text})));
            }
            const token=req.headers.authorization?.match(/^Bearer ([a-f0-9]{32}|[a-f0-9]{64})$/)?.[1]??'';
            const autorizar=()=>{
                if(token.length!==32) return auth.autorizar(token);
                const previa=equipo.leer();
                return previa?.selector===token ? previa : undefined;
            };
            const a=autorizar();
            if(!a){res.writeHead(401);return enviar(null);}
            const {id,c}=a;
            if(accion==='salir'){if(token.length===32) equipo.cerrar(); else auth.tokens.delete(token);return enviar({ok:true});}
            if(accion==='activar'){
                conectado(n,id);
                if(c.fase!=='activa'){
                    c.fase='activa';
                    n.db.guardarDato('cliente',id,c);
                    n.db.auditar('cliente:'+id,'cliente.activar',id);
                }
                return enviar({activa:true});
            }
            if(c.fase!=='activa') throw Error();
            if(accion==='reiniciar'){
                if(ajuste<boolean>('subbots.pausa')) throw Error();
                return enviar({ok:await n.accionSesion(id,'reiniciar','cliente:'+id)});
            }
            const sock=conectado(n,id);
            const lista=Object.values(await sock.groupFetchAllParticipating());
            const actual=autorizar()?.c;
            if(actual?.fase!=='activa'||conectado(n,id)!==sock) throw Error();
            const permitidos=n.mensajes.configSesion(id).gruposPermitidos;
            const grupos=lista.filter(g=>g.id.endsWith('@g.us')&&(!permitidos.length||permitidos.includes(g.id))&&n.db.grupo(g.id)?.activo!==0)
                .map(g=>({id:g.id,nombre:g.subject}));
            if(grupo && !grupos.some(g=>g.id===grupo)) throw Error();
            if(accion==='guardar'){
                const p=preferencias(datos,categorias,!!grupo);
                if(grupo) {
                    const nombre=grupos.find(g=>g.id===grupo)!.nombre;
                    (actual.grupos??={})[grupo]=p;
                    if(nombre) n.db.guardarGrupo(grupo,{nombre:nombre.slice(0,100)});
                }
                else actual.general=p;
                n.db.guardarDato('cliente',id,actual);
            } else if(accion!=='panel') throw Error();
            enviar({grupos,categorias,datos:(grupo?actual.grupos?.[grupo]:actual.general)??{}});
        } catch {res.writeHead(400);enviar(null);}
        finally {ocupados--;}
    });
    server.on('close',()=>{cancelar();nuevos.clear();clearInterval(reloj);clearInterval(limpiar);});
    return server;
}
