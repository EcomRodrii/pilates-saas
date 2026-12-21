// ROOM 58 — la política vigente de doble factor NO se debilita al aceptar el acuerdo, y aceptar el acuerdo exige aal2 (política de Tentare, comprobada solo en la ruta del acuerdo); el nivel registrado es la evidencia. Servidor real + Supabase local real,
// datos ficticios, texto de ensayo sin valor jurídico. Uso: como 06 (BD con las migraciones y next dev en APP_URL).
import { createClient } from '@supabase/supabase-js';
import { createHash, createHmac, randomUUID } from 'node:crypto';

const APP = process.env.APP_URL ?? 'http://localhost:3000';
const URL_SB = process.env.SUPABASE_LOCAL_URL!, ANON = process.env.SUPABASE_LOCAL_ANON_KEY!, SRV = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY!;
const admin = createClient(URL_SB, SRV, { auth: { persistSession: false } });
const sufijo = Date.now().toString(36);
let fallos = 0;
const ok = (c: boolean, t: string, extra = '') => { console.log(`${c ? 'OK   ' : 'FALLA'} ${t}${extra ? ` — ${extra}` : ''}`); if (!c) fallos++; };

function base32(s: string): Buffer {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = ''; for (const ch of s.replace(/=+$/, '').toUpperCase()) bits += A.indexOf(ch).toString(2).padStart(5, '0');
  const out: number[] = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out);
}
function totp(secreto: string): string {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac('sha1', base32(secreto)).update(c).digest(); const o = h[h.length - 1]! & 0xf;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, '0');
}
interface Cuerpo { error?: string; codigo?: string; [k: string]: unknown }
async function api(token: string, metodo: string, ruta: string, cuerpo?: unknown) {
  const r = await fetch(APP + ruta, { method: metodo, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
  const texto = await r.text(); let json: Cuerpo | null = null; try { json = JSON.parse(texto) as Cuerpo; } catch { /* texto plano */ }
  return { status: r.status, json, texto };
}
async function sesion(email: string, password: string) {
  const c = createClient(URL_SB, ANON, { auth: { persistSession: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error || !data.session) throw new Error(error?.message);
  return { c, token: data.session.access_token };
}
async function crearEstudio(tag: string, exige: boolean) {
  const email = `duena-${tag}-${sufijo}@ensayo.invalid`, password = `ensayo-${sufijo}-1234`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Error(error?.message);
  const id = `ensayo${tag}-${sufijo}`;
  const e = await admin.from('studios').insert({ id, nombre: `Estudio ${tag}`, plan: 'ESTUDIO', owner_auth_user_id: data.user.id, email, exigir_doble_factor: exige,
    razon_social: `Estudio ${tag} SL`, nif: 'B00000000', direccion: 'Calle Inventada 1, Ciudad Ficticia' });
  if (e.error) throw new Error(e.error.message);
  return { id, email, password, uid: data.user.id };
}
const TEXTO = `*** TEXTO DE ENSAYO SIN VALOR JURÍDICO (${sufijo}) ***`;
const hash = createHash('sha256').update(TEXTO, 'utf8').digest('hex');
{ const { error } = await admin.from('dpa_versiones').insert({ hash, version: `ENSAYO-2FA-${sufijo}`, texto: TEXTO, subencargados: [{ proveedor: 'ficticio' }] }); if (error) throw new Error(error.message); }
const cuerpoAceptar = { versionHash: hash, firmanteNombre: 'Persona Ficticia', firmanteCargo: 'Administradora', confirmaLectura: true, declaraRepresentacion: true };
const aceptaciones = async (id: string) => (await admin.from('dpa_aceptaciones').select('nivel_autenticacion, email_verificado').eq('studio_id', id)).data ?? [];

console.log('\n## Perfil 1 — sin factor y el estudio NO exige doble factor: puede entrar (aal1) pero NO aceptar el acuerdo (403)');
const p1 = await crearEstudio('p1', false); const s1 = await sesion(p1.email, p1.password);
const r1 = await api(s1.token, 'POST', '/api/estudio/dpa', cuerpoAceptar);
const f1 = await aceptaciones(p1.id);
ok(r1.status === 403 && r1.json?.codigo === 'SEGUNDO_FACTOR_REQUERIDO' && f1.length === 0, 'aal1 sin factor: 403 SEGUNDO_FACTOR_REQUERIDO y no se guarda nada (la puerta global no cambia: la lectura sigue permitida)', `HTTP ${r1.status} ${JSON.stringify(f1)}`);
const g1 = await api(s1.token, 'GET', '/api/estudio/dpa'); ok(g1.status === 200, 'la lectura del acuerdo con aal1 sigue siendo 200 (política global intacta)', `HTTP ${g1.status}`);

console.log('\n## Perfil 2 — el estudio EXIGE doble factor y la persona aún no lo ha activado: NO se acepta ni se lee');
const p2 = await crearEstudio('p2', true); const s2 = await sesion(p2.email, p2.password);
const g2 = await api(s2.token, 'GET', '/api/estudio/dpa'); const r2 = await api(s2.token, 'POST', '/api/estudio/dpa', cuerpoAceptar);
ok(g2.status === 401 && r2.status === 401 && (await aceptaciones(p2.id)).length === 0, 'GET y POST rechazados (401) y no se guarda ninguna aceptación', `GET ${g2.status} POST ${r2.status}`);

console.log('\n## Perfil 3 — con factor TOTP activado: con el token aal1 NO; tras verificar (aal2) SÍ, y se registra aal2');
const p3 = await crearEstudio('p3', false); const s3 = await sesion(p3.email, p3.password);
const enr = await s3.c.auth.mfa.enroll({ factorType: 'totp', friendlyName: `ensayo-${sufijo}` });
if (enr.error || !enr.data) throw new Error(`enroll: ${enr.error?.message}`);
const ch = await s3.c.auth.mfa.challenge({ factorId: enr.data.id }); if (ch.error) throw new Error(`challenge: ${ch.error.message}`);
const ver = await s3.c.auth.mfa.verify({ factorId: enr.data.id, challengeId: ch.data.id, code: totp(enr.data.totp.secret) });
if (ver.error) throw new Error(`verify: ${ver.error.message}`);
const tokenAal2 = ver.data.access_token;
const s3b = await sesion(p3.email, p3.password);                       // sesión nueva: vuelve a aal1
const g3 = await api(s3b.token, 'GET', '/api/estudio/dpa'); const r3 = await api(s3b.token, 'POST', '/api/estudio/dpa', cuerpoAceptar);
ok(g3.status === 401 && r3.status === 401 && (await aceptaciones(p3.id)).length === 0, 'con factor activado y token aal1: 401 en lectura y aceptación (la política vigente no se debilita)', `GET ${g3.status} POST ${r3.status} ${r3.json?.codigo ?? ''}`);
const g3b = await api(tokenAal2, 'GET', '/api/estudio/dpa'); const r3b = await api(tokenAal2, 'POST', '/api/estudio/dpa', cuerpoAceptar);
const f3 = await aceptaciones(p3.id);
ok(g3b.status === 200 && r3b.status === 201 && f3[0]?.nivel_autenticacion === 'aal2', 'con token aal2: lectura 200, aceptación 201 y nivel registrado aal2', `GET ${g3b.status} POST ${r3b.status} ${JSON.stringify(f3)}`);
const d3 = await api(tokenAal2, 'GET', '/api/estudio/dpa/descarga'); const d3b = await api(s3b.token, 'GET', '/api/estudio/dpa/descarga');
ok(d3.status === 200 && d3b.status === 401, 'la descarga de la constancia también exige aal2 (200 con aal2, 401 con aal1)', `${d3.status}/${d3b.status}`);
const rls = await s3b.c.from('dpa_aceptaciones').select('id').eq('studio_id', p3.id);
ok((rls.data ?? []).length === 0, 'RLS: con el token aal1 la base de datos tampoco devuelve la aceptación (política restrictiva exige_doble_factor)');
const rls2 = await createClient(URL_SB, ANON, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${tokenAal2}` } } }).from('dpa_aceptaciones').select('id').eq('studio_id', p3.id);
ok((rls2.data ?? []).length === 1, 'RLS: con aal2 la propietaria sí la lee');
void randomUUID;

console.log('\n## Confirmación por correo: envío apagado por defecto → la aceptación queda y la confirmación PENDIENTE (nada sale)');
const c3 = (await admin.from('dpa_confirmaciones').select('estado, intentos').eq('studio_id', p3.id)).data ?? [];
ok(r3b.json?.confirmacion === 'PENDIENTE' && c3.length === 1 && c3[0]?.estado === 'PENDIENTE' && c3[0]?.intentos === 0, 'la respuesta y la tabla dicen PENDIENTE, sin intentos (no se llamó a ningún proveedor)', `${r3b.json?.confirmacion} ${JSON.stringify(c3)}`);
const g3c = await api(tokenAal2, 'GET', '/api/estudio/dpa');
ok((g3c.json?.confirmacion as { estado?: string } | null)?.estado === 'PENDIENTE', 'la pantalla (GET) recibe el estado PENDIENTE', JSON.stringify(g3c.json?.confirmacion));

console.log('\n## Reintento de la confirmación: solo propietaria con aal2 del mismo estudio; apagado no llama a nadie; queda auditado');
const q1 = await api(s1.token, 'POST', '/api/estudio/dpa/confirmacion');
const q2 = await api('', 'POST', '/api/estudio/dpa/confirmacion');
const q3 = await api(s3b.token, 'POST', '/api/estudio/dpa/confirmacion');
ok(q1.status === 403 && q1.json?.codigo === 'SEGUNDO_FACTOR_REQUERIDO' && q2.status === 401 && q3.status === 401, 'aal1 sin factor → 403, sin sesión → 401, con factor y token aal1 → 401', `${q1.status}/${q2.status}/${q3.status}`);
const q4 = await api(tokenAal2, 'POST', '/api/estudio/dpa/confirmacion');
const c4 = (await admin.from('dpa_confirmaciones').select('estado, intentos').eq('studio_id', p3.id)).data ?? [];
ok(q4.status === 200 && q4.json?.confirmacion === 'PENDIENTE' && q4.json?.enviado === false && c4.length === 1 && c4[0]?.intentos === 0 && (await aceptaciones(p3.id)).length === 1, 'aal2 de la propietaria: 200, sigue PENDIENTE (envío apagado), sin intentos y sin segunda aceptación', `${q4.status} ${JSON.stringify(q4.json)} ${JSON.stringify(c4)}`);
const au = (await admin.from('auditoria_estudio').select('id').eq('studio_id', p3.id).eq('tabla', 'dpa_confirmaciones')).data ?? [];
ok(au.length === 0, 'sin cambio de estado no se anota nada (el envío está apagado); el cambio real lo prueba el ensayo de BD', `${au.length}`);

console.log(fallos === 0 ? '\nTODO OK' : `\n${fallos} FALLO(S)`);
process.exit(fallos === 0 ? 0 : 1);
