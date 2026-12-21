import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Almacen } from '../src/storage/db.ts';
import { Cuentas, revocar } from '../src/cliente/cuentas.ts';
import { dispositivo } from '../src/cliente/dispositivo.ts';
import { dirTemporal } from './falso.ts';

test('Se recuerda un dispositivo hasta salir, cambiar, vencer o desvincular', t=>{
    const db=new Almacen(dirTemporal());
    t.after(()=>db.cerrar());
    const id='sb-prueba', numero='573000000001', sal='sal-de-prueba';
    const s={id,numero,dueno:numero,tipo:'subbot' as const};
    db.crearSesion(s);
    db.guardarDato('cliente',id,{...s,fase:'activa',sal});
    const clave='k'.repeat(32);
    const auth=new Cuentas(db,clave);
    let salida='';
    const res={setHeader:(_:string,v:string)=>{salida=v;}} as unknown as ServerResponse;
    const equipo=(cookie='')=>dispositivo(new Cuentas(db,clave),{headers:{cookie}} as IncomingMessage,res);
    function iniciar(recordar=true) {
        const {token}=auth.emitir(id,sal);
        const selector=dispositivo(auth,{headers:{}} as IncomingMessage,res).guardar(token,recordar);
        assert.equal(!!auth.autorizar(token),!recordar);
        if(recordar) assert.match(salida,/HttpOnly; Secure; SameSite=Strict; Max-Age=2592000/);
        const cookie=salida.split(';')[0]!;
        assert.equal(equipo(cookie).leer()?.selector,selector);
        return cookie;
    }
    const primera=iniciar();
    assert.equal(equipo(primera+'0').leer(),undefined);
    const segunda=iniciar();
    assert.equal(equipo(primera).leer(),undefined);
    equipo(segunda).cerrar();
    assert.match(salida,/Max-Age=0$/);
    assert.equal(equipo(segunda).leer(),undefined);
    iniciar(false);
    const tercera=iniciar();
    const futuro=Date.now()+31*86400000;
    const reloj=t.mock.method(Date,'now',()=>futuro);
    assert.equal(equipo(tercera).leer(),undefined);
    reloj.mock.restore();
    const cuarta=iniciar();
    revocar(db,id);
    assert.equal(equipo(cuarta).leer(),undefined);
});
