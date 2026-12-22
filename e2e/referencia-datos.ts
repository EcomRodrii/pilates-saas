import type { Page } from '@playwright/test';
import { SLUG, SESION_ID, sembrarSociaCompleta } from './socia-completa';
import { fixtureSociaLista } from './socia-lista';
import { tokenDeSesion } from './enlace-de-correo';

// Los datos ficticios de la referencia (una alumna con tres estudios, bono, recibos, mensajes, tienda...). Los usan
// las capturas de Playwright (`referencia-momence.spec.ts`) y el servidor de pruebas del simulador (`sim/`).

export { SLUG };
export const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
export const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
const USUARIO = { id: 'auth-lucia', email: 'lucia@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: { datos_app: true }, created_at: '2026-01-01T00:00:00Z' };
const icono = (n: string, c: string) => `/icono-estudio?inicial=${n}&color=${encodeURIComponent(c)}&size=192`;
const estudio = (slug: string, nombre: string, color: string) => ({ slug, nombre, como: 'alumna', ciudad: 'Madrid', color, icono: icono(nombre[0], color) });

export const MIS_ESTUDIOS = {
  nombre: 'Lucía',
  estudios: [estudio(SLUG, 'Tentare', '#3d4a36'), estudio('nucleo-reformer', 'Núcleo', '#7a4b3a'), estudio('alba-pilates', 'Alba', '#2f3f55')],
  propias: [],
  proximas: [],
  novedades: [{ id: 'nov-1', slug: SLUG, estudio: 'Tentare', color: '#3d4a36', icono: icono('T', '#3d4a36'), fecha: '2026-08-10T10:00:00Z', imagen: '/landing/fotos/reformers-madera-tapizado-negro-plazas-movil-828.webp', evento: null, texto: 'Horarios de agosto. Del 15 al 17 cerramos por festivo y el lunes 18 volvemos con las clases de siempre. Si tienes una reserva esos días, te devolvemos la clase a tu bono. Nos vemos pronto en la sala.' }, { id: 'nov-2', slug: 'nucleo-reformer', estudio: 'Núcleo', color: '#7a4b3a', icono: icono('N', '#7a4b3a'), fecha: '2026-08-08T09:00:00Z', imagen: null, evento: { fecha: '2026-08-20T17:00:00Z', lugar: 'Sala 1' }, texto: 'Masterclass de Reformer con invitada. Plazas limitadas: resérvala desde la app.' }],
};

// El buscador: uno que paga Tentare (con foto y horas), otro con foto y dos sin ella. Inventados.
const clase = (id: string, inicio: string, nombre: string) => ({ id, inicio, nombre, disciplina: 'reformer', libres: 3 });
const enBuscador = (slug: string, nombre: string, ciudad: string, color: string, foto: string | null, clases: ReturnType<typeof clase>[], recomendado = false) => ({
  slug, nombre, ciudad, provincia: '28', direccion: 'Calle Ficticia 1', color, icono: icono(nombre[0], color), foto, disciplinas: ['reformer'], clases, recomendado,
});
export const DESCUBRIR = [
  enBuscador('aurora-pilates', 'Aurora Pilates', 'Madrid', '#635cdf', '/landing/fotos/estudio-pilates-reformer-heroe-movil-828.webp',
    [clase('d-1', '2026-08-12T16:00:00Z', 'Reformer'), clase('d-2', '2026-08-13T07:30:00Z', 'Mat'), clase('d-3', '2026-08-14T17:00:00Z', 'Barre')], true),
  enBuscador('nucleo-reformer', 'Núcleo Reformer', 'Madrid', '#7a4b3a', '/landing/fotos/reformers-madera-tapizado-negro-plazas-movil-828.webp',
    [clase('d-4', '2026-08-13T09:00:00Z', 'Reformer')]),
  enBuscador('alba-pilates', 'Alba Pilates', 'Madrid', '#2f3f55', null, [clase('d-5', '2026-08-15T10:00:00Z', 'Reformer')]),
  enBuscador('casa-mat', 'Casa Mat', 'Alcobendas', '#3d4a36', null, []),
];

export async function montarReferencia(page: Page, opciones: Parameters<typeof sembrarSociaCompleta>[1] = {}) {
  const andamiaje = await sembrarSociaCompleta(page, {
    recibos: 3, conTarjeta: true, conversaciones: 2, posts: 3, conTienda: true, relojMadrid: true,
    avisos: [
      { id: 'a1', title: 'Plaza confirmada', body: 'Reformer, miércoles a las 10:00.', category: 'reservas', eventType: 'reserva.confirmada' },
      { id: 'a2', title: 'Recibo pendiente', body: 'Mensual ilimitado, 89 €.', category: 'pagos', eventType: 'pago.pendiente', leido: true },
    ],
    ...opciones,
  });
  await page.route('**/auth/v1/user*', (r) => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill(json(USUARIO)));
  await page.addInitScript(([token, usuario]) => {
    localStorage.setItem('sb-portal-auth', JSON.stringify({
      access_token: token, refresh_token: 'e2e-refresh', token_type: 'bearer', expires_at: 4102444800, expires_in: 999999999, user: usuario,
    }));
  }, [tokenDeSesion('auth-lucia'), USUARIO] as const);
  // Un estudio con horario de verdad (varias clases, tipos e instructoras, una ya pasada), como el del vídeo: con una sola
  // clase las capturas no se pueden comparar con la referencia.
  await page.route('**/api/public/studio-data', (r) => r.fulfill(json(estudioConHorario())));
  await page.route('**/api/app/mis-estudios*', (r) => r.fulfill(json(MIS_ESTUDIOS)));
  await page.route('**/api/public/app/descubrir', (r) => r.fulfill(json({ estudios: DESCUBRIR })));
  await page.route('**/api/app/mis-fichas*', (r) => r.fulfill(json({ fichas: [{ studioId: 'studio-ficticio', slug: SLUG, estudio: 'Tentare', apellidos: 'Ficticia', foto: null }] })));
  await page.route('**/api/public/regalo/mis-tarjetas*', (r) => r.fulfill(json({ tarjetas: [] })));
  await page.route('**/api/public/regalo/info*', (r) => r.fulfill(json({
    nombreEstudio: 'Tentare', aLaVenta: true, importesEur: [25, 50, 75, 100], permiteImporteLibre: true,
    importeMinEur: 20, importeMaxEur: 500, caducidadMeses: 12, terminos: null,
  })));
  return andamiaje;
}


/** El estudio ficticio con 7 clases en dos días (una ya empezada), 3 tipos, 3 instructoras y 2 salas. Todo inventado. */
function estudioConHorario() {
  const f = fixtureSociaLista();
  const tipos = [
    { id: 'tc-r', nombre: 'Reformer', color: '#7C6A52' }, { id: 'tc-m', nombre: 'Mat Pilates', color: '#5B7A6B' }, { id: 'tc-b', nombre: 'Barre Flow', color: '#8A5A6B' },
  ].map((t) => ({ ...t, studioId: f.studio.id, nivel: 'TODOS', ventanaCancelacionHoras: null }));
  const instr = [{ id: 'ins-1', nombre: 'Ana' }, { id: 'ins-2', nombre: 'Marta Gil' }, { id: 'ins-3', nombre: 'Lucía Prieto' }].map((i) => ({ ...i, studioId: f.studio.id, rol: 'INSTRUCTOR' }));
  const salas = [{ id: 'sala-1', nombre: 'Sala 1', capacidad: 10 }, { id: 'sala-2', nombre: 'Sala 2', capacidad: 8 }].map((s) => ({ ...s, studioId: f.studio.id }));
  const hh = (dia: string, h: string, min: number, tipo: string, sala: string, ins: string, id: string) => {
    const fin = new Date(`${dia}T${h}:00Z`); fin.setUTCMinutes(fin.getUTCMinutes() + min);
    return { id, studioId: f.studio.id, tipoClaseId: tipo, salaId: sala, instructorId: ins, inicio: `${dia}T${h}:00`, fin: fin.toISOString().slice(0, 19), aforoMaximo: sala === 'sala-1' ? 10 : 8, cancelada: false };
  };
  const sesiones = [
    hh('2026-08-12', '07:00', 50, 'tc-m', 'sala-2', 'ins-2', 'ses-p0'),
    hh('2026-08-12', '10:00', 50, 'tc-r', 'sala-1', 'ins-1', SESION_ID),
    hh('2026-08-12', '12:00', 50, 'tc-b', 'sala-2', 'ins-3', 'ses-p2'),
    hh('2026-08-12', '18:00', 60, 'tc-r', 'sala-1', 'ins-2', 'ses-p3'),
    hh('2026-08-12', '19:30', 45, 'tc-m', 'sala-2', 'ins-3', 'ses-p4'),
    hh('2026-08-13', '09:00', 50, 'tc-r', 'sala-1', 'ins-1', 'ses-p5'),
    hh('2026-08-13', '18:00', 50, 'tc-b', 'sala-2', 'ins-2', 'ses-p6'),
  ];
  // Tarifas inventadas para que Bonos tenga qué enseñar. Sin exigir plan: la hoja de reserva sigue confirmando.
  const plan = (id: string, nombre: string, tipo: string, sesiones: number | null, precio: number) => ({ id, studioId: f.studio.id, nombre, tipo, sesiones, precio, activo: true });
  const planesTarifa = [
    plan('plan-m4', '4 clases al mes', 'MENSUAL', 4, 49), plan('plan-m8', '8 clases al mes', 'MENSUAL', 8, 85),
    plan('plan-b5', 'Bono 5 sesiones', 'BONO', 5, 65), plan('plan-b10', 'Bono 10 sesiones', 'BONO', 10, 120),
  ];
  return { ...f, studio: { ...f.studio, reservaExigirPlan: false }, tiposClase: tipos, instructores: instr, salas, sesiones, planesTarifa,
    productosFisicos: [
      { id: 'prod-1', nombre: 'Calcetines antideslizantes', precio: 12, descripcion: 'Talla única.', imagenUrl: null },
      { id: 'prod-2', nombre: 'Botella del estudio', precio: 18, descripcion: null, imagenUrl: null },
    ] };
}
