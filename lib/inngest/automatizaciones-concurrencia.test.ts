import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Resend } from 'resend';
import type { AutomationRule, Socio } from '../types.ts';

// Dos ejecuciones a la vez (el cron y «Ejecutar ahora») de un estudio con la
// misma regla creada dos veces: un solo correo y un solo log.

process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://supabase.test';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'anon';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'service';
process.env.OAUTH_STATE_SECRET ||= 'secreto-de-test';

test('copias de una regla en ejecuciones simultáneas: un correo, un log', async (t) => {
  // `automation_logs` de mentira: upsert por id, como su PRIMARY KEY.
  const logs = new Map<string, { resultado: string }>();
  const fetchReal = globalThis.fetch;
  t.after(() => { globalThis.fetch = fetchReal; });
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    assert.match(String(url), /\/rest\/v1\/automation_logs/);
    const fila = JSON.parse(String(init?.body)) as { id: string; resultado: string };
    for (const f of [fila].flat()) logs.set(f.id, f);
    return new Response(null, { status: 201 });
  }) as typeof fetch;

  // Resend de mentira con su contrato de idempotencia: en curso → 409
  // `concurrent_idempotent_requests`; terminado → la misma respuesta sin reenviar.
  const enviados: string[] = [];
  const claves = new Map<string, { cuerpo: string; hecho: boolean }>();
  const resend = { emails: { send: async (cuerpo: unknown, opts?: { idempotencyKey?: string }) => {
    const clave = opts!.idempotencyKey!;
    const previo = claves.get(clave);
    if (previo && !previo.hecho) return { data: null, error: { name: 'concurrent_idempotent_requests', message: 'en curso' } };
    if (previo) {
      return previo.cuerpo === JSON.stringify(cuerpo)
        ? { data: { id: clave }, error: null }
        : { data: null, error: { name: 'invalid_idempotent_request', message: 'otro cuerpo' } };
    }
    const nuevo = { cuerpo: JSON.stringify(cuerpo), hecho: false };
    claves.set(clave, nuevo);
    await new Promise((r) => setTimeout(r, 30));
    nuevo.hecho = true;
    enviados.push(clave);
    return { data: { id: clave }, error: null };
  } } } as unknown as Resend;

  const { computeAutomationCandidatos } = await import('../engines/automation-engine.ts');
  const { procesarCandidato } = await import('./automatizaciones.ts');
  const { marcaCorreoDesde } = await import('../emails/estudio/marca-correo.ts');
  const ahora = new Date('2026-07-15T07:00:00.000Z');
  const regla = (id: string, activa = true): AutomationRule => ({
    id, studioId: 'e1', nombre: 'Seguimiento', descripcion: '', icono: '', trigger: 'NUEVA_SOCIA', condicion: {}, pasos: [],
    activa, ejecutadaVeces: 0, ultimaEjecucion: null, creadaEn: `2026-01-01T00:00:0${id}.000Z`,
  });
  const socia = { id: 'n1', studioId: 'e1', nombre: 'Ana', apellidos: 'P', email: 'ana@tentare.app', fechaAlta: '2026-07-12', activo: true } as Socio;
  const candidatos = (reglas: AutomationRule[]) => computeAutomationCandidatos({
    automationRules: reglas, automationLogs: [], automationLogsHistorico: [], socios: [socia], reservas: [], recibos: [],
    sesiones: [], tiposClase: [], suscripciones: [], planesTarifa: [],
    consentimientosMarketing: new Map([['n1', 'texto']]), textoConsentimientoVigente: 'texto',
  }, ahora);
  const opts = {
    studioId: 'e1', studioNombre: 'Estudio', conIA: false, marca: marcaCorreoDesde({} as never, 'Estudio'),
    nowISO: ahora.toISOString(), dry: false, resend, whatsapp: null,
  };

  // La segunda ejecución lee las reglas en otro orden y con la copia antigua ya apagada.
  const tandas = [candidatos([regla('1'), regla('2')]), candidatos([regla('2'), regla('1', false)])];
  assert.deepEqual(tandas.map((c) => c.length), [1, 1]);
  const resultados = await Promise.all(tandas.flat().map((c) => procesarCandidato(c, opts)));

  assert.equal(enviados.length, 1);
  assert.equal(logs.size, 1);
  assert.deepEqual(resultados.map((l) => l.resultado), ['EJECUTADO', 'EJECUTADO']);
  assert.equal([...logs.values()][0].resultado, 'EJECUTADO');
});
