// ROOM 58 — ciclo REAL de la remesa SEPA y conciliación con ficheros del banco, contra el servidor real (next dev) y un
// Supabase local real. Estudios, personas, IBAN y ficheros del banco FICTICIOS (escritos según ISO 20022; no son de ningún
// banco). Nada de producción, bancos ni correos. Uso: como 06 (SUPABASE_LOCAL_* y next dev en APP_URL), sobre BD con la
// migración 20261218140000:   node --experimental-strip-types supabase/verificacion/room58/08-remesas-y-banco.ts
import { createClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';

const APP = process.env.APP_URL ?? 'http://localhost:3000';
const URL_SB = process.env.SUPABASE_LOCAL_URL!, ANON = process.env.SUPABASE_LOCAL_ANON_KEY!, SRV = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY!;
const admin = createClient(URL_SB, SRV, { auth: { persistSession: false } });
const sufijo = Date.now().toString(36);
let fallos = 0;
const ok = (c: boolean, t: string, extra = '') => { console.log(`${c ? 'OK   ' : 'FALLA'} ${t}${extra ? ` — ${extra}` : ''}`); if (!c) fallos++; };

async function usuario(email: string) {
  const password = `ensayo-${sufijo}-1234`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Error(error?.message);
  const c = createClient(URL_SB, ANON, { auth: { persistSession: false } });
  const { data: s, error: e2 } = await c.auth.signInWithPassword({ email, password });
  if (e2 || !s.session) throw new Error(e2?.message);
  return { uid: data.user.id, token: s.session.access_token, cliente: c };
}
interface Cuerpo { error?: string; codigo?: string; ok?: boolean; remesaId?: string; yaImportado?: boolean; remesas?: { id: string; estado: string }[]; eventos?: { remesa_id: string; estado: string; origen: string }[]; resumen?: { aplicadas: number; yaAplicadas: number; sinRecibo: number; noAplicables: number; remesaEstado: string | null }; [k: string]: unknown }
async function api(token: string | null, metodo: string, ruta: string, cuerpo?: unknown, intento = 0): Promise<{ status: number; json: Cuerpo | null; texto: string }> {
  // La ruta limita a 10 peticiones por minuto: ante un 429 se espera y se reintenta (lo prueba, no lo esquiva: es el límite real).
  const resp = await peticion(token, metodo, ruta, cuerpo);
  if (resp.status === 429 && intento < 8) { await new Promise(r => setTimeout(r, 10_000)); return api(token, metodo, ruta, cuerpo, intento + 1); }
  return resp;
}
async function peticion(token: string | null, metodo: string, ruta: string, cuerpo?: unknown) {
  const r = await fetch(APP + ruta, { method: metodo, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
  const texto = await r.text(); let json: Cuerpo | null = null; try { json = JSON.parse(texto) as Cuerpo; } catch { /* texto plano */ }
  return { status: r.status, json, texto };
}

const C = { id: `ensayoC-${sufijo}`, email: `duena-c-${sufijo}@ensayo.invalid` }, D = { id: `ensayoD-${sufijo}`, email: `duena-d-${sufijo}@ensayo.invalid` };
const uc = await usuario(C.email), ud = await usuario(D.email);
for (const [e, u] of [[C, uc], [D, ud]] as const) {
  const { error } = await admin.from('studios').insert({ id: e.id, nombre: `Estudio ${e.id}`, plan: 'ESTUDIO', owner_auth_user_id: u.uid, email: e.email, sepa_acreedor_id: 'ES00ZZZ00000000', sepa_iban: 'ES9121000418450200051332', sepa_titular: 'Ficticio' });
  if (error) throw new Error(error.message);
}
// Tres recibos EN_CURSO de tres clientas con mandato (todo ficticio): uno se rechaza, uno se acepta, uno se devuelve después.
const ids = { rechazado: `rec-rj-${sufijo}`, aceptado: `rec-ok-${sufijo}`, devuelto: `rec-dv-${sufijo}` };
for (const [k, rid] of Object.entries(ids)) {
  const socioId = `soc-${k}-${sufijo}`;
  const s = await admin.from('socios').insert({ id: socioId, studio_id: C.id, nombre: `Clienta ${k}`, apellidos: '', email: `${k}-${sufijo}@ensayo.invalid` } as never);
  if (s.error) throw new Error(`socio ${k}: ${s.error.message}`);
  const m = await api(uc.token, 'POST', '/api/cobros/mandatos-sepa', { socioId, iban: 'ES91 2100 0418 4502 0005 1332', refMandato: `MND-${k}-${sufijo}`, fechaFirma: '2026-12-01' });
  if (m.status >= 300) throw new Error(`mandato ${k}: ${m.texto.slice(0, 200)}`);
  const r = await admin.from('recibos').insert({ id: rid, studio_id: C.id, socio_id: socioId, concepto: 'Cuota de ensayo', importe: 55, fecha_vencimiento: '2026-12-20', estado: 'EN_CURSO', metodo_cobro: 'SEPA' } as never);
  if (r.error) throw new Error(`recibo ${k}: ${r.error.message}`);
}
const lista = Object.values(ids);
const msgId = `TENTARE-ENS-${sufijo}`.slice(0, 35);

console.log('\n## 1. Generación y descarga (el servidor solo afirma lo que sabe)');
const reg = await api(uc.token, 'POST', '/api/cobros/remesas', { reciboIds: lista, mensajeId: msgId, xmlSha256: 'a'.repeat(64), fechaCargo: '2026-12-22' });
ok(reg.status === 200 && !!reg.json?.remesaId, 'registrar la remesa generada', `HTTP ${reg.status} ${reg.status !== 200 ? reg.texto.slice(0, 200) : ''}`);
const remesaId = reg.json?.remesaId ?? '';
let lec = await api(uc.token, 'GET', '/api/cobros/remesas');
ok(lec.json?.remesas?.find(r => r.id === remesaId)?.estado === 'DESCARGADA', 'estado: DESCARGADA (no «enviada»)');
ok(!(lec.json?.eventos ?? []).some(e => e.estado === 'ENVIADA'), 'ningún evento «ENVIADA» sin que el estudio lo registre');
const otra = await api(ud.token, 'POST', '/api/cobros/remesas', { reciboIds: lista, mensajeId: 'x', xmlSha256: null, fechaCargo: null });
ok(otra.status === 404, 'otro estudio no puede registrar una remesa con recibos ajenos', `HTTP ${otra.status}`);
const dLee = await api(ud.token, 'GET', '/api/cobros/remesas');
ok(dLee.status === 200 && (dLee.json?.remesas ?? []).length === 0, 'otro estudio no ve las remesas de C (aislamiento)');
const falso = await api(uc.token, 'POST', '/api/cobros/remesas/importar-banco', { contenido: '<a/>' });
ok(falso.status === 400 && falso.json?.codigo === 'FORMATO_NO_RECONOCIDO', 'un fichero que no es del banco se rechaza');

console.log('\n## 2. Registro manual del envío (no es confirmación del banco)');
const env = await api(uc.token, 'POST', '/api/cobros/remesas/envio', { remesaId, fechaEnvio: '2026-12-19', nota: 'Subida a la web del banco (ficticio)' });
ok(env.status === 200, 'registrar «la he subido al banco»', `HTTP ${env.status}`);
lec = await api(uc.token, 'GET', '/api/cobros/remesas');
const evEnv = (lec.json?.eventos ?? []).find(e => e.estado === 'ENVIADA');
ok(lec.json?.remesas?.find(r => r.id === remesaId)?.estado === 'ENVIADA' && evEnv?.origen === 'registro_manual', 'estado ENVIADA con origen «registro_manual»');
const env2 = await api(uc.token, 'POST', '/api/cobros/remesas/envio', { remesaId, fechaEnvio: '2026-12-19' });
ok(env2.status === 409, 'registrar el envío dos veces no duplica (409)', `HTTP ${env2.status}`);

console.log('\n## 3. Fichero del banco (pain.002 ficticio): acepta uno, rechaza otro');
const pain = `<Document><CstmrPmtStsRpt><GrpHdr><MsgId>EST-${sufijo}</MsgId></GrpHdr><OrgnlGrpInfAndSts><OrgnlMsgId>${msgId}</OrgnlMsgId><OrgnlMsgNmId>pain.008.001.02</OrgnlMsgNmId><GrpSts>ACCP</GrpSts></OrgnlGrpInfAndSts><OrgnlPmtInfAndSts>`
  + `<TxInfAndSts><OrgnlEndToEndId>${ids.aceptado}</OrgnlEndToEndId><TxSts>ACCP</TxSts></TxInfAndSts>`
  + `<TxInfAndSts><OrgnlEndToEndId>${ids.rechazado}</OrgnlEndToEndId><TxSts>RJCT</TxSts><StsRsnInf><Rsn><Cd>AC01</Cd></Rsn></StsRsnInf></TxInfAndSts>`
  + `<TxInfAndSts><OrgnlEndToEndId>NO-EXISTE-${sufijo}</OrgnlEndToEndId><TxSts>RJCT</TxSts></TxInfAndSts></OrgnlPmtInfAndSts></CstmrPmtStsRpt></Document>`;
const i1 = await api(uc.token, 'POST', '/api/cobros/remesas/importar-banco', { contenido: pain });
ok(i1.status === 200 && i1.json?.resumen?.aplicadas === 2 && i1.json.resumen.sinRecibo === 1, 'importación: 2 aplicadas, 1 sin recibo', JSON.stringify(i1.json?.resumen) + i1.texto.slice(0, 120));
const { data: rRj } = await admin.from('recibos').select('estado').eq('id', ids.rechazado).maybeSingle();
const { data: rOk } = await admin.from('recibos').select('estado').eq('id', ids.aceptado).maybeSingle();
ok(rRj?.estado === 'DEVUELTO', 'el recibo rechazado vuelve a deber (DEVUELTO)', JSON.stringify(rRj));
ok(rOk?.estado === 'EN_CURSO', 'el aceptado NO se da por cobrado (el banco solo aceptó el fichero)', JSON.stringify(rOk));
lec = await api(uc.token, 'GET', '/api/cobros/remesas');
const evAc = (lec.json?.eventos ?? []).find(e => e.estado === 'ACEPTADA');
ok(lec.json?.remesas?.find(r => r.id === remesaId)?.estado === 'ACEPTADA' && evAc?.origen === 'fichero_banco', 'la remesa pasa a ACEPTADA solo por el fichero del banco');
const i2 = await api(uc.token, 'POST', '/api/cobros/remesas/importar-banco', { contenido: pain });
ok(i2.status === 200 && i2.json?.yaImportado === true, 'importar el mismo fichero otra vez no hace nada (idempotente)');

console.log('\n## 4. Devolución posterior (camt.054 ficticio) y solapes');
const camt = (extra = '') => `<Document><BkToCstmrDbtCdtNtfctn><Ntfctn><Ntry><Amt Ccy="EUR">55.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RvslInd>true</RvslInd><BookgDt><Dt>2026-12-24</Dt></BookgDt><NtryDtls><TxDtls><Refs><EndToEndId>${ids.devuelto}</EndToEndId></Refs><RtrInf><Rsn><Cd>AM04</Cd></Rsn></RtrInf></TxDtls></NtryDtls></Ntry>${extra}</Ntfctn></BkToCstmrDbtCdtNtfctn></Document>`;
const i3 = await api(uc.token, 'POST', '/api/cobros/remesas/importar-banco', { contenido: camt() });
ok(i3.status === 200 && i3.json?.resumen?.aplicadas === 1, 'devolución aplicada', JSON.stringify(i3.json?.resumen) + i3.texto.slice(0, 120));
const { data: rDv } = await admin.from('recibos').select('estado').eq('id', ids.devuelto).maybeSingle();
ok(rDv?.estado === 'DEVUELTO', 'el recibo devuelto vuelve a deber', JSON.stringify(rDv));
const i4 = await api(uc.token, 'POST', '/api/cobros/remesas/importar-banco', { contenido: camt('<!-- otro fichero con el mismo hecho -->') });
ok(i4.status === 200 && i4.json?.yaImportado === false && i4.json.resumen?.yaAplicadas === 1 && i4.json.resumen.aplicadas === 0, 'un fichero distinto con el MISMO hecho no lo duplica (por línea)', JSON.stringify(i4.json?.resumen));
const { count } = await admin.from('banco_lineas').select('*', { count: 'exact', head: true }).eq('studio_id', C.id).eq('end_to_end_id', ids.devuelto);
ok(count === 1, 'una sola línea del banco registrada para ese hecho', `count=${count}`);

console.log('\n## 5. Ambigüedad, importe y atomicidad (nada se modifica ante la duda)');
async function nuevoRecibo(rid: string, importe = 55) {
  const socioId = `soc-${rid}`.slice(0, 60);
  const s = await admin.from('socios').insert({ id: socioId, studio_id: C.id, nombre: 'Clienta extra', apellidos: '', email: `${rid}@ensayo.invalid`.slice(-60) } as never);
  if (s.error) throw new Error(`socio ${rid}: ${s.error.message}`);
  const m = await api(uc.token, 'POST', '/api/cobros/mandatos-sepa', { socioId, iban: 'ES91 2100 0418 4502 0005 1332', refMandato: `MND-${rid}`.slice(0, 35), fechaFirma: '2026-12-01' });
  if (m.status >= 300) throw new Error(`mandato ${rid}: ${m.texto.slice(0, 160)}`);
  const r = await admin.from('recibos').insert({ id: rid, studio_id: C.id, socio_id: socioId, concepto: 'Cuota de ensayo', importe, fecha_vencimiento: '2026-12-20', estado: 'EN_CURSO', metodo_cobro: 'SEPA' } as never);
  if (r.error) throw new Error(`recibo ${rid}: ${r.error.message}`);
}
const camtDe = (e2e: string, importe: string, fecha = '2026-12-24') => `<Document><BkToCstmrDbtCdtNtfctn><Ntfctn><Ntry><Amt Ccy="EUR">${importe}</Amt><CdtDbtInd>DBIT</CdtDbtInd><RvslInd>true</RvslInd><BookgDt><Dt>${fecha}</Dt></BookgDt><NtryDtls><TxDtls><Refs><EndToEndId>${e2e}</EndToEndId></Refs><RtrInf><Rsn><Cd>MS03</Cd></Rsn></RtrInf></TxDtls></NtryDtls></Ntry></Ntfctn></BkToCstmrDbtCdtNtfctn></Document>`;
const estadoRecibo = async (id: string) => (await admin.from('recibos').select('estado').eq('id', id).maybeSingle()).data?.estado;

// a) importe incompatible
const rImp = `rec-imp-${sufijo}`; await nuevoRecibo(rImp);
const regImp = await api(uc.token, 'POST', '/api/cobros/remesas', { reciboIds: [rImp], mensajeId: `IMP-${sufijo}`.slice(0, 35), xmlSha256: null, fechaCargo: null });
ok(regImp.status === 200, 'remesa con un recibo de 55,00');
const iImp = await api(uc.token, 'POST', '/api/cobros/remesas/importar-banco', { contenido: camtDe(rImp, '54.00') });
ok(iImp.status === 200 && iImp.json?.resumen?.aplicadas === 0 && iImp.json.resumen.noAplicables === 1, 'devolución de 54,00 sobre un recibo de 55,00: no se aplica', JSON.stringify(iImp.json?.resumen));
ok(await estadoRecibo(rImp) === 'EN_CURSO', 'el recibo NO se modifica por un importe incompatible');
const lImp = await admin.from('banco_lineas').select('resultado').eq('studio_id', C.id).eq('end_to_end_id', rImp);
ok((lImp.data ?? []).length === 1 && lImp.data?.[0]?.resultado === 'IMPORTE_INCOMPATIBLE', 'queda la evidencia: línea IMPORTE_INCOMPATIBLE');

// b) dos recibos distintos con el mismo EndToEndId (ids largos que coinciden en los primeros 35 caracteres)
const prefijo = `amb-${sufijo}-`.padEnd(35, 'x');
const rA = `${prefijo}-A`, rB = `${prefijo}-B`;
await nuevoRecibo(rA); await nuevoRecibo(rB);
const regAmb = await api(uc.token, 'POST', '/api/cobros/remesas', { reciboIds: [rA, rB], mensajeId: `AMB-${sufijo}`.slice(0, 35), xmlSha256: null, fechaCargo: null });
ok(regAmb.status === 200, 'remesa con dos recibos cuyo EndToEndId (recortado a 35) coincide');
const iAmb = await api(uc.token, 'POST', '/api/cobros/remesas/importar-banco', { contenido: camtDe(prefijo, '55.00') });
ok(iAmb.status === 200 && iAmb.json?.resumen?.aplicadas === 0, 'devolución ambigua: no se aplica', JSON.stringify(iAmb.json?.resumen));
ok(await estadoRecibo(rA) === 'EN_CURSO' && await estadoRecibo(rB) === 'EN_CURSO', 'ninguno de los dos recibos se modifica');

// c) el mismo recibo en dos remesas (reintento): una devolución camt no dice de cuál es
const regDos = await api(uc.token, 'POST', '/api/cobros/remesas', { reciboIds: [ids.aceptado], mensajeId: `DOS-${sufijo}`.slice(0, 35), xmlSha256: null, fechaCargo: null });
ok(regDos.status === 200, 'el recibo aceptado entra también en una segunda remesa');
const iDos = await api(uc.token, 'POST', '/api/cobros/remesas/importar-banco', { contenido: camtDe(ids.aceptado, '55.00') });
ok(iDos.status === 200 && iDos.json?.resumen?.aplicadas === 0 && await estadoRecibo(ids.aceptado) === 'EN_CURSO', 'devolución de un recibo que está en dos remesas: ambigua, no se modifica');

// d) reintento tras un corte: la línea quedó PENDIENTE_APLICAR (intención escrita) pero el recibo no se tocó
const rCorte = `rec-corte-${sufijo}`; await nuevoRecibo(rCorte);
await api(uc.token, 'POST', '/api/cobros/remesas', { reciboIds: [rCorte], mensajeId: `COR-${sufijo}`.slice(0, 35), xmlSha256: null, fechaCargo: null });
const clave = createHash('sha256').update(['camt.054', rCorte, 'DEVUELTA', '2026-12-24', 5500].join('|')).digest('hex');
const pend = await admin.from('banco_lineas').insert({ studio_id: C.id, clave, importacion_id: 'imp-cortada', tipo: 'camt.054', end_to_end_id: rCorte, recibo_id: rCorte, resultado: 'PENDIENTE_APLICAR' });
ok(!pend.error, 'simulado: se escribió la intención y el proceso se cortó antes de tocar el recibo');
const iCorte = await api(uc.token, 'POST', '/api/cobros/remesas/importar-banco', { contenido: camtDe(rCorte, '55.00') });
const lCorte = await admin.from('banco_lineas').select('resultado').eq('studio_id', C.id).eq('clave', clave);
ok(iCorte.status === 200 && await estadoRecibo(rCorte) === 'DEVUELTO' && (lCorte.data ?? []).length === 1 && lCorte.data?.[0]?.resultado === 'DEVUELTO', 'el reintento completa: recibo DEVUELTO y la misma línea pasa a DEVUELTO', JSON.stringify(lCorte.data));

// e) concurrencia: el mismo hecho en ficheros distintos, a la vez (se espera a que se libere el límite de peticiones de la ruta: 10/min)
await new Promise(r => setTimeout(r, 61_000)); // vacía la ventana del límite antes de lanzarlas todas a la vez
const rConc = `rec-conc-${sufijo}`; await nuevoRecibo(rConc);
await api(uc.token, 'POST', '/api/cobros/remesas', { reciboIds: [rConc], mensajeId: `CON-${sufijo}`.slice(0, 35), xmlSha256: null, fechaCargo: null });
const tandas = await Promise.all([1, 2, 3, 4].map(n => api(uc.token, 'POST', '/api/cobros/remesas/importar-banco', { contenido: camtDe(rConc, '55.00') + `<!-- fichero ${n} -->` })));
ok(tandas.every(t => t.status === 200), 'cuatro importaciones simultáneas del mismo hecho responden 200', tandas.map(t => t.status).join(','));
const lConc = await admin.from('banco_lineas').select('resultado').eq('studio_id', C.id).eq('end_to_end_id', rConc);
ok(await estadoRecibo(rConc) === 'DEVUELTO' && (lConc.data ?? []).length === 1 && lConc.data?.[0]?.resultado !== 'PENDIENTE_APLICAR', 'un solo recibo devuelto y una sola línea cerrada', JSON.stringify(lConc.data));
const cierreMal = await admin.from('banco_lineas').update({ resultado: 'DEVUELTO' }).eq('studio_id', C.id).eq('clave', clave);
ok(!!cierreMal.error, 'una línea ya cerrada no se puede volver a modificar', cierreMal.error?.message ?? 'se permitió');

console.log('\n## 6. Auditoría e inmutabilidad');
const ev = await admin.from('remesas_sepa_eventos').update({ estado: 'GENERADA' }).eq('remesa_id', remesaId);
ok(!!ev.error, 'los eventos de la remesa no se pueden modificar', ev.error?.message ?? 'se permitió');
const bl = await admin.from('banco_lineas').delete().eq('studio_id', C.id);
ok(!!bl.error, 'las líneas del banco no se pueden borrar', bl.error?.message ?? 'se permitió');
const dir = await uc.cliente.from('remesas_sepa').update({ estado: 'PROCESADA' }).eq('id', remesaId).select();
ok(!!dir.error || (dir.data ?? []).length === 0, 'el navegador (authenticated) no puede cambiar el estado de una remesa', dir.error?.message ?? 'sin filas afectadas');
const lecD = await ud.cliente.from('remesas_sepa').select('id').eq('id', remesaId);
ok((lecD.data ?? []).length === 0, 'RLS: el otro estudio no la lee por Supabase directo');

console.log(fallos === 0 ? '\nTODO OK' : `\n${fallos} FALLO(S)`);
process.exit(fallos === 0 ? 0 : 1);
