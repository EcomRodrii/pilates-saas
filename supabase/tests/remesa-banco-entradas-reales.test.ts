// ROOM 58 · SEPA: DEVOLUCIÓN y conciliación con ficheros del banco desde sus ENTRADAS REALES (manejadores de app/api/cobros/**
// llamados en proceso con sesión de verdad) contra el Supabase local del job `calidad-rls`. Datos y ficheros del banco
// FICTICIOS (escritos según ISO 20022, de ningún banco). Esto NO valida el formato con un banco real ni envía nada.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { cifrarIbanEstudio } from '../../lib/billing/iban-cifrado.ts';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';

process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;
process.env.SEPA_CLAVE_CIFRADO = Buffer.alloc(32, 7).toString('base64'); // clave de ENSAYO (32 bytes), no es de nadie

const admin = clienteAdminLocal();
const fixtures: StudioFixture[] = [];
let C: StudioFixture, D: StudioFixture, tC: string, tD: string;
let mandatos: typeof import('../../app/api/cobros/mandatos-sepa/route.ts');
let remesas: typeof import('../../app/api/cobros/remesas/route.ts');
let envio: typeof import('../../app/api/cobros/remesas/envio/route.ts');
let banco: typeof import('../../app/api/cobros/remesas/importar-banco/route.ts');
const sufijo = randomUUID().slice(0, 8);
let n = 0;

before(async () => {
  [mandatos, remesas, envio, banco] = await Promise.all([
    import('../../app/api/cobros/mandatos-sepa/route.ts'), import('../../app/api/cobros/remesas/route.ts'),
    import('../../app/api/cobros/remesas/envio/route.ts'), import('../../app/api/cobros/remesas/importar-banco/route.ts'),
  ]);
  C = await crearStudioConPropietaria(admin); D = await crearStudioConPropietaria(admin); fixtures.push(C, D);
  tC = (await C.comoPropietaria.auth.getSession()).data.session!.access_token;
  tD = (await D.comoPropietaria.auth.getSession()).data.session!.access_token;
  await admin.from('studios').update({ sepa_acreedor_id: 'ES00ZZZ00000000', sepa_iban: cifrarIbanEstudio('ES9121000418450200051332', C.studioId, { actual: Buffer.alloc(32, 7), anterior: null, malformada: false }), sepa_iban_ultimos4: '1332', sepa_titular: 'Ficticio' }).eq('id', C.studioId);
});
after(async () => { await limpiarFixtures(admin, fixtures); });

const peticion = (token: string, metodo: string, ruta: string, json?: unknown) => new NextRequest(`http://localhost${ruta}`, {
  method: metodo, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-forwarded-for': `10.0.${Math.floor(++n / 250)}.${n % 250}` },
  body: json === undefined ? undefined : JSON.stringify(json),
});
type J = Record<string, any>;
const llamar = async (f: (r: NextRequest) => Promise<Response>, token: string, metodo: string, ruta: string, json?: unknown) => {
  const r = await f(peticion(token, metodo, ruta, json)); const t = await r.text(); let j: J = {}; try { j = JSON.parse(t); } catch { /* texto */ }
  return { status: r.status, json: j };
};
async function recibo(id: string, importe = 55) {
  const socioId = `soc-${id}`.slice(0, 60);
  let r = await admin.from('socios').insert({ id: socioId, studio_id: C.studioId, nombre: 'Clienta', apellidos: '', email: `${id}@ensayo.invalid`.slice(-60) } as never); assert.equal(r.error, null, r.error?.message);
  const m = await llamar(mandatos.POST, tC, 'POST', '/api/cobros/mandatos-sepa', { socioId, iban: 'ES91 2100 0418 4502 0005 1332', refMandato: `MND-${id}`.slice(0, 35), fechaFirma: '2026-12-01' });
  assert.ok(m.status < 300, JSON.stringify(m.json));
  r = await admin.from('recibos').insert({ id, studio_id: C.studioId, socio_id: socioId, concepto: 'Cuota de ensayo', importe, fecha_vencimiento: '2026-12-20', estado: 'EN_CURSO', metodo_cobro: 'SEPA' } as never);
  assert.equal(r.error, null, r.error?.message);
}
const estado = async (id: string) => (await admin.from('recibos').select('estado').eq('id', id).maybeSingle()).data?.estado;
const registrar = (ids: string[], msg: string) => llamar(remesas.POST, tC, 'POST', '/api/cobros/remesas', { reciboIds: ids, mensajeId: msg.slice(0, 35), xmlSha256: null, fechaCargo: null });
const importar = (contenido: string) => llamar(banco.POST, tC, 'POST', '/api/cobros/remesas/importar-banco', { contenido });
const camt = (e2e: string, importe: string, extra = '') => `<Document><BkToCstmrDbtCdtNtfctn><Ntfctn><Ntry><Amt Ccy="EUR">${importe}</Amt><CdtDbtInd>DBIT</CdtDbtInd><RvslInd>true</RvslInd><BookgDt><Dt>2026-12-24</Dt></BookgDt><NtryDtls><TxDtls><Refs><EndToEndId>${e2e}</EndToEndId></Refs><RtrInf><Rsn><Cd>AM04</Cd></Rsn></RtrInf></TxDtls></NtryDtls></Ntry></Ntfctn></BkToCstmrDbtCdtNtfctn>${extra}</Document>`;

test('ciclo: descargada ≠ enviada ≠ aceptada; solo el estudio registra el envío y solo un fichero del banco acepta o rechaza', async () => {
  const ids = { rj: `rj-${sufijo}`, ok: `ok-${sufijo}` };
  for (const id of Object.values(ids)) await recibo(id);
  const msg = `ENS-${sufijo}`;
  const reg = await registrar(Object.values(ids), msg);
  assert.equal(reg.status, 200, JSON.stringify(reg.json));
  const remesaId = reg.json.remesaId as string;
  let lec = await llamar(remesas.GET, tC, 'GET', '/api/cobros/remesas');
  assert.equal(lec.json.remesas.find((r: J) => r.id === remesaId).estado, 'DESCARGADA');
  assert.ok(!lec.json.eventos.some((e: J) => e.estado === 'ENVIADA'), 'nada «enviada» sin registro del estudio');
  const ajeno = await llamar(remesas.POST, tD, 'POST', '/api/cobros/remesas', { reciboIds: Object.values(ids), mensajeId: 'x', xmlSha256: null, fechaCargo: null });
  assert.equal(ajeno.status, 404, 'otro estudio no registra remesas con recibos ajenos');
  assert.equal((await llamar(remesas.GET, tD, 'GET', '/api/cobros/remesas')).json.remesas.length, 0, 'otro estudio no ve nada');

  assert.equal((await llamar(envio.POST, tC, 'POST', '/api/cobros/remesas/envio', { remesaId, fechaEnvio: '2026-12-19' })).status, 200);
  assert.equal((await llamar(envio.POST, tC, 'POST', '/api/cobros/remesas/envio', { remesaId, fechaEnvio: '2026-12-19' })).status, 409, 'registrar el envío dos veces no duplica');
  lec = await llamar(remesas.GET, tC, 'GET', '/api/cobros/remesas');
  assert.equal(lec.json.eventos.find((e: J) => e.estado === 'ENVIADA').origen, 'registro_manual');

  const pain = `<Document><CstmrPmtStsRpt><GrpHdr><MsgId>EST-${sufijo}</MsgId></GrpHdr><OrgnlGrpInfAndSts><OrgnlMsgId>${msg}</OrgnlMsgId><OrgnlMsgNmId>pain.008.001.02</OrgnlMsgNmId><GrpSts>ACCP</GrpSts></OrgnlGrpInfAndSts><OrgnlPmtInfAndSts>`
    + `<TxInfAndSts><OrgnlEndToEndId>${ids.ok}</OrgnlEndToEndId><TxSts>ACCP</TxSts></TxInfAndSts>`
    + `<TxInfAndSts><OrgnlEndToEndId>${ids.rj}</OrgnlEndToEndId><TxSts>RJCT</TxSts><StsRsnInf><Rsn><Cd>AC01</Cd></Rsn></StsRsnInf></TxInfAndSts></OrgnlPmtInfAndSts></CstmrPmtStsRpt></Document>`;
  const i1 = await importar(pain);
  assert.equal(i1.status, 200, JSON.stringify(i1.json)); assert.equal(i1.json.resumen.aplicadas, 2);
  assert.equal(await estado(ids.rj), 'DEVUELTO', 'rechazado por el banco: vuelve a deber');
  assert.equal(await estado(ids.ok), 'EN_CURSO', 'aceptado el fichero NO es cobrado');
  lec = await llamar(remesas.GET, tC, 'GET', '/api/cobros/remesas');
  assert.equal(lec.json.eventos.find((e: J) => e.estado === 'ACEPTADA').origen, 'fichero_banco');
  assert.equal((await importar(pain)).json.yaImportado, true, 'el mismo fichero dos veces no hace nada');
  assert.equal((await importar('<a/>')).json.codigo, 'FORMATO_NO_RECONOCIDO');
});

test('devolución (camt.054): se aplica una vez aunque llegue en otro fichero; importe distinto o EndToEndId ambiguo NO modifican nada', async () => {
  const dv = `dv-${sufijo}`; await recibo(dv); await registrar([dv], `DV-${sufijo}`);
  const a = await importar(camt(dv, '55.00'));
  assert.equal(a.json.resumen.aplicadas, 1); assert.equal(await estado(dv), 'DEVUELTO');
  const b = await importar(camt(dv, '55.00', '<!-- otro fichero, mismo hecho -->'));
  assert.deepEqual([b.json.yaImportado, b.json.resumen.aplicadas, b.json.resumen.yaAplicadas], [false, 0, 1]);
  assert.equal((await admin.from('banco_lineas').select('*', { count: 'exact', head: true }).eq('studio_id', C.studioId).eq('end_to_end_id', dv)).count, 1);

  const imp = `imp-${sufijo}`; await recibo(imp); await registrar([imp], `IMP-${sufijo}`);
  const c = await importar(camt(imp, '54.00'));
  assert.equal(c.json.resumen.aplicadas, 0); assert.equal(await estado(imp), 'EN_CURSO', 'importe incompatible: no se toca');
  assert.equal((await admin.from('banco_lineas').select('resultado').eq('studio_id', C.studioId).eq('end_to_end_id', imp)).data?.[0]?.resultado, 'IMPORTE_INCOMPATIBLE');

  const pref = `amb-${sufijo}-`.padEnd(35, 'x'); const rA = `${pref}-A`, rB = `${pref}-B`;
  await recibo(rA); await recibo(rB); await registrar([rA, rB], `AMB-${sufijo}`);
  const d = await importar(camt(pref, '55.00'));
  assert.equal(d.json.resumen.aplicadas, 0); assert.deepEqual([await estado(rA), await estado(rB)], ['EN_CURSO', 'EN_CURSO'], 'ambigua: ninguno se toca');
});
