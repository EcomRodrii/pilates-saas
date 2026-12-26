// El directorio de estudios de ejemplo para las capturas de Tentare Editions (e2e/editions-capturas.spec.ts, NO es una prueba).
// /estudios se pinta en el servidor leyendo la base, y en e2e no hay base: este módulo contesta SOLO a esas lecturas de la
// dirección de mentira de playwright.config.ts (https://example.supabase.co), con estudios inventados. Nada sale a la red.
//
//   NODE_OPTIONS="--import ./e2e/editions-directorio.mjs" EDITIONS_CAPTURAS=… npx playwright test e2e/editions-capturas.spec.ts …
const BASE = 'https://example.supabase.co/rest/v1/';
const FOTO = 'https://example.supabase.co/storage/v1/object/public/avatars/ejemplo';

const ESTUDIOS = [
  { id: 'ej-1', slug: 'estudio-alma', nombre: 'Estudio Alma', direccion: 'Calle del Olivo 12', ciudad: 'Madrid', codigo_postal: '28012', foto: 'recepcion', clases: ['Reformer', 'Mat'], pago: true },
  { id: 'ej-2', slug: 'casa-nucleo', nombre: 'Casa Núcleo', direccion: 'Calle de la Encina 4', ciudad: 'Madrid', codigo_postal: '28004', foto: 'reformer', clases: ['Reformer', 'Barre'] },
  { id: 'ej-3', slug: 'respira', nombre: 'Respira', direccion: 'Calle del Jazmín 9', ciudad: 'Valencia', codigo_postal: '46004', foto: 'sala', clases: ['Mat', 'Yoga'] },
  { id: 'ej-4', slug: 'sala-gracia', nombre: 'Sala Gracia', direccion: 'Carrer de la Font 21', ciudad: 'Barcelona', codigo_postal: '08012', foto: 'material', clases: ['Barre', 'Yoga'] },
].map((e) => ({
  ...e, logo_url: null, color_primario: '#5b4a3f', imagen_bienvenida_url: `${FOTO}/${e.foto}.webp`, descripcion: null, lat: null, lng: null,
  subscription_status: e.pago ? 'active' : null, instructores: [{ id: 'i' }], sesiones: [{ id: 's' }],
}));

const TABLAS = {
  studios: ESTUDIOS,
  tipos_clase: ESTUDIOS.flatMap((e) => e.clases.map((nombre, i) => ({ id: `${e.id}-${i}`, studio_id: e.id, nombre, foto_url: null, sesiones: [{ id: 's' }] }))),
};

const original = globalThis.fetch;
globalThis.fetch = async (entrada, opciones) => {
  const url = String(entrada?.url ?? entrada);
  if (!url.startsWith(BASE)) return original(entrada, opciones);
  const tabla = url.slice(BASE.length).split('?')[0];
  const filas = TABLAS[tabla] ?? [];
  return new Response(JSON.stringify(filas), { status: 200, headers: { 'content-type': 'application/json', 'content-range': `0-${Math.max(filas.length - 1, 0)}/${filas.length}` } });
};
