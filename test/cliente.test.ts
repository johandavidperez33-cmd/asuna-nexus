import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Almacen } from '../src/storage/db.ts';
import { Cuentas, confirmar, cuenta, revocar } from '../src/cliente/cuentas.ts';
import { dirTemporal } from './falso.ts';

test('registro aislado, caducidad, reenvío, cinco intentos, consumo único y revocación', async()=>{
    const dir=dirTemporal(), db=new Almacen(dir);
    const a=new Cuentas(db,'x'.repeat(32));
    const numero='573000000001', otro='573000000002';
    for(const id of [numero,otro]){
        const s={numero:id,dueno:id,id,tipo:'subbot' as const};
        db.crearSesion(s);
        db.guardarDato('cliente',id,{...s,fase:'vinculo'});
        confirmar(db,id,otro+'@s.whatsapp.net');
        if(id===numero)assert.equal(a.resolver(id),null);
        confirmar(db,id,id+':12@s.whatsapp.net');
        assert.equal(a.resolver(id)?.fase,'pendiente');
    }
    let codigo='', entregas=0;
    const pedir=async()=>{
        const r=await a.iniciar(numero,'0012',true,async(num,text)=>{
            assert.equal(num,numero);codigo=text.match(/\d{6}/)![0];entregas++;
        });
        assert.ok(r && 'solicitud' in r);
        assert.deepEqual(Object.keys(r),['solicitud']);
        return r.solicitud;
    };
    const uno=await pedir();await pedir();assert.equal(entregas,1);
    assert.equal(a.verificar(otro,uno,codigo),null);
    for(let i=0;i<5;i++)assert.equal(a.verificar(numero,uno,'000000'),null);
    assert.equal(a.verificar(numero,uno,codigo),null);
    const c=cuenta(db,numero)!;
    c.envios=[];db.guardarDato('cliente',numero,c);
    const dos=await pedir();
    const vencida=cuenta(db,numero)!;
    vencida.otp!.vence=1;vencida.envios=[];db.guardarDato('cliente',numero,vencida);
    assert.equal(a.verificar(numero,dos,codigo),null);
    const tres=await pedir();
    assert.equal(a.verificar(numero,dos,codigo),null);
    const r=a.verificar(numero,tres,codigo)!;
    assert.equal(r.activa,false);
    assert.equal(a.verificar(numero,tres,codigo),null);
    assert.equal(a.autorizar(r.token)?.id,numero);
    await pedir();assert.equal(entregas,3);
    db.cerrar();
    const db2=new Almacen(dir), b=new Cuentas(db2,'x'.repeat(32));
    assert.equal(b.autorizar(r.token),undefined);
    assert.equal(b.resolver(numero)?.fase,'pendiente');
    const login=await b.iniciar(numero,'0012',false,async()=>{});
    assert.ok(login && 'token' in login);
    revocar(db2,numero);
    assert.equal(b.autorizar(login.token),undefined);
    db2.cerrar();
});

import { cliente } from '../src/cliente/api.ts';
import { Nexus } from '../src/nexus.ts';
import { crearLogger } from '../src/core/logger.ts';
import { REGISTROS } from '../src/plugins/index.ts';
import { SocketFalso,configPrueba } from './falso.ts';
import { once } from 'node:events';

test('API de cliente con dos titulares, activación idempotente y aislamiento',async t=>{
    const nx=new Nexus(configPrueba(dirTemporal()),async()=>new SocketFalso(),REGISTROS,crearLogger('silent'));
    const principal=new SocketFalso();
    const ids=['573000000011','573000000012'];
    for(const id of ids){
        nx.db.crearSesion({id,tipo:'subbot',numero:id,dueno:id});
        nx.db.guardarDato('cliente',id,{numero:id,dueno:id,fase:'pendiente'});
    }
    t.mock.method(nx.sesiones,'conexion',(id:string)=>({estado:'abierta',socket:id==='principal'?principal:sockets[id]}));
    const sockets=Object.fromEntries(ids.map(id=>[id,Object.assign(new SocketFalso(),{groupFetchAllParticipating:async()=>({grupo:{id:id+'@g.us',subject:id}})})]));
    const server=cliente(nx,'a'.repeat(32)).listen(0,'127.0.0.1');
    t.after(async()=>{server.close();await nx.apagar();});
    await once(server,'listening');
    const addr=server.address();assert.ok(addr && typeof addr==='object');
    let token='';
    const post=async(accion:string,datos={})=>{
        const res=await fetch('http://127.0.0.1:'+addr.port+'/cliente/api',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({accion,...datos})});
        return await res.json() as any;
    };
    for(const id of ids){
        const numero='+'+id;
        const r=await post('registro',{numero,pin:'0001'});
        assert.equal(principal.enviados.length,0,'el bot oficial no escribe a desconocidos');
        const m=sockets[id]!.enviados.at(-1)!;
        assert.equal(m.jid,id+'@s.whatsapp.net');
        const codigo=String(m.contenido.text).match(/\d{6}/)![0];
        token=(await post('verificar',{numero,codigo,solicitud:r.solicitud})).token;
        assert.equal(await post('panel'),null);
        for(let i=0;i<2;i++)assert.ok((await post('activar')).activa);
        const grupo=id+'@g.us';
        assert.deepEqual((await post('panel')).grupos,[{id:grupo,nombre:id}]);
        assert.equal(await post('guardar',{grupo:ids.find(x=>x!==id)+'@g.us',datos:{apagado:true}}),null);
        assert.ok((await post('guardar',{grupo,datos:{spam:true}})).datos.spam);
        revocar(nx.db,id);
        assert.equal(await post('panel'),null);
    }
});

test('número canónico: halla la cuenta aunque el país venga con otro formato (México 521, Argentina 549)', () => {
    const db = new Almacen(dirTemporal());
    const mx = '5215512345678', ar = '5491123456789';
    for (const n of [mx, ar]) db.crearSesion({ id: n, numero: n, dueno: n, tipo: 'subbot' });
    assert.equal(db.numeroCanonico('525512345678'), mx, 'México sin el 1');
    assert.equal(db.numeroCanonico('541123456789'), ar, 'Argentina sin el 9');
    assert.equal(db.numeroCanonico(mx), mx, 'exacto queda igual');
    assert.equal(db.numeroCanonico('573000999888'), '573000999888', 'sin sesión: igual');
    db.cerrar();
});
