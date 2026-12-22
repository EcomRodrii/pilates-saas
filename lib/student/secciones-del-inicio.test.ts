import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Las dos secciones del Inicio de la app que el estudio puede apagar. Nada de esto se ve en un test
// unitario, así que se fija el CABLEADO: cada paso por el que tiene que pasar el ajuste hasta la app.
const leer = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

test('la migración añade las dos columnas encendidas de serie y las deja escribir', () => {
  const m = leer('supabase/migrations/20261201232050_app_alumna_secciones_inicio.sql');
  assert.match(m, /app_muestra_progreso boolean not null default true/);
  assert.match(m, /app_pide_valoracion boolean not null default true/);
  assert.match(m, /grant update \(app_muestra_progreso, app_pide_valoracion\) on public\.studios to authenticated/);
});

test('el ajuste llega del panel a la base y de la base a la app', () => {
  const datos = leer('lib/supabase-data.ts');
  assert.match(datos, /db\.app_muestra_progreso = changes\.appMuestraProgreso/);
  assert.match(datos, /db\.app_pide_valoracion = changes\.appPideValoracion/);
  assert.match(datos, /appMuestraProgreso: r\.app_muestra_progreso \?\? true/);
  const seo = leer('lib/studio-seo.ts');
  assert.match(seo, /app_muestra_progreso, app_pide_valoracion';/); // el select
  assert.match(seo, /appMuestraProgreso: data\.app_muestra_progreso !== false/); // sin la columna, sale
  assert.match(seo, /appPideValoracion: data\.app_pide_valoracion !== false/);
  const estudio = leer('lib/student/estudio.ts');
  assert.match(estudio, /muestraProgreso: s\.appMuestraProgreso/);
  assert.match(estudio, /pideValoracion: s\.appPideValoracion/);
});

test('la app respeta los dos ajustes y el servidor no ofrece lo que el estudio no pide', () => {
  const inicio = leer('app/portal/[slug]/page.tsx');
  assert.match(inicio, /estudio\.muestraProgreso !== false && <TuProgreso/);
  assert.match(inicio, /estudio\.pideValoracion === false \? null : <QueTalLaClase/);
  assert.match(leer('app/portal/[slug]/mis-reservas/[reservaId]/page.tsx'), /estudio\.pideValoracion !== false && \(\s*<ValorarClase/);
  const ruta = leer('app/api/public/valorar-clase/route.ts');
  assert.match(ruta, /!ajustesDeValoracion\(ajuste\)\.pedirEnApp\) return NextResponse\.json\(\{ pendiente: null \}\)/);
});

test('el propietario lo cambia en «Contenido de tu app», con las dos pantallas de esa herramienta', () => {
  const herramienta = leer('components/configuracion/herramientas/herramienta-contenido-de-tu-app.tsx');
  assert.match(herramienta, /<SeccionesDelInicio \/>\s*\{nueva \? <ContenidoDeTuApp \/> : <TabDescubre \/>\}/);
  const pantalla = leer('components/configuracion/contenido-app/secciones-del-inicio.tsx');
  assert.match(pantalla, /rol !== 'PROPIETARIO'/);
  assert.match(pantalla, /updateStudio\(\{ \[campo\]: valor \}\)/);
});
