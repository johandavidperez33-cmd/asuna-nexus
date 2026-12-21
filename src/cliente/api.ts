import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Nexus } from '../nexus.ts';
import { Cuentas, type Preferencias } from './cuentas.ts';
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
export function cliente(n:Nexus,clave:string) {
    const auth=new Cuentas(n.db,clave);
    const categorias=[...new Set(n.plugins.fichas().map(f=>f.categoria))];
    const archivo=process.env.APK_CLIENTE;
    const apk=archivo && process.env.PILOTO_VALIDADO==='si'?readFileSync(archivo):null;
    if(apk && createHash('sha256').update(apk).digest('hex')!==process.env.SHA256_CLIENTE) throw Error('APK inesperada');
    const privado=async(numero:string,body:Record<string,unknown>)=>{
        await conectado(n,'principal').sendMessage(numero+'@s.whatsapp.net',body);
    };
    const reloj=setInterval(async()=>{
        if(!apk || n.sesiones.conexion('principal')?.estado!=='abierta') return;
        for(const s of n.db.sesionesActivas()) {
            const c=auth.resolver(s.id);
            if(c?.fase!=='pendiente'||c.pin||c.entrega?.lista||(c.entrega?.veces??0)>=3||(c.entrega?.siguiente??0)>Date.now()) continue;
            const entrega={veces:(c.entrega?.veces??0)+1,siguiente:Date.now()+600000};
            n.db.guardarDato('cliente',s.id,{...c,entrega});
            try {
                await privado(c.numero,{document:apk,fileName:'Asuna.apk',mimetype:'application/vnd.android.package-archive',
                    caption:'💜 Asuna Nexus · Tu número ya está vinculado. Instala la app oficial adjunta o https://asunabot.com/cliente/Asuna.apk . Elige tu país, escribe este número, crea un PIN de cuatro dígitos, confirma el código privado y toca Activar bot. Nunca compartas PIN ni códigos. Si Android bloquea la instalación, avisa al administrador.'});
                const actual=auth.resolver(s.id);
                if(actual?.entrega?.siguiente===entrega.siguiente) n.db.guardarDato('cliente',s.id,{...actual,entrega:{...entrega,lista:true}});
            } catch { /* próximo intento limitado */ }
            break;
        }
    },30000);
    reloj.unref();
    const limites=new Map<string,number>();
    const limpiar=setInterval(()=>limites.clear(),60000);
    limpiar.unref();
    let ocupados=0;
    const server=createServer(async(req,res)=>{
        res.setHeader('Cache-Control','no-store');
        if(apk && req.method==='GET' && req.url==='/cliente/Asuna.apk') {
            res.writeHead(200,{'Content-Type':'application/vnd.android.package-archive'});res.end(apk);return;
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
            const {accion,numero,pin,solicitud,codigo,grupo,datos}=JSON.parse(Buffer.from(raw,'latin1').toString());
            if(['registro','login','verificar'].includes(accion)){
                if(typeof numero!=='string'||!/^\+[1-9]\d{7,14}$/.test(numero)) throw Error();
                if(accion==='verificar'){
                    if(typeof solicitud!=='string'||typeof codigo!=='string'||!/^\d{6}$/.test(codigo))throw Error();
                    return enviar(auth.verificar(numero.slice(1),solicitud,codigo));
                }
                if(typeof pin!=='string'||!/^\d{4}$/.test(pin)) throw Error();
                return enviar(await auth.iniciar(numero.slice(1),pin,accion==='registro',(num,text)=>privado(num,{text})));
            }
            const token=req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]??'';
            const a=auth.autorizar(token);
            if(!a){res.writeHead(401);return enviar(null);}
            const {id,c}=a;
            if(accion==='salir'){auth.tokens.delete(token);return enviar({ok:true});}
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
            const actual=auth.autorizar(token)?.c;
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
    server.on('close',()=>{clearInterval(reloj);clearInterval(limpiar);});
    return server;
}
