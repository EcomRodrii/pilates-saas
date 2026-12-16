// Las DOS imágenes de un tipo de clase, tal y como las ve la alumna.
//
// Hasta el 2026-09-05 solo había una (`foto_url`) haciendo los dos trabajos: el
// panel la pintaba en 44×44 y la app de la alumna en un héroe de 290 px. Una
// imagen no puede quedar bien recortada de las dos maneras, así que se separan
// en banner (ancho, cabecera) y logo (cuadrado, fila del horario).
//
// Los dos campos tienen reglas de herencia DISTINTAS a propósito, y es
// exactamente lo que fija este fichero.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proyectarClases, type PayloadMin } from './mapeo.ts';

const BASE: PayloadMin = {
  studio: { imagenBienvenidaUrl: '/estudio.webp' },
  sesiones: [{
    id: 'ses-1', inicio: '2026-09-10T09:00:00.000Z', fin: '2026-09-10T10:00:00.000Z',
    aforoMaximo: 10, tipoClaseId: 'tc-1', salaId: 'sala-1', instructorId: 'ins-1',
    cancelada: false, precioPuntual: 15,
  }],
  tiposClase: [{ id: 'tc-1', nombre: 'Reformer', nivel: 'TODOS' }],
  salas: [{ id: 'sala-1', nombre: 'Sala 1' }],
  instructores: [{ id: 'ins-1', nombre: 'Carmen' }],
  aforoReservas: [],
};

function proyectar(parche: Partial<PayloadMin>) {
  const clase = proyectarClases({ ...BASE, ...parche })[0];
  assert.ok(clase, 'la proyección se quedó vacía');
  return clase;
}

// ── El logo ──────────────────────────────────────────────────────────────────

test('el logo sale del TIPO DE CLASE y de ningún otro sitio', () => {
  const c = proyectar({
    tiposClase: [{ id: 'tc-1', nombre: 'Reformer', nivel: 'TODOS', logoUrl: '/logo-reformer.webp' }],
  });
  assert.equal(c.logoUrl, '/logo-reformer.webp');
});

test('⚠️ el logo NO hereda de la sala ni del estudio', () => {
  // Sería lo cómodo, y estaría mal: un logo identifica a la clase. Heredarlo
  // pondría el MISMO icono en todas las filas del horario, que se lee como un
  // error de la app — el mismo motivo por el que `lib/imagenes-por-defecto.ts`
  // prohíbe la foto por defecto en las miniaturas de los listados.
  const c = proyectar({
    salas: [{ id: 'sala-1', nombre: 'Sala 1', fotoUrl: '/sala.webp' }],
    studio: { imagenBienvenidaUrl: '/estudio.webp' },
  });
  assert.equal(c.logoUrl, undefined, 'sin logo propio, la fila va sin icono');
});

// ── El banner ────────────────────────────────────────────────────────────────

test('⚠️ un banner propio de la clase gana a la foto de la sala', () => {
  // El orden era `sala ?? tipo ?? estudio`, y con él un banner subido a ESTA
  // clase no se vería nunca en un estudio que tuviera foto de sala: la función
  // nacería muerta.
  const c = proyectar({
    tiposClase: [{ id: 'tc-1', nombre: 'Reformer', nivel: 'TODOS', fotoUrl: '/banner-reformer.webp' }],
    salas: [{ id: 'sala-1', nombre: 'Sala 1', fotoUrl: '/sala.webp' }],
  });
  assert.equal(c.fotoUrl, '/banner-reformer.webp');
});

test('sin banner propio, sigue mandando la sala sobre el estudio', () => {
  // Esto NO se toca: se decidió así porque, como casi ningún tipo de clase
  // tenía foto, todas las clases acababan enseñando la misma imagen del
  // estudio —que a menudo es la foto de la propietaria—.
  const c = proyectar({ salas: [{ id: 'sala-1', nombre: 'Sala 1', fotoUrl: '/sala.webp' }] });
  assert.equal(c.fotoUrl, '/sala.webp');
});

test('⚠️ sin banner ni sala, la por defecto de su familia: NUNCA la portada del estudio', () => {
  // Reportado el 10-dic-2026: se sube un banner a la ficha del estudio y la clase nueva sale con él.
  assert.match(proyectar({}).fotoUrl, /^\/por-defecto\/.*reformer/);
});

test('sin nada, ni `undefined` NI cadena vacía: la por defecto de su familia', () => {
  // Este caso exigía cadena vacía, con un motivo que sigue valiendo:
  // `Clase.fotoUrl` es `string`, no opcional, y quien lo pinta hace `url(...)`
  // sin comprobar, así que un `undefined` ahí pinta la palabra.
  //
  // Pero la cadena vacía tampoco servía. Da un `<img src="">` y, en el detalle
  // de la clase, 290 px de negro liso — el hueco roto que el diseño prohíbe.
  // Se vio ejecutando la app, no leyendo el código.
  //
  // El contrato se refuerza en la misma dirección: nunca vacío, nunca
  // `undefined`, siempre algo pintable. Y no es una decisión nueva:
  // `imagenes-por-defecto.ts` ya la había tomado —«la foto de clase se pinta
  // grande (detalle, sesión guiada) y ahí sí lleva default»—; lo que faltaba
  // era llamarla.
  const foto = proyectar({ studio: null }).fotoUrl;
  assert.notEqual(foto, '');
  assert.equal(typeof foto, 'string');
  // De SU familia, deducida del nombre del tipo, no una genérica cualquiera.
  assert.match(foto, /reformer/);
});

// ⚠️ El fallo que enseñó el iPhone del fundador: `studios.foto_url` es la foto
// de perfil de LA PROPIETARIA (bucket `avatars`), no la portada del estudio. Se
// heredaba aquí, así que una clase sin foto propia, en una sala sin foto, salía
// ilustrada con la cara de la dueña.
test('la foto de la propietaria NUNCA ilustra una clase', () => {
  const c = proyectar({
    studio: { fotoUrl: 'https://x.supabase.co/storage/v1/object/public/avatars/admin-studio-1', imagenBienvenidaUrl: null },
    tiposClase: [{ id: 'tc-1', nombre: 'Reformer', nivel: 'TODOS' }],
  });
  assert.doesNotMatch(c.fotoUrl, /avatars|admin-studio/, 'cae en la de por defecto, no en el avatar');
});

// ── Las dos a la vez ─────────────────────────────────────────────────────────

test('logo y banner son independientes: se pueden poner por separado', () => {
  const soloLogo = proyectar({
    tiposClase: [{ id: 'tc-1', nombre: 'Reformer', nivel: 'TODOS', logoUrl: '/logo.webp' }],
  });
  assert.equal(soloLogo.logoUrl, '/logo.webp');
  assert.match(soloLogo.fotoUrl, /^\/por-defecto\//, 'poner logo no debe tocar el banner');

  const ambos = proyectar({
    tiposClase: [{ id: 'tc-1', nombre: 'Reformer', nivel: 'TODOS', logoUrl: '/logo.webp', fotoUrl: '/banner.webp' }],
  });
  assert.equal(ambos.logoUrl, '/logo.webp');
  assert.equal(ambos.fotoUrl, '/banner.webp');
});

// ── La miniatura del horario y lo que la fila necesita para ofrecer «Reservar» (P11/P12, 5-oct-2026) ──────────

test('la foto PROPIA de la fila: la del tipo, o la de la sala; nunca la del estudio ni una por defecto', () => {
  assert.equal(proyectar({ tiposClase: [{ id: 'tc-1', nombre: 'Reformer', nivel: 'TODOS', fotoUrl: '/tipo.webp' }], salas: [{ id: 'sala-1', nombre: 'Sala 1', fotoUrl: '/sala.webp' }] }).fotoPropiaUrl, '/tipo.webp');
  assert.equal(proyectar({ salas: [{ id: 'sala-1', nombre: 'Sala 1', fotoUrl: '/sala.webp' }] }).fotoPropiaUrl, '/sala.webp');
  // La portada del estudio NUNCA: repetida en cada fila se lee como un error.
  assert.equal(proyectar({ studio: { imagenBienvenidaUrl: '/estudio.webp' } }).fotoPropiaUrl, undefined);
  // Una de /por-defecto/ elegida como banner del tipo no cuenta (y no tapa la propia de la sala).
  assert.equal(proyectar({
    tiposClase: [{ id: 'tc-1', nombre: 'Reformer', nivel: 'TODOS', fotoUrl: '/por-defecto/clase-reformer.webp' }],
    salas: [{ id: 'sala-1', nombre: 'Sala 1', fotoUrl: '/sala.webp' }],
  }).fotoPropiaUrl, '/sala.webp');
  // El banner de la ficha no cambia.
  assert.equal(proyectar({ tiposClase: [{ id: 'tc-1', nombre: 'Reformer', nivel: 'TODOS', fotoUrl: '/tipo.webp' }] }).fotoUrl, '/tipo.webp');
});

test('aprobación: la del tipo manda, sin ella la del estudio (la misma herencia que `heredaOverride`)', () => {
  const con = (tipo: boolean | null, estudio: boolean | null | undefined) => proyectar({
    studio: estudio === undefined ? { imagenBienvenidaUrl: '/estudio.webp' } : { imagenBienvenidaUrl: '/estudio.webp', requiereAprobacion: estudio },
    tiposClase: [{ id: 'tc-1', nombre: 'Reformer', nivel: 'TODOS', requiereAprobacion: tipo }],
  }).requiereAprobacion;
  assert.equal(con(true, false), true);
  assert.equal(con(false, true), false);
  assert.equal(con(null, true), true);
  assert.equal(con(null, false), false);
  assert.equal(con(null, undefined), false);
});

test('autorización del tipo y sitios de la sala (un sitio inactivo no cuenta, el mismo criterio que la hoja)', () => {
  assert.equal(proyectar({ tiposClase: [{ id: 'tc-1', nombre: 'Reformer', nivel: 'TODOS', requiereAutorizacion: true }] }).requiereAutorizacion, true);
  assert.equal(proyectar({}).requiereAutorizacion, false);
  assert.equal(proyectar({ spots: [{ id: 'sp-1', salaId: 'sala-1' }] }).salaConSitios, true);
  assert.equal(proyectar({ spots: [{ id: 'sp-1', salaId: 'sala-1', activo: false }] }).salaConSitios, false);
  assert.equal(proyectar({ spots: [{ id: 'sp-1', salaId: 'otra' }] }).salaConSitios, false);
  assert.equal(proyectar({}).salaConSitios, false);
});

test('el payload público del estudio manda si aprueba cada reserva (sin dato, no)', async () => {
  const { readFileSync } = await import('node:fs');
  const admin = readFileSync(new URL('../db/supabase-data-admin.ts', import.meta.url), 'utf8');
  const cuerpo = admin.slice(admin.indexOf('function studioPublico('), admin.indexOf('\n}\n', admin.indexOf('function studioPublico(')));
  assert.match(cuerpo, /requiereAprobacion: r\.requiere_aprobacion \?\? false,/);
});
