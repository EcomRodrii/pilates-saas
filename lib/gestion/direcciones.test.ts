import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { proxy } from '../../proxy.ts';
import { COOKIE_PANEL_COMPLETO, CABECERA_DEMO, CONFIGURACION_DEL_TELEFONO, claseEnOrdenador, conDemo, direccionDe, esMovilDelEquipo, pantallaEnMovil } from './direcciones.ts';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Mobile Safari/537.36';
const TABLETA = 'Mozilla/5.0 (Linux; Android 16; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15';
const APP = `${MAC} TentareApp TentareManager`;

const enMovil = (direccion: string) => {
  const u = new URL(direccion, 'https://admin.tentare.app');
  return pantallaEnMovil(u.pathname, u.searchParams);
};
const pinta = (direccion: string) => { const r = enMovil(direccion); return r?.tipo === 'pintar' ? r.ruta : null; };

test('quién recibe el panel del móvil: teléfonos y la app de iOS, también en un iPad', () => {
  for (const ua of [IPHONE, ANDROID, APP]) assert.equal(esMovilDelEquipo(ua), true, ua);
  for (const ua of [MAC, TABLETA, '', null]) assert.equal(esMovilDelEquipo(ua), false, String(ua));
});

test('cada dirección del panel pinta su pantalla, que existe', () => {
  for (const [direccion, pantalla] of [
    ['/dashboard', '/manager/hoy'], ['/dashboard?vista=resumen', '/manager/hoy'], ['/dashboard?peticion=p-1', '/manager/hoy'],
    ['/calendario', '/manager/agenda'], ['/calendario?nueva=1', '/manager/agenda'], ['/calendario/pase', '/manager/escanear'],
    ['/calendario/clase/ses_1', '/manager/clase/ses_1'],
    ['/clientas', '/manager/clientes'], ['/clientas?nuevo=1&nombre=Ana', '/manager/clientes'], ['/clientas/so-1', '/manager/clientes/so-1'],
    ['/cobros', '/manager/cobros'], ['/equipo', '/manager/equipo'], ['/informes', '/manager/informes'],
    ['/productos', '/manager/membresias'], ['/configuracion', '/manager/ajustes'],
    // Lo que añade un correo no cambia de pantalla.
    ['/cobros?utm_source=correo&fbclid=x', '/manager/cobros'],
  ]) {
    assert.equal(pinta(direccion), pantalla, direccion);
    const [, , nombre, id] = pantalla.split('/');
    assert.ok(existsSync(new URL(`../../app/manager/(app)/${nombre}${id ? '/[id]' : ''}/page.tsx`, import.meta.url)), pantalla);
  }
});

test('lo que Manager no tiene, o una pestaña concreta, lo pinta el panel', () => {
  for (const direccion of [
    '/configuracion?tab=marca', '/configuracion?seccion=canjes', '/mensajeria', '/sustituciones', '/rendimiento', '/productos?tab=regalo', '/equipo/tiempo-trabajado',
    '/calendario/plazas-libres', '/calendario?recurrentes=1', '/calendario?primera=1', '/calendario?sesion=a&editar=1',
    '/clientas/importar', '/clientas/respuestas', '/clientas/so-1?pestana=pagos', '/clientas?estado=activas', '/clientas/so-1/otra',
    '/cobros?tab=deudas', '/informes?pestana=clases', '/equipo?nuevo=1', '/primeros-pasos', '/login', '/', '/manager',
  ]) assert.equal(enMovil(direccion), null, direccion);
});

test('una clase tiene su dirección en el móvil, y en el ordenador se abre en el calendario', () => {
  assert.deepEqual(enMovil('/calendario?sesion=ses_1'), { tipo: 'ir', ruta: '/calendario/clase/ses_1' });
  assert.equal(pinta('/calendario?sesion=..%2F..%2Fx'), null);
  assert.equal(claseEnOrdenador('/calendario/clase/ses_1'), '/calendario?sesion=ses_1');
  for (const ruta of ['/calendario', '/calendario/clase/', '/calendario/clase/a/b', '/calendario/pase']) assert.equal(claseEnOrdenador(ruta), null, ruta);
});

test('de ida y vuelta: la dirección de cada pantalla vuelve a pintarla', () => {
  for (const pantalla of ['hoy', 'agenda', 'escanear', 'clientes', 'cobros', 'equipo', 'informes', 'membresias', 'ajustes', 'clase/c-1', 'clientes/so_1'].map((p) => `/manager/${p}`)) {
    const direccion = direccionDe(pantalla);
    assert.doesNotMatch(direccion, /manager/);
    assert.equal(pinta(direccion), pantalla);
    assert.deepEqual(enMovil(pantalla), { tipo: 'ir', ruta: direccion });
  }
  // Las que solo tiene Manager se quedan donde están.
  for (const pantalla of ['/manager/mas', '/manager/buscar', '/manager/kiosco', '/manager/fichar', '/manager/equipo/i-1']) {
    assert.equal(direccionDe(pantalla), pantalla);
    assert.equal(enMovil(pantalla), null);
  }
});

test('el servidor: en el móvil reescribe sin cambiar la dirección ni soltar las cabeceras; en el ordenador, el panel de siempre', async () => {
  const pedir = (ruta: string, ua: string, cabeceras: Record<string, string> = {}) => proxy(new NextRequest(`https://admin.tentare.app${ruta}`, { headers: { 'user-agent': ua, ...cabeceras } }));
  for (const ua of [IPHONE, ANDROID, APP]) {
    const r = await pedir('/clientas?nuevo=1', ua);
    assert.equal(r.headers.get('x-middleware-rewrite'), 'https://admin.tentare.app/manager/clientes?nuevo=1', ua);
    assert.equal(r.headers.get('location'), null);
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal(r.headers.get('content-security-policy'), "frame-ancestors 'none'");
    assert.equal((await pedir('/manager/agenda', ua)).headers.get('location'), 'https://admin.tentare.app/calendario');
    // Una pantalla que solo tiene el panel se abre en el panel, no en «Hoy».
    assert.equal((await pedir('/configuracion?tab=marca', ua)).headers.get('x-middleware-next'), '1');
  }
  for (const ua of [MAC, TABLETA]) {
    for (const ruta of ['/dashboard', '/clientas/so-1', '/manager/hoy']) assert.equal((await pedir(ruta, ua)).headers.get('x-middleware-next'), '1', ruta);
    assert.equal((await pedir('/calendario/clase/c-1', ua)).headers.get('location'), 'https://admin.tentare.app/calendario?sesion=c-1');
  }
});

test('la demostración del panel sigue en el panel, también en el teléfono', async () => {
  assert.equal(enMovil('/dashboard?demo=1'), null);
  const r = await proxy(new NextRequest('https://admin.tentare.app/clientas', { headers: { 'user-agent': IPHONE, [CABECERA_DEMO]: '1' } }));
  assert.equal(r.headers.get('x-middleware-next'), '1');
});

test('la demo pide sus pantallas del panel sin perder lo que llevaba la dirección', () => {
  assert.equal(conDemo('/dashboard'), '/dashboard?demo=1');
  assert.equal(conDemo('/clientas/a?pestana=pagos#bono'), '/clientas/a?pestana=pagos&demo=1#bono');
  assert.equal(pantallaEnMovil('/clientas', new URL(conDemo('/clientas'), 'https://x.es').searchParams), null);
});

test('el estudio piloto ve en el teléfono las pantallas del panel que ya tienen su forma, y el resto sigue en Manager', () => {
  const completo = (d: string) => { const u = new URL(d, 'https://admin.tentare.app'); return pantallaEnMovil(u.pathname, u.searchParams, true); };
  for (const d of ['/dashboard', '/calendario', '/calendario?nueva=1', '/calendario?sesion=ses_1', '/clientas', '/clientas/so-1', '/clientas?nuevo=1', '/cobros', '/equipo', '/productos', '/informes', '/configuracion']) {
    assert.equal(completo(d), null, d);
    assert.notEqual(enMovil(d), null, d);
  }
  assert.equal(completo('/citas'), null);
  assert.deepEqual(completo('/calendario/clase/ses_1'), { tipo: 'ir', ruta: '/calendario?sesion=ses_1' });
  assert.deepEqual(completo('/calendario/pase'), enMovil('/calendario/pase'));
  // Lo de este aparato y la cuenta solo lo tiene Manager: esa sigue siendo la suya.
  assert.deepEqual(completo(CONFIGURACION_DEL_TELEFONO), { tipo: 'pintar', ruta: '/manager/ajustes' });
  assert.deepEqual(completo('/manager/clientes'), enMovil('/manager/clientes'));
});

test('el proxy mira la marca del piloto solo si vale 1, y solo en un teléfono', async () => {
  const pedir = (cookie: string, ua = IPHONE) => proxy(new NextRequest('https://admin.tentare.app/clientas', { headers: { 'user-agent': ua, cookie } }));
  const reescrita = async (r: ReturnType<typeof proxy>) => ((await r) as Response).headers.get('x-middleware-rewrite');
  assert.equal(await reescrita(pedir(`${COOKIE_PANEL_COMPLETO}=1`)), null);
  assert.match(String(await reescrita(pedir(`${COOKIE_PANEL_COMPLETO}=0`))), /\/manager\/clientes/);
  assert.match(String(await reescrita(pedir(''))), /\/manager\/clientes/);
});
