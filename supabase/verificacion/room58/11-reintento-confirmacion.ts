// ROOM 58 — Reintento de la confirmación del acuerdo HASTA «ENVIADA» por la ruta HTTP real y por el botón de la pantalla,
// con el PROVEEDOR SIMULADO del proceso de pruebas (nada sale). Requiere next dev con:
//   DPA_CONFIRMACION_CORREO=activa DPA_CONFIRMACION_PROVEEDOR=simulado DPA_CONFIRMACION_SIMULADO_FALLOS=3
// (el simulado solo existe fuera de producción; ver lib/dpa/confirmacion.ts). Datos ficticios; texto sin valor jurídico.
// Uso: CHROMIUM=<ruta> node --experimental-strip-types supabase/verificacion/room58/11-reintento-confirmacion.ts
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { createHash, createHmac } from 'node:crypto';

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

async function estudioAal2(tag: string) {
  const email = `duena-${tag}-${sufijo}@ensayo.invalid`, password = `ensayo-${sufijo}-1234`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Error(error?.message);
  const id = `ensayo${tag}-${sufijo}`;
  const e = await admin.from('studios').insert({ id, nombre: `Estudio ${tag}`, plan: 'ESTUDIO', owner_auth_user_id: data.user.id, email, onboarding_descartado_en: new Date().toISOString(),
    razon_social: `Estudio ${tag} SL`, nif: 'B00000000', direccion: 'Calle Inventada 1, Ciudad Ficticia' });
  if (e.error) throw new Error(e.error.message);
  const s = await sesion(email, password);
  const enr = await s.c.auth.mfa.enroll({ factorType: 'totp', friendlyName: `ensayo-${sufijo}-${tag}` });
  if (enr.error || !enr.data) throw new Error(`enroll: ${enr.error?.message}`);
  const ch = await s.c.auth.mfa.challenge({ factorId: enr.data.id }); if (ch.error) throw new Error(ch.error.message);
  const ver = await s.c.auth.mfa.verify({ factorId: enr.data.id, challengeId: ch.data.id, code: totp(enr.data.totp.secret) });
  if (ver.error) throw new Error(`verify: ${ver.error.message}`);
  const sesion2 = (await s.c.auth.getSession()).data.session!;
  return { id, email, token: ver.data.access_token, sesion: sesion2, tokenAal1: s.token };
}
const TEXTO = `*** TEXTO DE ENSAYO SIN VALOR JURÍDICO (${sufijo}) ***`;
const hash = createHash('sha256').update(TEXTO, 'utf8').digest('hex');
{ const { error } = await admin.from('dpa_versiones').insert({ hash, version: `ENSAYO-REINT-${sufijo}`, texto: TEXTO, subencargados: [{ proveedor: 'ficticio' }] }); if (error) throw new Error(error.message); }
const cuerpo = { versionHash: hash, firmanteNombre: 'Persona Ficticia', firmanteCargo: 'Administradora', confirmaLectura: true, declaraRepresentacion: true };
const conf = async (id: string) => (await admin.from('dpa_confirmaciones').select('estado, intentos, proveedor, proveedor_mensaje_id, enviada_en').eq('studio_id', id)).data ?? [];
const nAcept = async (id: string) => ((await admin.from('dpa_aceptaciones').select('id').eq('studio_id', id)).data ?? []).length;
const nAud = async (id: string) => ((await admin.from('auditoria_estudio').select('id').eq('studio_id', id).eq('tabla', 'dpa_confirmaciones')).data ?? []).length;

console.log('\n## Ruta HTTP: aceptación guardada → fallo simulado → reintento → ENVIADA, un único envío');
const A = await estudioAal2('a'), B = await estudioAal2('b'), C = await estudioAal2('c');
const a0 = await api(A.token, 'POST', '/api/estudio/dpa', cuerpo);
ok(a0.status === 201 && a0.json?.confirmacion === 'FALLIDA' && (await nAcept(A.id)) === 1, 'la aceptación se guarda (201) y la confirmación queda FALLIDA por el fallo simulado', `${a0.status} ${a0.json?.confirmacion}`);
const rep = await api(A.token, 'POST', '/api/estudio/dpa', cuerpo);
ok(rep.status === 409 && rep.json?.codigo === 'YA_ACEPTADA', 'volver a aceptar sigue devolviendo YA_ACEPTADA (no se vuelve a firmar)');
// Fallos simulados del proceso, en orden: aceptación de A (1), aceptación de B (2), primer reintento de A (3).
const b0 = await api(B.token, 'POST', '/api/estudio/dpa', cuerpo);
ok(b0.status === 201 && b0.json?.confirmacion === 'FALLIDA', 'estudio B: aceptación 201 y FALLIDA', `${b0.status} ${b0.json?.confirmacion}`);
const g = await api(A.token, 'GET', '/api/estudio/dpa');
ok((g.json?.confirmacion as { estado?: string } | null)?.estado === 'FALLIDA' && g.json?.envioConfirmacionHabilitado === true, 'GET: FALLIDA y envío habilitado (lo que decide si la pantalla ofrece el botón)');
const noAal2 = await api(A.tokenAal1, 'POST', '/api/estudio/dpa/confirmacion');
ok(noAal2.status === 401 && (await conf(A.id))[0]?.estado === 'FALLIDA', 'con token aal1 el reintento se rechaza y no cambia nada', `${noAal2.status}`);
const q0 = await api(A.token, 'POST', '/api/estudio/dpa/confirmacion');
ok(q0.status === 200 && q0.json?.confirmacion === 'FALLIDA' && q0.json?.enviado === false, 'primer reintento con otro fallo simulado: 200 y sigue FALLIDA (se puede volver a intentar)', JSON.stringify(q0.json));
const q1 = await api(A.token, 'POST', '/api/estudio/dpa/confirmacion');
ok(q1.status === 200 && q1.json?.confirmacion === 'ENVIADA' && q1.json?.enviado === true, 'segundo reintento aal2 de la propietaria: 200 ENVIADA', JSON.stringify(q1.json));
for (let i = 0; i < 3; i++) await api(A.token, 'POST', '/api/estudio/dpa/confirmacion');
const cA = await conf(A.id);
ok(cA.length === 1 && cA[0]?.estado === 'ENVIADA' && cA[0]?.intentos === 3 && cA[0]?.proveedor === 'simulado' && cA[0]?.proveedor_mensaje_id === 'sim-1' && !!cA[0]?.enviada_en, 'tras tres reintentos más: ENVIADA, 3 intentos, un único mensaje simulado (sim-1), sin segundo envío', JSON.stringify(cA));
ok((await nAcept(A.id)) === 1, 'sigue habiendo UNA aceptación');
ok((await nAud(A.id)) === 2, 'la auditoría anota los dos reintentos que cambiaron intentos/estado (los posteriores sin cambio no ensucian el libro)', `${await nAud(A.id)}`);

console.log('\n## Aislamiento: otro estudio con aal2 no alcanza ni altera la confirmación ajena');
const qc = await api(C.token, 'POST', '/api/estudio/dpa/confirmacion');
ok(qc.status === 404 && qc.json?.codigo === 'SIN_ACEPTACION' && (await conf(C.id)).length === 0, 'el estudio C (sin aceptación propia) recibe 404 SIN_ACEPTACION y no se crea nada');
ok(JSON.stringify(await conf(A.id)) === JSON.stringify(cA), 'la confirmación del estudio A no cambia por la petición de C');

console.log('\n## Pantalla: botón «Reintentar confirmación» solo en FALLIDA con envío habilitado, y lleva a ENVIADA');
const clave = `sb-${new URL(URL_SB).hostname.split('.')[0]}-auth-token`;
const nav = await chromium.launch({ executablePath: process.env.CHROMIUM ?? undefined });
const ctx = await nav.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(([k, v]) => { localStorage.setItem(k, v); }, [clave, JSON.stringify(B.sesion)] as const);
const page = await ctx.newPage();
await page.goto(`${APP}/configuracion/proteccion-datos`, { waitUntil: 'networkidle', timeout: 120000 });
if (await page.getByText('Prefiero ir a mi panel').count()) { await page.getByText('Prefiero ir a mi panel').first().click(); await page.waitForLoadState('networkidle'); await page.goto(`${APP}/configuracion/proteccion-datos`, { waitUntil: 'networkidle', timeout: 120000 }); }
if (process.env.DEPURAR) { console.log(page.url(), (await page.locator('body').innerText()).slice(0, 600)); await page.screenshot({ path: process.env.DEPURAR }); }
const boton = page.getByTestId('reintentar-confirmacion-dpa');
await boton.waitFor({ timeout: 30000 }).catch(() => {});
ok(await boton.isVisible().catch(() => false), 'FALLIDA + envío habilitado: se ve «Reintentar confirmación»');
await boton.click().catch(() => {});
await page.getByText('Te hemos enviado por correo la confirmación del registro.').waitFor({ timeout: 30000 }).catch(() => {});
ok(await page.getByText('Te hemos enviado por correo la confirmación del registro.').isVisible().catch(() => false) && (await boton.count()) === 0, 'tras pulsar: la pantalla dice enviada y el botón desaparece');
const cB = await conf(B.id);
ok(cB[0]?.estado === 'ENVIADA' && cB[0]?.intentos === 2 && cB[0]?.proveedor === 'simulado' && (await nAcept(B.id)) === 1, 'BD: ENVIADA, 2 intentos, proveedor simulado, una sola aceptación', JSON.stringify(cB));
await ctx.close();
// Estudio A ya ENVIADA: sin botón.
const ctx2 = await nav.newContext({ viewport: { width: 1280, height: 900 } });
await ctx2.addInitScript(([k, v]) => { localStorage.setItem(k, v); }, [clave, JSON.stringify(A.sesion)] as const);
const p2 = await ctx2.newPage(); await p2.goto(`${APP}/configuracion/proteccion-datos`, { waitUntil: 'networkidle', timeout: 120000 });
await p2.getByTestId('estado-confirmacion-dpa').waitFor({ timeout: 30000 }).catch(() => {});
ok((await p2.getByTestId('reintentar-confirmacion-dpa').count()) === 0, 'con la confirmación ENVIADA no hay botón');
await nav.close();
void C.email;
console.log(fallos === 0 ? '\nTODO OK · proveedor simulado, nada real' : `\n${fallos} FALLO(S)`);
process.exit(fallos === 0 ? 0 : 1);
