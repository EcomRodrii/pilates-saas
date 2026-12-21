import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { comprobarEdadAlta, altaBloqueadaPorMenor, esMenorParaAlta, politicaDeFila, POLITICA_POR_DEFECTO, POLITICA_SI_FALLA_LA_LECTURA, camposObligatoriosAlta } from './politica-datos.ts';

const HOY = '2026-12-18';

test('por defecto no cambia nada para los estudios actuales', () => {
  assert.deepEqual(politicaDeFila(null), POLITICA_POR_DEFECTO);
  assert.deepEqual(politicaDeFila({}), POLITICA_POR_DEFECTO);
  assert.equal(altaBloqueadaPorMenor(POLITICA_POR_DEFECTO, '2015-01-01', HOY), false);
});

test('opt-in: solo el estudio que lo activa bloquea, y solo con fecha de menor', () => {
  const p = politicaDeFila({ politica_bloquear_menores: true });
  assert.equal(altaBloqueadaPorMenor(p, '2010-06-15', HOY), true);
  assert.equal(altaBloqueadaPorMenor(p, '2008-12-19', HOY), true);
  assert.equal(altaBloqueadaPorMenor(p, '2008-12-18', HOY), false);
  assert.equal(altaBloqueadaPorMenor(p, null, HOY), false);       // sin fecha no se afirma nada
  assert.equal(altaBloqueadaPorMenor(p, 'basura', HOY), false);
  assert.equal(esMenorParaAlta('1990-01-01', HOY), false);
});

test('cada ajuste es independiente y solo `true` activa', () => {
  assert.deepEqual(politicaDeFila({ politica_salud_desactivada: true, politica_ia_desactivada: 'true' }),
    { bloquearMenores: false, saludDesactivada: true, iaDesactivada: false, exigirEvidenciaMandato: false, altaMinima: false, exigirAutorizacionTutor: false });
});

test('si falla la lectura: IA y salud cerradas, las altas no se cortan', () => {
  assert.equal(POLITICA_SI_FALLA_LA_LECTURA.iaDesactivada, true);
  assert.equal(POLITICA_SI_FALLA_LA_LECTURA.saludDesactivada, true);
  assert.equal(POLITICA_SI_FALLA_LA_LECTURA.bloquearMenores, false);
});

// Contrato: los puntos de entrada siguen cableados a la política del estudio.
const leer = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
test('guardas cableadas', () => {
  assert.match(leer('lib/billing/billing-guard.ts'), /leerPoliticaEstudio\(studioId\)\)\.iaDesactivada/);
  assert.match(leer('lib/decision/db.ts'), /politica_ia_desactivada/);
  assert.match(leer('app/api/migracion/analizar/route.ts'), /\.iaDesactivada/);
  assert.match(leer('app/api/public/valoracion/route.ts'), /\.saludDesactivada/);
  assert.match(leer('app/api/socios/[id]/consentimiento-salud/route.ts'), /\.saludDesactivada/);
  assert.match(leer('app/api/public/checkout-embebido/route.ts'), /comprobarEdadAlta/);
  assert.match(leer('app/api/socios/import/route.ts'), /altaBloqueadaPorMenor/);
  const mig = leer('supabase/migrations/20261218120000_politica_datos_estudio.sql');
  assert.match(mig, /politica_bloquear_menores boolean not null default false/);
  assert.match(mig, /s\.politica_bloquear_menores/);
});

test('edad declarada: con el ajuste apagado nunca bloquea', () => {
  assert.equal(comprobarEdadAlta(POLITICA_POR_DEFECTO, { fechaNacimiento: '2015-01-01' }, HOY, true), 'OK');
});

test('edad declarada: fecha o declaración; sin ninguna, depende de exigir la declaración (hoy no)', () => {
  const p = politicaDeFila({ politica_bloquear_menores: true });
  assert.equal(comprobarEdadAlta(p, { fechaNacimiento: '2015-01-01' }, HOY), 'MENOR');
  assert.equal(comprobarEdadAlta(p, { fechaNacimiento: '1990-01-01' }, HOY), 'OK');
  assert.equal(comprobarEdadAlta(p, { mayorDeEdad: true }, HOY), 'OK');
  assert.equal(comprobarEdadAlta(p, { mayorDeEdad: false }, HOY), 'MENOR');
  // Fecha inválida + declaración: manda la declaración. Sin nada:
  assert.equal(comprobarEdadAlta(p, { fechaNacimiento: 'basura', mayorDeEdad: true }, HOY), 'OK');
  assert.equal(comprobarEdadAlta(p, {}, HOY, true), 'EDAD_NO_DECLARADA');
  assert.equal(comprobarEdadAlta(p, { fechaNacimiento: 'basura' }, HOY, true), 'EDAD_NO_DECLARADA');
  assert.equal(comprobarEdadAlta(p, {}, HOY, false), 'OK'); // LIMITACIÓN: filtro parcial mientras las pantallas no envíen la declaración
});

test('checkout: el rechazo por edad ocurre ANTES de cualquier llamada a Stripe, plan o cobro', () => {
  const f = leer('app/api/public/checkout-embebido/route.ts');
  const POST = f.slice(f.indexOf('export async function POST'));
  const edad = POST.indexOf('comprobarEdadAlta(');
  assert.ok(edad > 0);
  for (const marca of ['prepararPagoDeClase(', 'stripe.customers.create', 'stripe.paymentIntents.create', "from('planes_tarifa')", 'prep.tipo']) {
    const i = POST.indexOf(marca);
    assert.ok(i === -1 || edad < i, `${marca} aparece antes del rechazo por edad`);
  }
  const g = leer('app/api/stripe/checkout/route.ts');
  const POSTg = g.slice(g.indexOf('export async function POST'));
  const e2 = POSTg.indexOf('comprobarEdadAlta(');
  assert.ok(e2 > 0 && e2 < POSTg.indexOf('stripe.checkout.sessions.create'));
});

test('salud: el guardado (POST) y no la lectura (GET) llevan la guardia', () => {
  const f = leer('app/api/public/valoracion/route.ts');
  const get = f.slice(f.indexOf('export async function GET'), f.indexOf('export async function POST'));
  const post = f.slice(f.indexOf('export async function POST'));
  assert.doesNotMatch(get, /saludDesactivada/);
  assert.match(post, /saludDesactivada/);
});

test('mandato SEPA: omitir la evidencia no la borra y se conserva al editar sin cambiar el IBAN', () => {
  const f = leer('app/api/cobros/mandatos-sepa/route.ts');
  assert.match(f, /const evidenciaAGuardar = evidenciaTipo && evidenciaReferencia/);
  assert.match(f, /fecha_firma: fechaFirma, \.\.\.evidenciaAGuardar/);
  assert.equal(f.split('evidencia_tipo: evidenciaTipo,').length - 1, 1, 'solo dentro del objeto condicional');
});

test('migraciones: versión única, sin chocar con #3135, y DPA con doble factor y lectura de propietario', () => {
  const dpa = leer('supabase/migrations/20261218120200_dpa_versiones_y_aceptaciones.sql');
  assert.match(dpa, /on public\.dpa_versiones as restrictive/);
  assert.match(dpa, /on public\.dpa_aceptaciones as restrictive/);
  assert.match(dpa, /current_rol\(\)\) = 'PROPIETARIO'/);
  assert.doesNotMatch(dpa, /using \(true\)/);
});

import { evidenciaVigente } from './billing/evidencia-mandato.ts';

test('evidencia del mandato: vigente solo si está ligada a la versión actual de los datos', () => {
  assert.equal(evidenciaVigente({ evidencia_tipo: 'PAPEL_FIRMADO_ARCHIVADO', datos_version: 1, evidencia_datos_version: 1 }), true);
  assert.equal(evidenciaVigente({ evidencia_tipo: 'PAPEL_FIRMADO_ARCHIVADO', datos_version: 2, evidencia_datos_version: 1 }), false); // obsoleta
  assert.equal(evidenciaVigente({ evidencia_tipo: null, datos_version: 1, evidencia_datos_version: null }), false);
});

test('SEPA: IBAN igual no se reescribe; la remesa se corta si el estudio exige evidencia', () => {
  const r = leer('app/api/cobros/mandatos-sepa/route.ts');
  assert.match(r, /const mismoIban = /);
  assert.match(r, /if \(conservaIban \|\| mismoIban\)/);
  assert.doesNotMatch(r, /onConflict/);            // sin upsert: el UPDATE pasa por el trigger de ligadura
  const m = leer('app/api/cobros/mandatos-sepa/remesa/route.ts');
  assert.match(m, /exigirEvidenciaMandato/);
  assert.match(m, /MANDATOS_SIN_EVIDENCIA/);
  assert.match(m, /status: 409/);
  const mig = leer('supabase/migrations/20261218120100_mandatos_sepa_evidencia.sql');
  assert.match(mig, /mandatos_sepa_ligar_evidencia/);
  assert.match(mig, /mandatos_sepa_historial_inmutable/);
});

test('alta nueva con el control activo: sin fecha ni declaración no entra; con declaración sí; sin control, nada cambia', () => {
  const activo = { ...POLITICA_POR_DEFECTO, bloquearMenores: true };
  assert.equal(comprobarEdadAlta(activo, {}, HOY, true), 'EDAD_NO_DECLARADA');
  assert.equal(comprobarEdadAlta(activo, { fechaNacimiento: '' }, HOY, true), 'EDAD_NO_DECLARADA');
  assert.equal(comprobarEdadAlta(activo, { mayorDeEdad: false }, HOY, true), 'MENOR');
  assert.equal(comprobarEdadAlta(activo, { mayorDeEdad: true }, HOY, true), 'OK');
  assert.equal(comprobarEdadAlta(POLITICA_POR_DEFECTO, {}, HOY, true), 'OK');
});

test('rutas de alta: exigen la declaración en ficha NUEVA y antes de cobrar; la compra de un cliente con ficha no la vuelve a pedir', () => {
  for (const ruta of ['app/api/public/checkout-embebido/route.ts', 'app/api/stripe/checkout/route.ts']) {
    const f = leer(ruta);
    const POST = f.slice(f.indexOf('export async function POST'));
    assert.match(POST, /comprobarEdadAlta\([^\n]*new Date\(\), true\)/, `${ruta}: exige declaración`);
    const rechazoNueva = POST.indexOf("if (!socioId && edadAlta === 'EDAD_NO_DECLARADA')");
    assert.ok(rechazoNueva > 0, `${ruta}: rechazo de ficha nueva sin declaración`);
    assert.ok(rechazoNueva < POST.indexOf('sessions.create') || POST.indexOf('sessions.create') === -1, `${ruta}: antes de crear la sesión de cobro`);
    for (const marca of ['stripe.paymentIntents.create', 'stripe.customers.create', 'reservarPlazaEtapa(', 'reservarMatricula(']) {
      const i = POST.indexOf(marca);
      assert.ok(i === -1 || rechazoNueva < i, `${ruta}: ${marca} antes del rechazo`);
    }
  }
  const s = leer('app/api/public/socio/route.ts');
  assert.match(s, /yaTieneFicha/);
  assert.ok(s.indexOf('comprobarEdadAlta(') < s.indexOf('registrarSociaPublica({'), 'registrar: la edad antes de crear la ficha');
});

test('importación: con el control activo y filas sin fecha se pide confirmación ANTES de insertar nada', () => {
  const f = leer('app/api/socios/import/route.ts');
  const pide = f.indexOf("codigo: 'CONFIRMA_MAYORES_DE_EDAD'");
  assert.ok(pide > 0 && pide < f.indexOf('.insert('), 'el 422 precede al insert');
  assert.match(leer('app/(dashboard)/clientas/importar/page.tsx'), /CONFIRMA_MAYORES_DE_EDAD/);
});

test('indicador público: solo expone un booleano y las pantallas de alta lo usan', () => {
  const p = leer('app/api/public/politica-alta/route.ts');
  assert.match(p, /exigeMayorDeEdad: p\.bloquearMenores === true/);
  assert.match(p, /altaMinima: p\.altaMinima === true/);
  assert.doesNotMatch(p, /saludDesactivada|iaDesactivada|exigirEvidenciaMandato/);
  for (const u of ['app/portal/[slug]/acceso/registro/page.tsx', 'app/reservar/[slug]/page.tsx', 'components/widget/formulario-acceso.tsx']) {
    assert.match(leer(u), /exigeMayorDeEdad/, u);
  }
});

test('alta manual (Clientes/caja): la BD exige la confirmación del equipo sin fecha, no la guarda y solo vale desde el navegador del equipo', () => {
  const m = leer('supabase/migrations/20261218120300_alta_manual_edad_declarada.sql');
  assert.doesNotMatch(m, /add column|grant /i); // sin columna ni grants nuevos en `socios`
  assert.match(m, /- '__edad_declarada_equipo'/); // clave de tránsito: se quita siempre, no se guarda
  assert.match(m, /EDAD_NO_DECLARADA/);
  assert.match(m, /v_rol = 'authenticated'/); // el servidor aplica su propia regla en código
  assert.match(m, /revoke all on function public\.socios_bloquear_menores\(\) from public, anon, authenticated/);
  assert.match(leer('lib/supabase-data.ts'), /__edad_declarada_equipo: edadDeclaradaEquipo/);
  assert.match(leer('lib/errores.ts'), /EDAD_NO_DECLARADA/);
  for (const u of ['app/(dashboard)/clientas/page.tsx', 'components/clientas/nuevo-cliente.tsx']) assert.match(leer(u), /exigeMayorDeEdad/, u);
  const v1 = leer('app/api/v1/clientas/route.ts');
  assert.ok(v1.indexOf('comprobarEdadAlta(') > 0 && v1.indexOf('comprobarEdadAlta(') < v1.indexOf('registrarSociaPublica({'));
});

test('alta mínima: opt-in por estudio; por defecto se piden los mismos campos que siempre', () => {
  const defecto = politicaDeFila({});
  const minima = politicaDeFila({ politica_alta_minima: true });
  assert.equal(defecto.altaMinima, false);
  assert.equal(politicaDeFila({ politica_alta_minima: 'true' }).altaMinima, false, 'solo `true` activa');
  assert.equal(POLITICA_SI_FALLA_LA_LECTURA.altaMinima, false, 'si falla la lectura no se relaja nada');
  assert.deepEqual(camposObligatoriosAlta(defecto, 'panel'), ['nombre', 'apellidos']);
  assert.deepEqual(camposObligatoriosAlta(defecto, 'checkoutInvitada'), ['nombre', 'email', 'telefono']);
  assert.deepEqual(camposObligatoriosAlta(minima, 'panel'), ['nombre']);
  assert.deepEqual(camposObligatoriosAlta(minima, 'checkoutInvitada'), ['nombre', 'email']);
  // no toca los demás ajustes
  assert.equal(minima.bloquearMenores, false);
  assert.equal(minima.saludDesactivada, false);
});

test('alta mínima: las pantallas la usan y el valor por defecto sigue exigiendo apellidos y teléfono', () => {
  assert.match(leer('app/api/estudio/politica-datos/route.ts'), /politica_alta_minima/);
  assert.match(leer('app/(dashboard)/clientas/page.tsx'), /!altaMinima && !form\.apellidos/);
  assert.match(leer('components/clientas/nuevo-cliente.tsx'), /!altaMinima && !datos\.apellidos\.trim\(\)/);
  assert.match(leer('components/reserva/pantalla-reserva.tsx'), /telefonoAceptable\(loginForm\.telefono, altaMinima\)/);
  assert.match(leer('app/reservar/[slug]/page.tsx'), /telefonoAceptable\(loginForm\.telefono, altaMinima\)/);
  assert.match(leer('lib/student/usar-exige-mayor-edad.ts'), /altaMinima: false/);
});
