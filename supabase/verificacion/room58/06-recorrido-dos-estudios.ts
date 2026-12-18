// ROOM 58 — recorrido de extremo a extremo con DOS estudios FICTICIOS contra el servidor REAL (next dev) y un Supabase
// LOCAL REAL (no el esquema mínimo). Datos inventados; nada de producción, correo ni cobros. NO aprueba ningún acuerdo real.
// Uso: SUPABASE_LOCAL_* y NEXT_PUBLIC_SUPABASE_URL/… como en el CI, `next dev` en APP_URL (por defecto http://localhost:3000):
//   node --experimental-strip-types supabase/verificacion/room58/06-recorrido-dos-estudios.ts
import { createClient } from '@supabase/supabase-js';
import { createHash, createHmac } from 'node:crypto';
import { construirRemesa } from '../../../lib/sepa-19-14.ts';
import { textoDescarga } from '../../../lib/dpa/reglas.ts';

const APP = process.env.APP_URL ?? 'http://localhost:3000';
const URL_SB = process.env.SUPABASE_LOCAL_URL!, ANON = process.env.SUPABASE_LOCAL_ANON_KEY!, SRV = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY!;
const admin = createClient(URL_SB, SRV, { auth: { persistSession: false } });
const sufijo = Date.now().toString(36);
let fallos = 0;
const ok = (c: boolean, t: string, extra = '') => { console.log(`${c ? 'OK   ' : 'FALLA'} ${t}${extra ? ` — ${extra}` : ''}`); if (!c) fallos++; };

function base32(x: string): Buffer {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = ''; for (const ch of x.replace(/=+$/, '').toUpperCase()) bits += A.indexOf(ch).toString(2).padStart(5, '0');
  const out: number[] = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out);
}
function totp(secreto: string): string {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac('sha1', base32(secreto)).update(c).digest(); const o = h[h.length - 1]! & 0xf;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, '0');
}
// Aceptar el acuerdo exige doble factor (aal2): la cuenta de ensayo activa un TOTP real y verifica; `token` es aal2.
async function usuario(email: string) {
  const password = `ensayo-${sufijo}-1234`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Error(error?.message);
  const c = createClient(URL_SB, ANON, { auth: { persistSession: false } });
  const { data: s, error: e2 } = await c.auth.signInWithPassword({ email, password });
  if (e2 || !s.session) throw new Error(e2?.message);
  const enr = await c.auth.mfa.enroll({ factorType: 'totp', friendlyName: `ensayo-${sufijo}` });
  if (enr.error || !enr.data) throw new Error(`enroll: ${enr.error?.message}`);
  const ch = await c.auth.mfa.challenge({ factorId: enr.data.id }); if (ch.error) throw new Error(`challenge: ${ch.error.message}`);
  const ver = await c.auth.mfa.verify({ factorId: enr.data.id, challengeId: ch.data.id, code: totp(enr.data.totp.secret) });
  if (ver.error) throw new Error(`verify: ${ver.error.message}`);
  return { uid: data.user.id, token: ver.data.access_token };
}
/** Lo que de verdad se lee de las respuestas de la app en este recorrido (el resto llega como `unknown`). */
interface Cuerpo {
  codigo?: string; error?: string; bloquearMenores?: boolean; saludDesactivada?: boolean; iaDesactivada?: boolean;
  mandatos?: Parameters<typeof construirRemesa>[0]["mandatosVigentes"]; aceptadaLaVigente?: boolean; vigente?: { hash?: string };
  [clave: string]: unknown;
}
async function api(token: string | null, metodo: string, ruta: string, cuerpo?: unknown) {
  const r = await fetch(APP + ruta, { method: metodo, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
  const texto = await r.text(); let json: Cuerpo | null = null; try { json = JSON.parse(texto) as Cuerpo; } catch { /* texto plano */ }
  return { status: r.status, json, texto };
}

// ── Dos estudios ficticios ──────────────────────────────────────────────────
const A = { id: `ensayoA-${sufijo}`, email: `duena-a-${sufijo}@ensayo.invalid` }, B = { id: `ensayoB-${sufijo}`, email: `duena-b-${sufijo}@ensayo.invalid` };
const ua = await usuario(A.email), ub = await usuario(B.email);
for (const [e, u, n] of [[A, ua, 'Estudio Ficticio A'], [B, ub, 'Estudio Ficticio B']] as const) {
  const { error } = await admin.from('studios').insert({ id: e.id, nombre: n, plan: 'ESTUDIO', owner_auth_user_id: u.uid, email: e.email,
    sepa_acreedor_id: 'ES00ZZZ00000000', sepa_iban: 'ES9121000418450200051332', sepa_titular: n,
    // B NO tiene datos legales completos a propósito: no debe poder aceptar el acuerdo.
    ...(e === A ? { razon_social: 'Estudio Ficticio A SL', nif: 'B00000000', direccion: 'Calle Inventada 1, Ciudad Ficticia' } : {}) });
  if (error) throw new Error(error.message);
}

console.log('\n## 1. ALTA MÍNIMA (portal público, solo nombre + correo de la cuenta; sin teléfono, sin apellidos)');
async function altaPortal(est: typeof A, mayor?: boolean) {
  const u = await usuario(`socia-${est.id}-${Math.random().toString(36).slice(2, 7)}@ensayo.invalid`);
  const id = `socio-${est.id}-${Math.random().toString(36).slice(2, 7)}`;
  const r = await api(u.token, 'POST', `/api/public/socio?studioId=${est.id}`, {
    accion: 'registrar', studioId: est.id, id, nombre: 'Clienta Ficticia',
    aceptacion: { fecha: new Date().toISOString(), firma: 'Clienta Ficticia', versionTexto: 'texto de ensayo' }, ...(mayor === undefined ? {} : { mayorDeEdad: mayor }),
  });
  return { r, id };
}
const a1 = await altaPortal(A);
ok(a1.r.status === 200, 'A (control apagado): alta con solo nombre', `HTTP ${a1.r.status} ${a1.r.status !== 200 ? a1.r.texto.slice(0, 200) : ''}`);
if (a1.r.status === 200) {
  const { data: f } = await admin.from('socios').select('nombre, email, telefono, apellidos').eq('id', a1.id).maybeSingle();
  ok(!!f?.nombre && !!f?.email && !f?.telefono, 'la ficha se guardó con nombre y correo, sin teléfono', JSON.stringify(f));
}

console.log('\n## 2. CONTROLES por estudio (opt-in, A activa, B no)');
const g0 = await api(ua.token, 'GET', '/api/estudio/politica-datos');
ok(g0.status === 200 && g0.json && Object.values(g0.json).every(v => v === false), 'por defecto todo apagado', JSON.stringify(g0.json));
const sinConfirmar = await api(ua.token, 'PUT', '/api/estudio/politica-datos', { bloquearMenores: true });
ok(sinConfirmar.status >= 400 && sinConfirmar.status < 500, 'activar «no admitir menores» exige confirmar que es comprobación declarada', `HTTP ${sinConfirmar.status}`);
const activa = await api(ua.token, 'PUT', '/api/estudio/politica-datos', { bloquearMenores: true, confirmaComprobacionEdad: true, saludDesactivada: true, iaDesactivada: true, exigirEvidenciaMandato: true });
ok(activa.status === 200 && activa.json?.bloquearMenores === true && activa.json?.saludDesactivada === true && activa.json?.iaDesactivada === true, 'A activa menores, salud, IA y evidencia (lo que devuelve la base)', JSON.stringify(activa.json));
const gB = await api(ub.token, 'GET', '/api/estudio/politica-datos');
ok(gB.status === 200 && gB.json?.bloquearMenores === false && gB.json?.saludDesactivada === false, 'B sigue apagado (aislamiento)', JSON.stringify(gB.json));
const cruzado = await api(ub.token, 'PUT', '/api/estudio/politica-datos', { studioId: A.id, bloquearMenores: false });
const gA2 = await api(ua.token, 'GET', '/api/estudio/politica-datos');
ok(gA2.json?.bloquearMenores === true, 'B no puede cambiar el ajuste de A', `PUT de B → HTTP ${cruzado.status}`);
const sinDeclarar = await altaPortal(A);
ok(sinDeclarar.r.status === 422 && sinDeclarar.r.json?.codigo === 'EDAD_NO_DECLARADA', 'A: alta sin declarar 18+ → 422 EDAD_NO_DECLARADA', `HTTP ${sinDeclarar.r.status}`);
const menor = await altaPortal(A, false);
ok(menor.r.status === 422 && menor.r.json?.codigo === 'MENOR_DE_EDAD', 'A: alta declarando ser menor → 422 MENOR_DE_EDAD', `HTTP ${menor.r.status}`);
const mayor = await altaPortal(A, true);
ok(mayor.r.status === 200, 'A: alta declarando 18+ → permitida', `HTTP ${mayor.r.status}`);
const enB = await altaPortal(B);
ok(enB.r.status === 200, 'B (control apagado): alta sin declarar sigue permitida', `HTTP ${enB.r.status}`);
const { count: huerfanas } = await admin.from('socios').select('id', { count: 'exact', head: true }).in('id', [sinDeclarar.id, menor.id]);
ok(huerfanas === 0, 'los rechazados no dejaron ficha');
// Salud: escritura directa como la propietaria (navegador) sobre un estudio con salud desactivada
const cA = createClient(URL_SB, ANON, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${ua.token}` } } });
const iaA = await api(ua.token, 'POST', '/api/migracion/analizar', { filas: [] });
ok(iaA.status === 403 && iaA.json?.codigo === 'IA_DESACTIVADA', 'A (IA desactivada): la IA que lee datos de clientas responde 403 IA_DESACTIVADA', `HTTP ${iaA.status}`);
const iaA2 = await api(ua.token, 'POST', '/api/ai/recomendacion', {});
ok(iaA2.status === 403, 'A: /api/ai/recomendacion también se corta (403)', `HTTP ${iaA2.status} ${iaA2.json?.codigo ?? iaA2.json?.error ?? ''}`);
const iaB = await api(ub.token, 'POST', '/api/migracion/analizar', { filas: [] });
ok(iaB.json?.codigo !== 'IA_DESACTIVADA', 'B (IA no desactivada): no se corta por este control', `HTTP ${iaB.status}`);
const salud = await cA.from('condiciones_salud').insert({ id: `cs-${sufijo}`, studio_id: A.id, socio_id: mayor.id } as never);
ok(!!salud.error, 'A (salud desactivada): escribir un dato de salud nuevo desde el navegador se rechaza', salud.error?.message ?? 'se permitió');
const saludSrv = await admin.from('condiciones_salud').insert({ id: `cs2-${sufijo}`, studio_id: A.id, socio_id: mayor.id } as never);
ok(!!saludSrv.error, 'A: tampoco por servidor (service_role)', saludSrv.error?.message ?? 'se permitió');

console.log('\n## 3. MANDATO → REMESA → DEVOLUCIÓN SIMULADA (estudio A, IBAN de ejemplo ficticio)');
const sociaId = mayor.id;
const sinEv = await api(ua.token, 'POST', '/api/cobros/mandatos-sepa', { socioId: sociaId, iban: 'ES91 2100 0418 4502 0005 1332', refMandato: `MND-ENSAYO-${sufijo}`, fechaFirma: '2026-12-01' });
ok(sinEv.status >= 200 && sinEv.status < 300, 'alta del mandato (sin evidencia)', `HTTP ${sinEv.status} ${sinEv.status >= 300 ? sinEv.texto.slice(0, 160) : ''}`);
const rem0 = await api(ua.token, 'GET', '/api/cobros/mandatos-sepa/remesa');
ok(rem0.status === 409 && rem0.json?.codigo === 'MANDATOS_SIN_EVIDENCIA', 'A exige evidencia: la remesa se BLOQUEA sin ella (409)', `HTTP ${rem0.status}`);
const conEv = await api(ua.token, 'POST', '/api/cobros/mandatos-sepa', { socioId: sociaId, iban: 'ES91 2100 0418 4502 0005 1332', refMandato: `MND-ENSAYO-${sufijo}`, fechaFirma: '2026-12-01', evidenciaTipo: 'PAPEL_FIRMADO_ARCHIVADO', evidenciaReferencia: 'Archivador ficticio 1' });
ok(conEv.status >= 200 && conEv.status < 300, 'registrar la evidencia del mandato', `HTTP ${conEv.status} ${conEv.status >= 300 ? conEv.texto.slice(0, 160) : ''}`);
const rem1 = await api(ua.token, 'GET', '/api/cobros/mandatos-sepa/remesa');
ok(rem1.status === 200 && rem1.json?.mandatos?.length === 1, 'con evidencia vigente la remesa devuelve el mandato', `HTTP ${rem1.status}`);
const reciboId = `rec-${sufijo}`;
await admin.from('recibos').insert({ id: reciboId, studio_id: A.id, socio_id: sociaId, concepto: 'Cuota de ensayo', importe: 55, fecha_vencimiento: '2026-12-20', estado: 'PENDIENTE', metodo_cobro: 'SEPA' } as never);
if (rem1.json?.mandatos) {
  const r = construirRemesa({ acreedor: { nombre: 'Estudio Ficticio A', titular: 'Estudio Ficticio A', iban: 'ES9121000418450200051332', idAcreedor: 'ES00ZZZ00000000' },
    recibosPendientes: [{ id: reciboId, socioId: sociaId, importe: 55, concepto: 'Cuota de ensayo' }], mandatosVigentes: rem1.json.mandatos, nombreSocio: () => 'Clienta Ficticia',
    msgId: `ENSAYO-${sufijo}`.slice(0, 35), creDtTm: '2026-12-18T10:00:00', fechaCobro: '2026-12-22' });
  ok(r.nAdeudos === 1 && r.xml.includes('pain.008.001.02') && r.xml.includes(`MND-ENSAYO-${sufijo}`) && r.xml.includes('ES9121000418450200051332'), 'XML 19.14 generado: 1 adeudo, con la referencia del mandato y el IBAN', `${r.xml.length} bytes`);
}
await admin.from('recibos').update({ estado: 'EN_CURSO' }).eq('id', reciboId); // lo que hace el panel al marcar la remesa como enviada (simulado)
const dev = await api(ua.token, 'POST', '/api/cobros/marcar-devuelto', { reciboId, desde: 'EN_CURSO' });
ok(dev.status === 200, 'devolución simulada del banco: recibo marcado como devuelto', `HTTP ${dev.status} ${dev.status !== 200 ? dev.texto.slice(0, 200) : ''}`);
const { data: recDev } = await admin.from('recibos').select('estado, fecha_devolucion').eq('id', reciboId).maybeSingle();
ok(recDev?.estado === 'DEVUELTO', 'el recibo queda DEVUELTO (deuda de la clienta)', JSON.stringify(recDev));
const { data: mand } = await admin.from('mandatos_sepa').select('estado, evidencia_tipo').eq('socio_id', sociaId).maybeSingle();
ok(mand?.evidencia_tipo === 'PAPEL_FIRMADO_ARCHIVADO', 'la evidencia del mandato sigue intacta tras la devolución', JSON.stringify(mand));
const { count: hist } = await admin.from('mandatos_sepa_historial').select('id', { count: 'exact', head: true }).eq('studio_id', A.id);
ok((hist ?? 0) >= 1, 'historial del mandato conservado', `${hist} filas`);
const aislado = await api(ub.token, 'GET', '/api/cobros/mandatos-sepa/remesa');
ok(aislado.status === 200 && (aislado.json?.mandatos?.length ?? 0) === 0, 'B no ve nada de los mandatos de A');
console.log('   NO simulado aquí: importación de ficheros de devoluciones del banco y conciliación (no existen en el producto).');

console.log('\n## 4. ACUERDO: sin versión → aceptar → descargar (texto INEQUÍVOCAMENTE FICTICIO)');
const sinVer = await api(ua.token, 'POST', '/api/estudio/dpa', { versionHash: 'x'.repeat(64), firmanteNombre: 'Ana Ficticia', firmanteCargo: 'Administradora', confirmaLectura: true, declaraRepresentacion: true });
ok(sinVer.status === 409 && sinVer.json?.codigo === 'SIN_VERSION_PUBLICADA', 'sin versión publicada no se puede aceptar (409)', `HTTP ${sinVer.status} ${sinVer.json?.codigo ?? ''}`);
const sinAcept = await api(ua.token, 'GET', '/api/estudio/dpa/descarga');
ok(sinAcept.status === 404, 'sin aceptación no hay descarga (404)', `HTTP ${sinAcept.status}`);
const TEXTO = `*** TEXTO DE ENSAYO SIN VALOR JURÍDICO (${sufijo}) ***\nCláusula ficticia 1: «ñandú» y €.`;
const hash = createHash('sha256').update(TEXTO, 'utf8').digest('hex');
const ver = { hash, version: `ENSAYO-${sufijo}-no-juridico`, texto: TEXTO, subencargados: [{ proveedor: 'Proveedor ficticio', ubicacion: 'sin verificar' }] };
const { error: eV } = await admin.from('dpa_versiones').insert(ver); if (eV) throw new Error(eV.message);
const vigente = await api(ua.token, 'GET', '/api/estudio/dpa');
ok(vigente.status === 200 && vigente.json?.vigente?.hash === hash && vigente.json?.aceptadaLaVigente === false, 'la propietaria ve la versión vigente (sin aceptar)', `HTTP ${vigente.status}`);
const lecturaB = await api(ub.token, 'POST', '/api/estudio/dpa', { versionHash: hash, firmanteNombre: 'Beatriz Ficticia', firmanteCargo: 'Gerente', confirmaLectura: true, declaraRepresentacion: true });
ok(lecturaB.status === 422 && lecturaB.json?.codigo === 'FALTAN_DATOS_DEL_ESTUDIO', 'B (sin razón social/NIF/domicilio) no puede aceptar (422)', `HTTP ${lecturaB.status}`);
const sinLeer = await api(ua.token, 'POST', '/api/estudio/dpa', { versionHash: hash, firmanteNombre: 'Ana Ficticia', firmanteCargo: 'Administradora', declaraRepresentacion: true });
const sinDecl = await api(ua.token, 'POST', '/api/estudio/dpa', { versionHash: hash, firmanteNombre: 'Ana Ficticia', firmanteCargo: 'Administradora', confirmaLectura: true });
ok(sinDecl.status === 400 && sinDecl.json?.codigo === 'FALTA_DECLARACION_REPRESENTACION', 'sin marcar la declaración de representación no se acepta (400)', `HTTP ${sinDecl.status}`);
ok(sinLeer.status >= 400 && sinLeer.status < 500, 'sin confirmar la lectura no se acepta', `HTTP ${sinLeer.status}`);
const acepta = await api(ua.token, 'POST', '/api/estudio/dpa', { versionHash: hash, firmanteNombre: 'Ana Ficticia', firmanteCargo: 'Administradora', confirmaLectura: true, declaraRepresentacion: true });
ok(acepta.status === 201, 'A acepta la versión de ensayo (201)', `HTTP ${acepta.status} ${acepta.status !== 201 ? acepta.texto.slice(0, 200) : ''}`);
const otra = await api(ua.token, 'POST', '/api/estudio/dpa', { versionHash: hash, firmanteNombre: 'Ana Ficticia', firmanteCargo: 'Administradora', confirmaLectura: true, declaraRepresentacion: true });
ok(otra.status === 409, 'segunda aceptación de la misma versión → 409', `HTTP ${otra.status}`);
const desc = await api(ua.token, 'GET', '/api/estudio/dpa/descarga');
const { data: fila } = await admin.from('dpa_aceptaciones').select('*').eq('studio_id', A.id).maybeSingle();
const { data: vfila } = await admin.from('dpa_versiones').select('*').eq('hash', hash).maybeSingle();
ok(desc.status === 200 && !!fila && !!vfila && desc.texto === textoDescarga(fila as never, vfila as never), 'la descarga es byte a byte la constancia + texto + subencargados guardados', `HTTP ${desc.status}, ${desc.texto.length} bytes`);
ok(desc.texto.includes(TEXTO) && desc.texto.includes(hash) && desc.texto.includes(fila?.id ?? '¿'), 'conserva el texto, la huella y el identificador exactos');
ok(fila?.nivel_autenticacion === 'aal2' && fila?.email_verificado === true && !!fila?.declaracion_representacion?.startsWith('Declaro que dispongo de facultades'), 'la aceptación guarda la declaración marcada, el correo verificado y el nivel de autenticación (aal2: la aceptación exige doble factor)', `${fila?.nivel_autenticacion} · ${fila?.email_firmante}`);
const descB = await api(ub.token, 'GET', '/api/estudio/dpa/descarga');
ok(descB.status === 404, 'B no puede descargar la aceptación de A (404)', `HTTP ${descB.status}`);
const anon = await api(null, 'GET', '/api/estudio/dpa/descarga');
ok(anon.status === 401, 'sin sesión → 401', `HTTP ${anon.status}`);

console.log('\n## 5. BAJA del estudio A: la evidencia se conserva y el estudio no se borra');
const baja = await admin.from('studios').update({ contrato_terminado_en: new Date().toISOString(), subscription_status: 'canceled' }).eq('id', A.id);
ok(!baja.error, 'baja lógica (contrato terminado)', baja.error?.message ?? '');
const delSt = await admin.from('studios').delete().eq('id', A.id);
ok(!!delSt.error, 'borrar el estudio se rechaza mientras exista la aceptación', delSt.error?.message ?? 'se borró');
const { count: quedan } = await admin.from('dpa_aceptaciones').select('id', { count: 'exact', head: true }).eq('studio_id', A.id);
const updAc = await admin.from('dpa_aceptaciones').update({ firmante_nombre: 'otro' }).eq('studio_id', A.id);
ok(quedan === 1 && !!updAc.error, 'la aceptación sigue y es inmutable', updAc.error?.message ?? 'se modificó');
const { data: sigue } = await admin.from('studios').select('id').eq('id', A.id).maybeSingle();
ok(sigue?.id === A.id, 'el estudio A sigue existiendo');

console.log(`\n${fallos === 0 ? 'TODO OK' : `${fallos} FALLO(S)`} · datos ficticios · ensayo, no la aprobación del acuerdo real`);
process.exit(fallos === 0 ? 0 : 1);
