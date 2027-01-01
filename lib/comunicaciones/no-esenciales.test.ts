// «Solo lo esencial», probado en cada emisor REAL. Red simulada: `fetch` hacia Resend y el transporte SMTP se
// sustituyen; no sale ningún correo y cualquier otro host revienta el test. Cuentas y direcciones ficticias.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CLAVE_SOLO_ESENCIALES, permisoComercialPorCorreo, permisoNoEsencial } from './no-esenciales.ts';

const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const base = RAIZ + specifier.slice(2);
      for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`]) {
        if (existsSync(c) && statSync(c).isFile()) return nextResolve(pathToFileURL(c).href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

process.env.RESEND_API_KEY = 're_prueba_ficticia';
process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = 'publica-ficticia';
process.env.VAPID_PRIVATE_KEY = 'privada-ficticia';
process.env.PROSPECCION_ACTIVA = '1';
process.env.SPACEMAIL_USER = 'buzon@correo-ficticio.es';
process.env.SPACEMAIL_PASSWORD = 'ficticia';

const enviados: string[] = [];
/** Lo que debe pasar en el primer intento: Resend responde 429 y, entretanto, ocurre esto. */
let alSaturar: (() => void) | null = null;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith('https://api.resend.com/')) throw new Error(`host inesperado en el test: ${url}`);
  if (alSaturar) {
    alSaturar();
    alSaturar = null;
    return new Response(JSON.stringify({ name: 'rate_limit_exceeded', message: 'x' }), { status: 429, headers: { 'content-type': 'application/json' } });
  }
  enviados.push(...(JSON.parse(String(init?.body)) as { to: string[] }).to);
  return new Response(JSON.stringify({ id: 're_1' }), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;
const nodemailer = (await import('nodemailer')).default;
nodemailer.createTransport = (() => ({ sendMail: async (m: { to: string }) => { enviados.push(m.to); } })) as never;
beforeEach(() => { enviados.length = 0; alSaturar = null; });

const { enviarEmailInformeMensual } = await import('../emails/resumen-semanal-server.ts');
const { enviarCorreoRecuperacion } = await import('../emails/recuperacion-server.ts');
const { enviarCorreoAlta, enviarRecordatorioAlta } = await import('../emails/embudo-alta-server.ts');
const { CANALES } = await import('../notifications/channels.ts');
const { EVENTOS } = await import('../notifications/eventos.ts');
const { enviarProspeccion } = await import('../marketing/prospeccion-smtp.ts');
const { recuperarEstudios } = await import('../activacion/recuperacion-servidor.ts');

type Cuenta = { id: string; email: string; app_metadata: Record<string, unknown> };
const pide: Cuenta = { id: 'u-pide', email: 'pide@correo-ficticio.es', app_metadata: { role: 'x', [CLAVE_SOLO_ESENCIALES]: true } };
const otra: Cuenta = { id: 'u-otra', email: 'otra@correo-ficticio.es', app_metadata: {} };

/** `cuentas` responde por id; `u-error` falla, `u-lanza` revienta y cualquier otro id da `user: null`. */
function admin(tablas: Record<string, unknown> = {}, cuentas: Cuenta[] = [pide, otra]) {
  const apuntes: { tabla: string; op: string }[] = [];
  const consultas: string[] = [];
  const cadena = (tabla: string) => {
    let op = 'select';
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'order', 'limit', 'is', 'in', 'ilike']) q[m] = () => q;
    for (const m of ['insert', 'update', 'delete']) q[m] = () => { op = m; apuntes.push({ tabla, op: m }); return q; };
    const resultado = () => ({ data: op === 'insert' ? { id: 'caso' } : tablas[tabla] ?? [], error: null });
    q.single = q.maybeSingle = async () => resultado();
    q.then = (ok: (r: unknown) => unknown) => ok(resultado());
    return q;
  };
  const cliente = {
    auth: { admin: {
      getUserById: async (id: string) => {
        consultas.push(id);
        if (id === 'u-lanza') throw new Error('red');
        if (id === 'u-error') return { data: { user: null }, error: { message: 'timeout' } };
        return { data: { user: cuentas.find(c => c.id === id) ?? null }, error: null };
      },
      listUsers: async () => { throw new Error('no se recorren las cuentas'); },
    } },
    from: cadena,
    rpc: async (n: string, p: { p_studio_id: string | null; p_email?: string }) => {
      if (n === 'plataforma_uid_por_email') return { data: cuentas.find(c => c.email === p.p_email)?.id ?? null, error: null };
      const filas = (tablas.senales ?? []) as { studio_id: string }[];
      return { data: p.p_studio_id ? filas.filter(f => f.studio_id === p.p_studio_id) : filas, error: null };
    },
  };
  return { db: cliente as unknown as SupabaseClient, apuntes, consultas };
}

test('permiso: solo la cuenta que lo pide; sin usuario, con error o si lanza, no se sabe', async () => {
  const { db } = admin();
  assert.equal(await permisoNoEsencial(db, 'u-pide'), 'baja');
  assert.equal(await permisoNoEsencial(db, 'u-otra'), 'si');
  for (const id of ['u-no-existe', 'u-error', 'u-lanza', null, undefined]) {
    assert.equal(await permisoNoEsencial(db, id), 'sin_saber', String(id));
  }
});

// Cada emisor de Resend: envía a la otra propietaria y no envía ni a quien lo pide ni a ciegas.
const emisores: Record<string, (to: string, cuenta: string) => Promise<{ ok: boolean }>> = {
  'informe mensual': (to, id) => enviarEmailInformeMensual({
    to, estudioNombre: 'E', periodoTexto: 'diciembre', clases: 1, ingresos: '0 €', ocupacion: '0 %', dias: [],
    permiso: () => permisoNoEsencial(admin().db, id),
  }),
  'recuperación': (to, id) => enviarCorreoRecuperacion({
    to, estudioNombre: 'E', tipo: 'sin_bases', href: '/x', permiso: () => permisoNoEsencial(admin().db, id),
  }),
  'alta, primera clase y empuje': (to, id) => enviarCorreoAlta({
    to, asunto: 'a', html: 'b', idempotencyKey: `k-${id}`, permiso: () => permisoNoEsencial(admin().db, id),
  }),
  'alta sin terminar': (to, id) => enviarRecordatorioAlta({
    to, asunto: 'a', html: 'b', idempotencyKey: `r-${id}`, permiso: () => permisoNoEsencial(admin().db, id),
  }),
};
for (const [nombre, enviar] of Object.entries(emisores)) {
  test(`${nombre}: respeta la baja, no envía sin saber y no toca a otra propietaria`, async () => {
    assert.equal((await enviar(pide.email, pide.id)).ok, false);
    assert.equal((await enviar(pide.email, 'u-no-existe')).ok, false);
    assert.equal((await enviar(pide.email, 'u-error')).ok, false);
    assert.deepEqual(enviados, []);
    assert.equal((await enviar(otra.email, otra.id)).ok, true);
    assert.deepEqual(enviados, [otra.email]);
  });
}

const aviso = (eventType: string) => ({ id: 'n1', studioId: 'e-sin-base', eventType, title: 't', body: 'b', deepLink: null }) as never;
const propietaria = (c: Cuenta | { id: string; email: string }) => ({ role: 'PROPIETARIO', userId: c.id, email: c.email }) as never;

test('motor, correo: los dos empujones de arranque se vetan; lo esencial sale aunque haya baja', async () => {
  const { db, consultas } = admin();
  for (const tipo of [EVENTOS.EMBUDO_SIN_CLASES_PROGRAMADAS, EVENTOS.EMBUDO_SIN_PRIMERA_RESERVA, EVENTOS.DECISION_MENSAJE_DIA, EVENTOS.OPENING_BRIEF]) {
    for (const c of [pide, { id: 'u-no-existe', email: pide.email }]) {
      const r = await CANALES.EMAIL!.enviar({ admin: db, notificacion: aviso(tipo), destinatario: propietaria(c) });
      assert.equal(r.status, 'SKIPPED');
    }
  }
  assert.deepEqual(enviados, []);
  const r = await CANALES.EMAIL!.enviar({ admin: db, notificacion: aviso(EVENTOS.EMBUDO_SIN_PRIMERA_RESERVA), destinatario: propietaria(otra) });
  assert.equal(r.status, 'SENT');

  consultas.length = 0;
  const esencial = await CANALES.EMAIL!.enviar({ admin: db, notificacion: aviso(EVENTOS.TRIAL_EXPIRADO), destinatario: propietaria(pide) });
  assert.equal(esencial.status, 'SENT');
  assert.deepEqual(consultas, [], 'lo esencial ni siquiera lee la marca');
});

test('motor, push: el empujón no llega al móvil de quien pidió solo lo esencial', async () => {
  const { db } = admin({ push_subscription: [{ id: 's1', endpoint: 'https://push.invalid/1', p256dh: 'x', auth: 'y' }] });
  for (const tipo of [EVENTOS.EMBUDO_SIN_PRIMERA_RESERVA, EVENTOS.DECISION_MENSAJE_DIA, EVENTOS.OPENING_BRIEF]) {
    const r = await CANALES.PUSH!.enviar({ admin: db, notificacion: aviso(tipo), destinatario: propietaria(pide) });
    assert.deepEqual(r, { status: 'SKIPPED', error: 'no esencial: baja' }, tipo);
  }
});

test('motor, push: si pide solo lo esencial entre un intento y el siguiente, no se reintenta', async () => {
  const webpush = (await import('web-push')).default;
  const cuenta = { ...otra, app_metadata: {} as Record<string, unknown> };
  let intentos = 0;
  webpush.setVapidDetails = () => {};
  webpush.sendNotification = (async () => {
    intentos++;
    cuenta.app_metadata = { [CLAVE_SOLO_ESENCIALES]: true };
    throw Object.assign(new Error('saturado'), { statusCode: 429 });
  }) as never;
  const { db, apuntes } = admin({ push_subscription: [{ id: 's1', endpoint: 'https://push.invalid/1', p256dh: 'x', auth: 'y' }] }, [cuenta]);
  const r = await CANALES.PUSH!.enviar({ admin: db, notificacion: aviso(EVENTOS.EMBUDO_SIN_PRIMERA_RESERVA), destinatario: propietaria(cuenta) });
  assert.deepEqual(r, { status: 'SKIPPED', error: 'no esencial: baja' });
  assert.equal(intentos, 1);
  assert.deepEqual(apuntes, [], 'un veto no cuenta como fallo del dispositivo');
});

test('prospección comercial: ni cuenta con baja, ni interesado dado de baja, ni sin poder comprobarlo', async () => {
  const envia = (to: string, db: SupabaseClient) => enviarProspeccion({ to, asunto: 'a', cuerpo: 'b' }, d => permisoComercialPorCorreo(db, d));
  assert.equal((await envia(pide.email.toUpperCase(), admin().db)).ok, false);
  assert.equal((await envia(otra.email, admin({ plataforma_lead: [{ baja_en: '2027-01-01' }] }).db)).ok, false);
  // La dirección pública de su estudio, distinta de la de acceso.
  assert.equal((await envia('hola@estudio-ficticio.es', admin({ studios: [{ email: 'Hola@estudio-ficticio.es ', owner_auth_user_id: pide.id }] }).db)).ok, false);
  assert.equal((await envia('a*b@correo-ficticio.es', admin().db)).ok, false);
  const roto = { from: () => { throw new Error('caída'); } } as unknown as SupabaseClient;
  assert.equal((await envia(otra.email, roto)).ok, false);
  assert.deepEqual(enviados, []);
  assert.equal((await envia(otra.email, admin().db)).ok, true);
  assert.deepEqual(enviados, [otra.email]);
});

test('reintento: si pide solo lo esencial entre un intento y el siguiente, el segundo no sale', async () => {
  const cuenta = { ...otra, app_metadata: {} as Record<string, unknown> };
  const darDeBaja = () => { cuenta.app_metadata = { [CLAVE_SOLO_ESENCIALES]: true }; };
  const { db } = admin({}, [cuenta]);

  alSaturar = darDeBaja;
  const alta = await enviarRecordatorioAlta({ to: cuenta.email, asunto: 'a', html: 'b', idempotencyKey: 'k', permiso: () => permisoNoEsencial(db, cuenta.id) });
  assert.deepEqual(alta, { ok: false, skipped: true, error: 'no_esencial_baja' });

  cuenta.app_metadata = {};
  alSaturar = darDeBaja;
  const motor = await CANALES.EMAIL!.enviar({ admin: db, notificacion: aviso(EVENTOS.EMBUDO_SIN_PRIMERA_RESERVA), destinatario: propietaria(cuenta) });
  assert.deepEqual(motor, { status: 'SKIPPED', error: 'no esencial: baja' });
  assert.deepEqual(enviados, []);

  // Sin baja de por medio, el reintento sí entrega.
  cuenta.app_metadata = {};
  alSaturar = () => {};
  assert.equal((await enviarRecordatorioAlta({ to: cuenta.email, asunto: 'a', html: 'b', idempotencyKey: 'k2', permiso: () => permisoNoEsencial(db, cuenta.id) })).ok, true);
  assert.deepEqual(enviados, [cuenta.email]);
});

test('barrido real de recuperación: dos estudios de la cuenta que lo pide no reciben nada; el de otra, sí', async () => {
  const fila = (studio_id: string, owner: string) => ({
    studio_id, nombre: studio_id, owner_auth_user_id: owner, alta_en: '2026-12-20T09:00:00Z',
    tiene_sala: false, tiene_instructora: false, tiene_tipo_clase: false, tiene_clase: false, tiene_tarifa: false,
    tiene_clientas: false, marca_personalizada: false, enlace_compartido: false,
    reservas_total: 0, reservas_30d: 0, ultima_accion: '2026-12-20T10:00:00Z', ultima_pantalla: null,
  });
  const { db, apuntes } = admin({
    ajustes_plataforma: { valor: { activa: true } },
    senales: [fila('uno', pide.id), fila('dos', pide.id), fila('ajeno', otra.id)],
  });
  const r = await recuperarEstudios(db, { enviar: enviarCorreoRecuperacion, ahora: new Date('2027-01-05T09:00:00Z') });
  assert.equal(r.candidatos, 3);
  assert.equal(r.enviados, 1);
  assert.equal(r.fallidos, 0);
  assert.deepEqual(enviados, [otra.email]);
  assert.equal(apuntes.filter(a => a.tabla === 'recuperacion_casos' && a.op === 'delete').length, 2);
});

// ── Inventario: un envío nuevo obliga a decidir en qué lado cae ──────────────
const ficheros = (dir: string): string[] => readdirSync(RAIZ + dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? ficheros(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) && !e.name.includes('.test.') ? [`${dir}/${e.name}`] : []);

const FILTRADOS = [
  'lib/emails/embudo-alta-server.ts', 'lib/emails/recuperacion-server.ts', 'lib/emails/resumen-semanal-server.ts',
  'lib/marketing/prospeccion-smtp.ts', 'lib/notifications/channels.ts',
];

test('inventario: todo fichero que envía correo está clasificado', () => {
  // Esenciales o del estudio a sus clientas: no son comunicaciones de Tentare a la propietaria por iniciativa propia.
  const otros = JSON.parse(readFileSync(new URL('./envios-esenciales.json', import.meta.url), 'utf8')) as string[];
  const emisores = [...ficheros('app'), ...ficheros('lib')]
    .filter(f => /\.emails\.send\(|\.batch\.send\(|\.sendMail\(|broadcasts\.(create|send)\(/.test(readFileSync(RAIZ + f, 'utf8'))).sort();
  assert.deepEqual(emisores, [...FILTRADOS, ...otros].sort());
});

test('cada llamada no esencial pasa el permiso de la cuenta propietaria', () => {
  const llamadas = [...ficheros('app'), ...ficheros('lib')].filter(f => f !== 'lib/emails/embudo-alta-server.ts')
    .flatMap(f => readFileSync(RAIZ + f, 'utf8').split(/(?=\b(?:enviarCorreoAlta|enviarRecordatorioAlta|enviarEmailInformeMensual)\(\{)/).slice(1)
      .map(t => ({ f, trozo: t.slice(0, 400) })));
  const sinPermiso = llamadas.filter(l => !/permiso: \(\) => permisoNoEsencial\(admin, /.test(l.trozo)).map(l => l.f);
  assert.deepEqual(sinPermiso, ['app/api/alta/estudio-creado/route.ts'], 'solo «Tu cuenta está activa» va sin él');
});
