import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.SUSTITUCION_TOKEN_SECRET ||= 'secreto-de-prueba-no-real';
import { enviarCorreoValoracionAlumna, type DepsCorreoValoracion } from './enviar-correo-alumna.ts';

// Admin falso: cada tabla devuelve lo configurado y anota los filtros aplicados. Sin red, sin Resend.
type Res = { data: unknown; error: { message: string } | null };
function adminFalso(tablas: Record<string, Res>) {
  const filtros: Record<string, string[]> = {};
  const admin = {
    from(t: string) {
      const q: Record<string, unknown> = {};
      const anota = (f: string) => { (filtros[t] ??= []).push(f); return q; };
      q.select = () => q;
      q.eq = (c: string) => anota(`eq:${c}`);
      q.is = (c: string, v: unknown) => anota(`is:${c}:${v}`);
      q.maybeSingle = async () => tablas[t];
      return q;
    },
  };
  return { admin: admin as never, filtros };
}
const OK = (data: unknown): Res => ({ data, error: null });
const clase = { id: 'c1', inicio: '2026-12-20T10:00:00.000Z', tipo_clase_id: 't1', instructor_id: 'i1' };
const datos = { claseNombre: 'Reformer', marca: {}, replyTo: undefined };

function deps(over: Partial<DepsCorreoValoracion> = {}) {
  const log = { reclamos: 0, liberados: 0, enviados: [] as string[] };
  const d: DepsCorreoValoracion = {
    solicitudDeCombinacion: async () => ({ estado: 'PENDIENTE', canal: 'CORREO' }),
    reclamarEnvioCorreo: async () => { log.reclamos++; return true; },
    liberarEnvioCorreo: async () => { log.liberados++; },
    sociasOpuestas: async () => new Set<string>(),
    leerEnvio: async () => null,
    anotarEnvio: async (_a, _c, t) => t,
    abrirEnvio: async () => ({ tipo: 'valoracion-sin-confirmar' as const, marca: 'm' }),
    cerrarNoEnviada: async () => true,
    purgarEnvios: async () => {},
    situacionEnvioCorreo: async () => 'no_toca' as const,
    enviar: async p => { log.enviados.push(p.to); return { ok: true }; },
    ...over,
  };
  return { d, log };
}
const tablasOk = (extra: Record<string, Res> = {}) => ({
  studios: OK({ pedir_valoracion_por_email: true, app_pide_valoracion: true }),
  socios: OK({ nombre: 'Ana', apellidos: 'Ficticia', email: 'ana@example.test' }),
  instructores: OK({ nombre: 'Instructora' }),
  ...extra,
});
const alumna = { socio_id: 's1', solicitudId: 'sol-1' };
const tanda = '2026-12-20T12:00:00.000Z';

test('envía una vez y reclama antes de enviar', async () => {
  const { admin, filtros } = adminFalso(tablasOk());
  const { d, log } = deps();
  assert.equal(await enviarCorreoValoracionAlumna(admin, { studioId: 'st', clase, alumna, datos, tanda }, d), 1);
  assert.deepEqual(log.enviados, ['ana@example.test']);
  assert.equal(log.reclamos, 1);
  assert.ok(filtros.socios.includes('is:borrado_en:null'), 'solo fichas no borradas');
  assert.ok(filtros.socios.includes('eq:studio_id'), 'acotado al estudio');
});

test('lectura de la ficha fallida: lanza SIN consumir el reclamo (el reintento sí podrá enviar)', async () => {
  const { admin } = adminFalso(tablasOk({ socios: { data: null, error: { message: 'timeout' } } }));
  const { d, log } = deps();
  await assert.rejects(enviarCorreoValoracionAlumna(admin, { studioId: 'st', clase, alumna, datos, tanda }, d), /socios: timeout/);
  assert.equal(log.reclamos, 0);
  assert.equal(log.enviados.length, 0);
  // Reintento con la lectura ya sana: envía.
  const sano = adminFalso(tablasOk());
  assert.equal(await enviarCorreoValoracionAlumna(sano.admin, { studioId: 'st', clase, alumna, datos, tanda }, d), 1);
  assert.equal(log.enviados.length, 1);
});

test('ficha borrada o sin email: no envía ni consume el reclamo', async () => {
  for (const socios of [OK(null), OK({ nombre: 'Ana', apellidos: null, email: null })]) {
    const { admin } = adminFalso(tablasOk({ socios }));
    const { d, log } = deps();
    assert.equal(await enviarCorreoValoracionAlumna(admin, { studioId: 'st', clase, alumna, datos, tanda }, d), 0);
    assert.equal(log.reclamos, 0);
    assert.equal(log.enviados.length, 0);
  }
});

test('reclamo ya tomado (envío previo o carrera): no vuelve a enviar', async () => {
  const { admin } = adminFalso(tablasOk());
  const { d, log } = deps({ reclamarEnvioCorreo: async () => false });
  assert.equal(await enviarCorreoValoracionAlumna(admin, { studioId: 'st', clase, alumna, datos, tanda }, d), 0);
  assert.equal(log.enviados.length, 0);
});

test('solicitud ya valorada/descartada o correo apagado: no envía ni relee ni reclama', async () => {
  const { admin } = adminFalso(tablasOk());
  const a = deps({ solicitudDeCombinacion: async () => ({ estado: 'VALORADA', canal: 'CORREO' }) });
  assert.equal(await enviarCorreoValoracionAlumna(admin, { studioId: 'st', clase, alumna, datos, tanda }, a.d), 0);
  const apagado = adminFalso(tablasOk({ studios: OK({ pedir_valoracion_por_email: false, app_pide_valoracion: true }) }));
  const b = deps();
  assert.equal(await enviarCorreoValoracionAlumna(apagado.admin, { studioId: 'st', clase, alumna, datos, tanda }, b.d), 0);
  assert.equal(a.log.reclamos + b.log.reclamos + a.log.enviados.length + b.log.enviados.length, 0);
});

test('fallo del proveedor: libera solo si consta el rechazo, y lanza; si Resend no está configurado, no reintenta', async () => {
  const { admin } = adminFalso(tablasOk());
  const incierto = deps({ enviar: async () => ({ error: 'boom' }) as never });
  await assert.rejects(enviarCorreoValoracionAlumna(admin, { studioId: 'st', clase, alumna, datos, tanda }, incierto.d), /boom/);
  assert.equal(incierto.log.liberados, 0, 'sin saber si salió, el reclamo se queda');
  const f = deps({ enviar: async () => ({ error: 'boom', rechazado: true }) as never });
  await assert.rejects(enviarCorreoValoracionAlumna(admin, { studioId: 'st', clase, alumna, datos, tanda }, f.d), /boom/);
  assert.equal(f.log.liberados, 1);
  const s = deps({ enviar: async () => ({ skipped: true }) as never });
  assert.equal(await enviarCorreoValoracionAlumna(admin, { studioId: 'st', clase, alumna, datos, tanda }, s.d), 0);
  assert.equal(s.log.liberados, 0);
});

test('sin solicitudId (migración sin aplicar): envía sin reclamar', async () => {
  const { admin } = adminFalso(tablasOk());
  const { d, log } = deps();
  assert.equal(await enviarCorreoValoracionAlumna(admin, { studioId: 'st', clase, alumna: { socio_id: 's1' }, datos, tanda: new Date().toISOString() }, d), 1);
  assert.equal(log.reclamos, 0);
});
