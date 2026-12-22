import { cargarApk, iniciarEntregas, pedirReenvio } from './entrega.ts';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import type { Nexus } from '../nexus.ts';
import { Cuentas, cuenta, type Preferencias } from './cuentas.ts';
import { dispositivo } from './dispositivo.ts';
import { ajuste } from '../core/ajustes.ts';
import { Turnos, ponerTurnos } from './vincular.ts';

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
export function cliente(n:Nexus,clave:string,esperaEntregaMs?:number) {
    const pagina=readFileSync(new URL('./movil.html',import.meta.url));
    const auth=new Cuentas(n.db,clave);
    const categorias=[...new Set(n.plugins.fichas().map(f=>f.categoria))];
    // Un APK ausente o dañado no debe impedir que arranque el bot: queda anotado y se envía el aviso web.
    const apk=cargarApk(process.env,motivo=>{
        console.warn('cliente_apk: '+motivo);
        n.db.incidente('aviso','cliente.apk',motivo);
    });
    const privado=async(numero:string,body:Record<string,unknown>)=>{
        // Desde su propia sesión a su propio chat; nunca desde el bot oficial (ver entrega.ts).
        if (!await conectado(n,n.db.sesionPorNumero(numero)?.id??'').sendMessage(numero+'@s.whatsapp.net',body)) throw Error('Envío sin confirmar');
    };
    const cancelarEntrega=iniciarEntregas(n,auth,apk,privado,esperaEntregaMs);
    const turnos=new Turnos({crearSubbot:(numero,dueno)=>n.crearSubbot(numero,dueno).catch((e:Error&{codigo?:string})=>{
        if(e.codigo==='ya_vinculado') pedirReenvio(n.db,numero);
        throw e;
    }),abierta:id=>n.sesiones.estaAbierta(id),
        // Solo es "nuevo" si no tiene sesión o la que tiene nunca llegó a vincularse.
        conocido:numero=>{const s=n.db.sesionPorNumero(numero);return !!s&&(n.sesiones.estaAbierta(s.id)||cuenta(n.db,s.id)?.fase!=='vinculo');},
        descartar:numero=>{
            const s=n.db.sesionPorNumero(numero);
            if(s?.tipo==='subbot'&&cuenta(n.db,s.id)?.fase==='vinculo'&&!n.sesiones.estaAbierta(s.id)) n.sesiones.borrar(s.id,'pagina');
        }});
    // Cómo tiene WhatsApp registrado el número (México lleva un 1 y Argentina un 9 que la gente no escribe).
    // Es una consulta: no le llega nada a nadie. null = no tiene WhatsApp.
    const enWhatsApp=async(numero:string):Promise<string|null>=>{
        try {
            const s=n.sesiones.conexion('principal')?.socket as unknown as {onWhatsApp?(n:string):Promise<{jid?:string;exists?:unknown}[]|undefined>}|undefined;
            if(!s?.onWhatsApp) return numero;
            let reloj:NodeJS.Timeout|undefined;
            const r=await Promise.race([s.onWhatsApp('+'+numero),new Promise<undefined>(ok=>{reloj=setTimeout(ok,8000,undefined);})]).finally(()=>clearTimeout(reloj));
            if(!r) return numero;
            const x=r.find(y=>y.exists);
            return x?/^(\d{8,15})@s\.whatsapp\.net$/.exec(x.jid??'')?.[1]??numero:null;
        } catch {return numero;}
    };
    ponerTurnos(turnos);
    const limites=new Map<string,number>();
    const limpiar=setInterval(()=>{limites.clear();turnos.limpiar();},60000);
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
        // La app pregunta aquí si hay una versión más nueva que la suya.
        if(req.method==='GET' && req.url==='/cliente/version.json') {
            const codigo=Number(process.env.APK_CLIENTE_VERSION);
            res.writeHead(apk&&codigo>0?200:404,{'Content-Type':'application/json','X-Content-Type-Options':'nosniff'});
            return res.end(apk&&codigo>0?JSON.stringify({codigo,sha256:process.env.SHA256_CLIENTE}):'null');
        }
        if(apk && req.method==='GET' && req.url==='/cliente/Asuna.apk') {
            res.writeHead(200,{'Content-Type':'application/vnd.android.package-archive'});res.end(apk);return;
        }
        res.setHeader('Content-Type','application/json');
        const enviar=(x:unknown)=>{res.end(JSON.stringify(x));};
        const ip=String(req.headers['x-real-ip']??'local');
        // Página para vincular: consulta seguido, así que lleva su propio límite por minuto.
        if(req.url==='/cliente/vincular'){
            const no=(estado:number,error:string)=>{res.writeHead(estado);enviar({error});};
            const k='v|'+ip, van=(limites.get(k)??0)+1;
            if(van>200||limites.size>10000) return no(429,'Demasiados intentos. Espera un minuto.');
            limites.set(k,van);
            if(req.method!=='POST'||req.headers['content-type']!=='application/json') return no(400,'Petición inválida');
            try {
                let raw='';
                for await(const chunk of req){raw+=chunk;if(raw.length>500)throw Error();}
                const {accion,ticket,numero}=JSON.parse(raw);
                if(accion==='numero'&&(typeof numero!=='string'||!/^[1-9]\d{7,14}$/.test(numero))) return no(400,'Revisa el número: país y número completo.');
                if(accion==='crear'||accion==='numero'){
                    if(!ajuste<boolean>('subbots.pagina')) return no(403,'Vincular desde la página está apagado por ahora.');
                    const kc='c|'+ip, creados=(limites.get(kc)??0)+1;
                    if(creados>10) return no(429,'Demasiados intentos. Espera un minuto.');
                    limites.set(kc,creados);
                    const con=n.sesiones.conexion('principal');
                    const bot=con?.estado==='abierta'?String((con.socket as unknown as {user?:{id?:string}}|undefined)?.user?.id??'').split(/[:@]/)[0]:'';
                    if(!bot||!/^\d{8,15}$/.test(bot)) return no(503,'El bot se está conectando. Intenta en un momento.');
                    const adm=n.sesiones.admision();
                    if(!adm.ok) return no(503,'El bot está lleno en este momento. Intenta más tarde.');
                    if(accion==='numero'){
                        const real=await enWhatsApp(numero);
                        if(!real) return no(400,'Ese número no tiene WhatsApp. Revisa el país y el número.');
                        const r=turnos.directo(real);
                        if('ticket' in r) return enviar(r);
                        res.writeHead(409);return enviar({error:r.motivo,confirmar:r.confirmar===true});
                    }
                    const t=turnos.crear();
                    if(!t) return no(503,'Hay mucha gente vinculando. Intenta en unos minutos.');
                    const texto=(n.mensajes.configSesion('principal').prefijo||'#')+'vincular '+t.clave;
                    return enviar({ticket:t.ticket,texto,bot,enlace:`https://wa.me/${bot}?text=${encodeURIComponent(texto)}`});
                }
                if(typeof ticket!=='string'||!/^[a-f0-9]{32}$/.test(ticket)) return no(400,'Petición inválida');
                if(accion==='estado'){const e=turnos.estado(ticket);return e?enviar(e):no(404,'Ese turno venció');}
                if(accion==='otro') return enviar({ok:ajuste<boolean>('subbots.pagina')&&await turnos.otro(ticket)});
                return no(400,'Petición inválida');
            } catch {return no(400,'Petición inválida');}
        }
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
            if(['registro','login','verificar','olvide'].includes(accion)){
                if(typeof numero!=='string'||!/^\+[1-9]\d{7,14}$/.test(numero)) throw Error();
                const num=n.db.numeroCanonico(numero.slice(1));
                if(accion==='verificar'){
                    if(typeof solicitud!=='string'||typeof codigo!=='string'||!/^\d{6}$/.test(codigo))throw Error();
                    return autenticar(auth.verificar(num,solicitud,codigo));
                }
                if(typeof pin!=='string'||!/^\d{4}$/.test(pin)) throw Error();
                return autenticar(await auth.iniciar(num,pin,accion!=='login',(x,text)=>privado(x,{text}),accion==='olvide'));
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
                if(!n.sesiones.estaAbierta(id)) throw Error();
                if(c.fase!=='activa'){
                    c.fase='activa';
                    n.db.guardarDato('cliente',id,c);
                    n.db.auditar('cliente:'+id,'cliente.activar',id);
                    // Estaba en pausa al conectar: sus grupos se cargan ahora, sin esperar a otra reconexión.
                    void n.sincronizarGrupos('sistema',id).catch(()=>{});
                }
                return enviar({activa:true});
            }
            if(c.fase!=='activa') throw Error();
            if(accion==='reiniciar'){
                if(ajuste<boolean>('subbots.pausa')) throw Error();
                return enviar({ok:await n.accionSesion(id,'reiniciar','cliente:'+id)});
            }
            // Si el sub-bot vive en otro proceso se usan sus grupos guardados en la última sincronización.
            const remoto=n.sesiones.nodoRemoto(id)!==null;
            if(remoto && !n.sesiones.estaAbierta(id)) throw Error();
            const sock=remoto?null:conectado(n,id);
            const lista=sock?Object.values(await sock.groupFetchAllParticipating())
                :(n.gruposDeBot(id)??[]).map(g=>({id:g.jid,subject:g.nombre}));
            const actual=autorizar()?.c;
            if(actual?.fase!=='activa'||(sock && conectado(n,id)!==sock)) throw Error();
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
    server.on('close',()=>{ponerTurnos(null);cancelarEntrega();clearInterval(limpiar);});
    return server;
}
