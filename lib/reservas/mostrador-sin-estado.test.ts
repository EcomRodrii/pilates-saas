import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// El mostrador (`crearReservaMostrador`, de verdad) ante una respuesta de `reservar_plaza` SIN estado y sin error:
// no da la plaza por confirmada sin releerla, y si consta, hace lo mismo que con una respuesta normal.
// La base de datos se imita en la red (PostgREST), no la función.
process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.prueba';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'x';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x';

type Fila = Record<string, unknown>;
let rpc: () => Response;
let reserva: Fila | null;
let lecturaRota = 0; // cuántas lecturas de `reservas` fallan
let planes: Fila[] = [];
let escrituras: string[] = [];
let avisos = 0; // veces que se llega a `emitirReserva`; el envío y su `dedupKey` no se ejercitan aquí

const json = (cuerpo: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json', ...headers } });

globalThis.fetch = (async (entrada: string | URL | Request, init?: RequestInit) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  const metodo = init?.method ?? (entrada instanceof Request ? entrada.method : 'GET');
  const recurso = url.pathname.replace('/rest/v1/', '');
  const select = url.searchParams.get('select') ?? '';
  if (metodo !== 'GET' && metodo !== 'HEAD') escrituras.push(`${metodo} ${recurso}`);
  if (recurso === 'rpc/reservar_plaza' || recurso === 'rpc/reservar_plaza_con_cobertura') return rpc();
  if (recurso === 'rpc/consumir_sesion_bono_reserva') return json([{ resultado: reserva?.bono_decidido_en ? 'YA_DECIDIDA' : 'SIN_BONO', saldo_restante: null, suscripcion_consumida_id: null }]);
  if (recurso === 'sesiones') {
    const manana = new Date(Date.now() + 86_400_000).toISOString();
    return json([{ id: 'ses-1', cancelada: false, inicio: manana, fin: manana, precio_puntual: null, tipo_clase_id: 'tc-1' }]);
  }
  if (recurso === 'reservas') {
    if (metodo === 'HEAD') return new Response(null, { headers: { 'content-range': '0-0/1' } }); // su primera reserva
    if (lecturaRota-- > 0) return json({ message: 'timeout' }, 504);
    return json(reserva && url.searchParams.get('id') === 'eq.res-1' ? [reserva] : []);
  }
  // `emitirReserva` es quien lee nombre y apellidos para redactar el aviso.
  if (recurso === 'socios' && select === 'nombre,apellidos') avisos++;
  if (recurso === 'socios') return json([{ id: 'soc-1', nombre: 'Ana', apellidos: 'Prueba' }]);
  if (recurso === 'planes_tarifa') return json(planes);
  return json([]);
}) as typeof fetch;

const { crearReservaMostrador } = await import('@/lib/db/supabase-data-admin');

const apuntar = (extra: Partial<Parameters<typeof crearReservaMostrador>[0]> = {}) =>
  crearReservaMostrador({ studioId: 'st-1', sesionId: 'ses-1', socioId: 'soc-1', reservaId: 'res-1', avisarSocia: true, ...extra });
const fila = (estado: string, extra: Fila = {}): Fila => ({
  estado, socio_id: 'soc-1', sesion_id: 'ses-1', posicion_espera: estado === 'LISTA_ESPERA' ? 2 : null,
  bono_decidido_en: estado === 'CONFIRMADA' ? '2027-01-01T10:00:00Z' : null, bono_suscripcion_id: null, ...extra,
});
const vacia = () => new Response('', { status: 404 });
const conEstado = (estado: string) => () => json([{ estado, posicion_espera: null, bono_resultado: 'SIN_BONO' }]);
const creditos = () => escrituras.filter((e) => e === 'POST rpc/otorgar_credito_disparador').length;
const consumos = () => escrituras.filter((e) => e === 'POST rpc/consumir_sesion_bono_reserva').length;
const reiniciar = () => { reserva = null; lecturaRota = 0; planes = []; escrituras = []; avisos = 0; };
beforeEach(reiniciar);

const SIN_ESTADO: [string, () => Response][] = [
  ['404 sin cuerpo (postgrest-js lo da como éxito vacío)', vacia],
  ['200 sin filas', () => json([])],
  ['fila sin estado', () => json([{ estado: null }])],
];

for (const [nombre, respuesta] of SIN_ESTADO) {
  test(`${nombre} y sin reserva: error, sin aviso, créditos ni bono`, async () => {
    rpc = respuesta;
    const r = await apuntar();
    assert.equal(r.ok === false && r.status, 500);
    assert.deepEqual(escrituras, ['POST rpc/reservar_plaza']);
    assert.equal(avisos, 0);
  });
}

test('una reserva CANCELADA con ese id no cuenta como apuntada', async () => {
  rpc = vacia;
  reserva = fila('CANCELADA');
  assert.equal((await apuntar()).ok, false);
});

test('sin poder releer la reserva: ni confirmada ni «no apuntada», y no se escribe nada', async () => {
  rpc = vacia;
  lecturaRota = 2;
  const r = await apuntar();
  assert.match(r.ok === false ? r.error : '', /No se ha podido comprobar/);
  assert.deepEqual(escrituras, ['POST rpc/reservar_plaza']);
});

test('recuperada: el mismo aviso y los mismos créditos de primera reserva que con respuesta normal, una vez', async () => {
  rpc = conEstado('CONFIRMADA');
  await apuntar();
  const normal = { creditos: creditos(), avisos };
  assert.deepEqual(normal, { creditos: 1, avisos: 1 });

  reiniciar();
  rpc = vacia;
  reserva = fila('CONFIRMADA');
  const r = await apuntar();
  assert.equal(r.ok && r.estado, 'CONFIRMADA');
  assert.equal(r.ok && r.repetida, false);
  assert.deepEqual({ creditos: creditos(), avisos }, normal);
  assert.equal(consumos(), 0, 'el bono ya estaba decidido en la base: no se toca otra vez');
});

test('recuperada sin bono decidido: se decide una sola vez y salen aviso y créditos', async () => {
  rpc = vacia;
  reserva = fila('CONFIRMADA', { bono_decidido_en: null });
  assert.equal((await apuntar()).ok, true);
  assert.deepEqual({ consumos: consumos(), creditos: creditos(), avisos }, { consumos: 1, creditos: 1, avisos: 1 });
});

test('recuperada en lista de espera: sigue en espera, con su puesto, sin gastar bono', async () => {
  rpc = vacia;
  reserva = fila('LISTA_ESPERA');
  const r = await apuntar();
  assert.equal(r.ok && r.estado, 'LISTA_ESPERA');
  assert.equal(r.ok && r.posicionEspera, 2);
  assert.deepEqual({ consumos: consumos(), avisos }, { consumos: 0, avisos: 1 });
});

test('reintento con el mismo id de una reserva que ya existe: se reconoce, sin avisar ni premiar otra vez', async () => {
  reserva = fila('CONFIRMADA');
  rpc = () => json({ message: 'YA_RESERVADA' }, 400);
  const r = await apuntar();
  assert.equal(r.ok && r.repetida, true);
  assert.equal(r.ok && r.reservaId, 'res-1');
  assert.equal(creditos(), 0);
  assert.equal(avisos, 0);
});

test('tercera reserva de la semana: la base la rechaza y el mostrador no la confirma', async () => {
  rpc = () => json({ message: 'LIMITE_SEMANAL_ACTIVIDAD' }, 400);
  const r = await apuntar();
  assert.equal(r.ok === false && r.status, 400);
  assert.deepEqual(escrituras, ['POST rpc/reservar_plaza']);
});

test('si la primera relectura falla, se repite y salen igualmente aviso y créditos', async () => {
  rpc = vacia;
  reserva = fila('CONFIRMADA');
  lecturaRota = 1;
  assert.equal((await apuntar()).ok, true);
  assert.deepEqual({ creditos: creditos(), avisos }, { creditos: 1, avisos: 1 });
});

test('recuperada pendiente de aprobación: sigue pendiente y no gasta bono', async () => {
  rpc = vacia;
  reserva = fila('PENDIENTE_APROBACION');
  const r = await apuntar();
  assert.equal(r.ok && r.estado, 'PENDIENTE_APROBACION');
  assert.equal(consumos(), 0);
});

test('solo con cobertura (móvil): sin estado y sin reserva no se confirma; con ella, sí', async () => {
  rpc = vacia;
  assert.equal((await apuntar({ soloConCobertura: true })).ok, false);
  assert.ok(escrituras.includes('POST rpc/reservar_plaza_con_cobertura'));
  reserva = fila('CONFIRMADA');
  assert.equal((await apuntar({ soloConCobertura: true })).ok, true);
});

// ── Clase suelta: se vende antes de reservar (recibo PENDIENTE) ──
const SUELTA = [{ id: 'plan-suelta', studio_id: 'st-1', nombre: 'Clase suelta', tipo: 'PUNTUAL', precio: 15, sesiones: 1, activo: true }];
const venderSuelta = () => apuntar({ claseSuelta: { importeEsperado: 15 } });

test('clase suelta recuperada: se entrega la venta solo si la reserva la gastó', async () => {
  planes = SUELTA;
  rpc = vacia;
  reserva = fila('CONFIRMADA', { bono_suscripcion_id: 'sus-suelta-res-1' });
  const r = await venderSuelta();
  assert.equal(r.ok && r.venta?.importe, 15);
  assert.equal(escrituras.filter((e) => e.startsWith('PATCH')).length, 0, 'nada que anular');
});

test('clase suelta sin reserva: error y la venta se deshace', async () => {
  planes = SUELTA;
  rpc = vacia;
  const r = await venderSuelta();
  assert.equal(r.ok, false);
  assert.ok(escrituras.includes('PATCH suscripciones'));
  assert.ok(escrituras.includes('PATCH recibos'));
  assert.equal(creditos() + avisos, 0);
});

test('clase suelta sin poder releer: no se anula a ciegas, se manda a revisar', async () => {
  planes = SUELTA;
  rpc = vacia;
  lecturaRota = 2;
  const r = await venderSuelta();
  assert.equal(r.ok === false && r.queda, 'revisar');
  assert.equal(escrituras.filter((e) => e.startsWith('PATCH')).length, 0);
});
