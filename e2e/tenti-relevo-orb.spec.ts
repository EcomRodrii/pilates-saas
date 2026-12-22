import { test, expect, type Page, type Route } from '@playwright/test';
import { montarHome } from './hoy-home-mock';
import { montar, ir, AUTOPILOT_EN_PAUSA } from './panel-sembrado';
import { HUELLA_DEL_MOTOR, recolectarScripts } from './recolector-scripts';

// ─────────────────────────────────────────────────────────────────────────────
// Tenti releva al Orb (5-oct-2026, decisión del fundador): donde estaba el Orb
// va Tenti, y desde esa tarde VIVO (el canvas del motor a tamaño de icono, como
// en /interno/tenti). Lo que se fija aquí, en las pantallas donde se ve a
// diario:
//   · está en cada sitio donde estaba el Orb, y en ninguno más de la pantalla;
//   · en reposo, siempre: ni un recuento, ni algo esperando tu visto bueno, ni
//     el interruptor del piloto le cambian la cara (eso lo dice el texto);
//   · es decorativo (aria-hidden): su nombre no se cuela en el del enlace;
//   · cada icono pinta su canvas dentro de su caja, y en reposo no hay ninguna
//     animación CSS sin fin (respirar es de 'pensando');
//   · en Automatizaciones, NINGUNO (fundador, 6-oct-2026: «En Automatizaciones
//     quita a Tenti»): vuelve la baldosa del Zap. Autopilot, encima, sí lo lleva.
// El rendimiento, que no suena y tocarlo: e2e/tenti-vivo.spec.ts.
// Los dos sitios donde piensa (un botón de IA y «Analizar») tienen su prueba
// junto a su andamiaje: preparar-clase-ia.spec.ts y migracion-mapeo-de-planes.
// Cuántos hay y dónde, en el código, lo vigila lib/tenti/donde-vive-tenti.test.ts.
// ─────────────────────────────────────────────────────────────────────────────

// En local cada pantalla se compila la primera vez que se pide (en CI se sirve
// ya construida).
test.describe.configure({ timeout: 120_000 });

const json = (r: Route, body: unknown, status = 200) =>
  r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const tenti = (page: Page) => page.locator('[data-tenti-icono]');

/** Todos los Tentis de la página vivos (un canvas por icono, en el mismo
 *  estado que su icono) y decorativos, ningún resto del Orb, y además tantos
 *  canvas sueltos como se digan. Qué estado lleva cada uno lo dice cada test: desde el 5-oct no es
 *  siempre 'reposo' (lib/tenti/momentos.ts). */
async function todosVivosYDecorativos(page: Page, { canvas = 0 } = {}) {
  const iconos = await tenti(page).all();
  for (const t of iconos) {
    await expect(t).toHaveAttribute('aria-hidden', 'true');
    await expect(t.locator('canvas[data-tenti]')).toHaveCount(1, { timeout: 30_000 });
    await expect(t.locator('canvas[data-tenti]')).toHaveAttribute('data-estado', (await t.getAttribute('data-estado'))!);
  }
  await expect(page.locator('.orb-tentare')).toHaveCount(0);
  await expect(page.locator('canvas[data-tenti]')).toHaveCount(iconos.length + canvas);
  for (const c of await page.locator('canvas[data-tenti]').all()) {
    await expect(c).toHaveAttribute('aria-hidden', 'true');
  }
}

/** Animaciones CSS sin fin corriendo en un Tenti de icono. En reposo, ninguna:
 *  respirar es de 'pensando', con una petición en vuelo. Lo vivo es el canvas. */
const animacionesSinFin = (page: Page) => page.evaluate(() => document.getAnimations().filter((a) => {
  const objetivo = (a.effect as KeyframeEffect | null)?.target as Element | null;
  return a.playState === 'running' && a.effect?.getTiming().iterations === Infinity && !!objetivo?.closest('[data-tenti-icono]');
}).length);

// Algo en marcha y algo resuelto: así se pintan los dos bloques de la bandeja.
const BANDEJA_CON_MARCHA = {
  aplica: true, nDecidir: 0, titulo: 'Nada espera tu visto bueno', decidir: [],
  enMarcha: [{ id: 'sustitucionesBuscando', n: 1, texto: 'Buscando sustituta para una clase', href: '/sustituciones' }],
  resuelto: [{ id: 'sustitucionesCubiertas24h', n: 1, texto: 'Una clase cubierta por una sustituta', href: '/sustituciones' }],
};

test.describe('Resumen: Tenti en los tres sitios donde estaba el Orb', () => {
  test('el propietario lo ve en el enlace de automatizaciones, en la tira del día y en lo que Tentare está haciendo', async ({ page }) => {
    const scripts = recolectarScripts(page);
    await montarHome(page, { estadoEstudio: BANDEJA_CON_MARCHA });

    const banner = page.getByRole('link', { name: /Sistema autónomo/ });
    await expect(banner).toBeVisible({ timeout: 60_000 });
    await expect(banner.locator('[data-tenti-icono][aria-hidden="true"]')).toHaveCount(1);
    // Decorativo: el enlace se sigue llamando como dice su texto.
    await expect(page.getByRole('link', { name: /Tenti/i })).toHaveCount(0);

    // La tira de lo que ha visto Tentare en la agenda (la agenda del arnés
    // tiene huecos y una clase sin instructora).
    const tira = page.getByText(/^Tentare ha encontrado/);
    await expect(tira).toBeVisible();
    await expect(tira.locator('xpath=..').locator('[data-tenti-icono]')).toHaveCount(1);

    // La bandeja: Tenti firma lo que está en marcha; lo resuelto lleva su Check.
    const bandeja = page.getByRole('region', { name: 'Lo que espera tu visto bueno' });
    await expect(bandeja.getByText('Tentare lo está haciendo').locator('[data-tenti-icono]')).toHaveCount(1);
    await expect(bandeja.getByText('Resuelto por Tentare').locator('svg.lucide-check')).toHaveCount(1);
    await expect(bandeja.getByText('Resuelto por Tentare').locator('[data-tenti-icono]')).toHaveCount(0);

    await expect(tenti(page)).toHaveCount(3);
    await todosVivosYDecorativos(page);
    // Cada uno en su estado (lib/tenti/momentos.ts): lo que está en marcha,
    // 'trabajando'; los otros dos, la firma.
    await expect(bandeja.getByText('Tentare lo está haciendo').locator('[data-tenti-icono]')).toHaveAttribute('data-estado', 'trabajando');
    await expect(banner.locator('[data-tenti-icono]')).toHaveAttribute('data-estado', 'reposo');
    await expect(tira.locator('xpath=..').locator('[data-tenti-icono]')).toHaveAttribute('data-estado', 'reposo');
    expect(await animacionesSinFin(page)).toBe(0);
    // El motor llega, pero aparte (dynamic()): que no viaje en el chunk de la
    // pantalla lo vigila lib/tenti/donde-vive-tenti.test.ts.
    await expect.poll(() => scripts.contiene(HUELLA_DEL_MOTOR), { timeout: 30_000 }).toBe(true);
  });

  for (const rol of ['RECEPCION', 'MANAGER'] as const) {
    test(`${rol}: sin el enlace de automatizaciones, pero con Tenti donde lo veía el Orb`, async ({ page }) => {
      await montarHome(page, { rol, estadoEstudio: BANDEJA_CON_MARCHA });
      await expect(page.getByText(/^Tentare ha encontrado/)).toBeVisible({ timeout: 60_000 });
      await expect(page.getByRole('region', { name: 'Lo que espera tu visto bueno' }).getByText('Tentare lo está haciendo')).toBeVisible();
      // /automatizaciones es solo de la propietaria: su enlace no está.
      await expect(page.getByRole('link', { name: /Sistema autónomo/ })).toHaveCount(0);
      await expect(tenti(page)).toHaveCount(2);
      await todosVivosYDecorativos(page);
    });
  }
});

function logPendiente() {
  return {
    id: 'log-pend', studio_id: 'studio-test', rule_id: null, rule_name: 'Aviso de cobro pendiente',
    socio_id: null, socio_nombre: null, paso_index: 0, accion: 'ENVIAR_EMAIL',
    resultado: 'PENDIENTE_ADMIN', detalle: null, mensaje_cliente: null,
    ejecutado_en: new Date().toISOString(), proxima_accion_en: null, recibo_id: null, automatizacion_id: null,
  };
}

const automatizaciones = (page: Page) => page.locator('[data-tour="automatizaciones-vista"]');
const briefing = (page: Page) => page.locator('div.rounded-2xl.bg-primary', { has: page.getByRole('heading', { level: 2 }) });

test.describe('Automatizaciones, sin Tenti: la baldosa del Zap de siempre', () => {
  // Fundador, 6-oct-2026: «En Automatizaciones quita a Tenti». Ni el canvas del
  // resumen del día, ni el icono de «Sistema autónomo», ni el de «Esto ya lo
  // hace Tentare». Los textos del resumen, los mismos. Comparte pestaña con
  // Autopilot (21-dic-2026), que sí lo lleva: se mira solo su parte.
  test('ningún Tenti, el Zap en el resumen, y el resumen solo afirma lo que cuenta', async ({ page }) => {
    await montar(page);
    await ir(page, 'rendimiento?tab=autopilot');

    // Lo que cuenta son las automatizaciones que esperan tu visto bueno, no
    // «nada pendiente» en general (ese era el texto, y no era verdad).
    await expect(page.getByText(/^Ninguna automatización espera tu visto bueno\./)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/Hoy no tienes nada pendiente/)).toHaveCount(0);
    await expect(briefing(page).locator('svg.lucide-zap')).toHaveCount(1);
    await expect(briefing(page).getByText('Sistema autónomo')).toBeVisible();

    await page.getByRole('button', { name: 'Reglas', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Esto ya lo hace Tentare, sin que configures nada' })).toBeVisible();
    await expect(automatizaciones(page).locator('[data-tenti-icono]')).toHaveCount(0);
    await expect(automatizaciones(page).locator('canvas[data-tenti]')).toHaveCount(0);
  });

  test('con algo esperando, el texto lo dice, sin Tenti', async ({ page }) => {
    await montar(page);
    // DESPUÉS del arnés: la última ruta registrada gana.
    let lecturas = 0;
    await page.route('**/rest/v1/automation_logs**', (r) => { lecturas++; return json(r, [logPendiente()]); });
    await ir(page, 'rendimiento?tab=autopilot');

    await expect(page.getByText(/1 caso que requiere tu atención/)).toBeVisible({ timeout: 60_000 });
    expect(lecturas).toBeGreaterThan(0);
    await expect(page.getByText(/^Ninguna automatización espera tu visto bueno/)).toHaveCount(0);
    await expect(briefing(page).locator('svg.lucide-zap')).toHaveCount(1);
    await expect(automatizaciones(page).locator('[data-tenti-icono]')).toHaveCount(0);
    await expect(automatizaciones(page).locator('canvas[data-tenti]')).toHaveCount(0);
  });
});

test('Importar clientes: el enlace a la migración automática lleva a Tenti, y ningún ✨', async ({ page }) => {
  await montar(page);
  await ir(page, 'clientas/importar');
  const enlace = page.getByRole('link', { name: /Vienes de otro software/ });
  await expect(enlace).toBeVisible({ timeout: 60_000 });
  await expect(enlace).toHaveAttribute('href', '/migracion');
  await expect(enlace.locator('[data-tenti-icono]')).toHaveCount(1);
  await expect(tenti(page)).toHaveCount(1);
  await todosVivosYDecorativos(page);
  await expect(page.getByText('✨')).toHaveCount(0);
});

test('Rendimiento: Autopilot lleva a Tenti, quieto en pausa y activo, y encenderlo pide confirmación', async ({ page }) => {
  const scripts = recolectarScripts(page);
  await montar(page);
  // El guardado, como el servidor: la pantalla manda SOLO lo que cambió
  // (`cambiosDeConfig`), el servidor lo fusiona con lo guardado y devuelve la
  // config completa. DESPUÉS del arnés, que contesta al GET con esta misma
  // config de partida (panel-sembrado.ts).
  let guardada: Record<string, unknown> = { ...AUTOPILOT_EN_PAUSA };
  const cuerpos: unknown[] = [];
  await page.route((u) => u.pathname === '/api/decisiones/autonomia', (r) => {
    if (r.request().method() !== 'PUT') return r.fallback();
    const cambio = r.request().postDataJSON() as Record<string, unknown>;
    cuerpos.push(cambio);
    guardada = { ...guardada, ...cambio };
    return json(r, { config: guardada });
  });
  await ir(page, 'rendimiento?tab=autopilot');

  const autopilot = page.getByRole('region', { name: 'Estado de Autopilot' });
  await expect(autopilot.getByText('En pausa')).toBeVisible({ timeout: 60_000 });
  // El único de la pestaña: Automatizaciones, debajo, no lo lleva.
  await expect(autopilot.locator('[data-tenti-icono]')).toHaveCount(1);
  await expect(tenti(page)).toHaveCount(1);
  await todosVivosYDecorativos(page);

  // Desde que se enciende escribe a clientes sin preguntar: se confirma, y cancelar no guarda nada.
  const dialogo = page.getByRole('dialog', { name: '¿Activar Autopilot?' });
  await autopilot.getByRole('button', { name: 'Activar Autopilot' }).click();
  await dialogo.getByRole('button', { name: 'Volver' }).click();
  await expect(dialogo).toHaveCount(0);
  expect(cuerpos).toEqual([]);

  await autopilot.getByRole('button', { name: 'Activar Autopilot' }).click();
  await dialogo.getByRole('button', { name: 'Activar', exact: true }).click();
  await expect(autopilot.getByText('Activo', { exact: true })).toBeVisible();
  await expect(autopilot.getByRole('button', { name: 'Pausar Autopilot' })).toBeVisible();
  // Solo el interruptor: una pestaña desfasada no reenvía lo que no tocó.
  expect(cuerpos).toEqual([{ activa: true }]);
  // Encendido, Tenti sigue igual: si va o no lo dice la etiqueta.
  await expect(autopilot.locator('[data-tenti-icono]')).toHaveAttribute('data-estado', 'reposo');
  await expect(autopilot.locator('canvas[data-tenti]')).toHaveAttribute('data-estado', 'reposo');

  // La pausa es inmediata, y guardar después un cambio que estaba a medias NO lo vuelve a encender.
  const dias = page.getByLabel('Días entre mensajes a un mismo cliente');
  await dias.fill('');
  await dias.pressSequentially('14');
  await expect(dias).toHaveValue('14');
  await autopilot.getByRole('button', { name: 'Pausar Autopilot' }).click();
  await expect(autopilot.getByText('En pausa')).toBeVisible();
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeDisabled();
  await expect(autopilot.getByText('En pausa')).toBeVisible();
  expect(cuerpos).toEqual([{ activa: true }, { activa: false }, { diasEntreMensajes: 14 }]);
  expect(await scripts.contiene(HUELLA_DEL_MOTOR)).toBe(true);
});

test('las tres preguntas de apertura: Tenti donde estaba el Orb', async ({ page }) => {
  await montar(page);
  let lecturas = 0;
  await page.route((u) => u.pathname === '/api/opening', (r) => { lecturas++; return json(r, { visible: true, onboarding: null }); });
  await ir(page, 'bienvenido-apertura');
  await expect(page.getByRole('heading', { name: 'Una última cosa antes de entrar' })).toBeVisible({ timeout: 60_000 });
  expect(lecturas).toBeGreaterThan(0);
  await expect(tenti(page)).toHaveCount(1);
  // Son preguntas que se pueden dejar para luego: 'pregunta' (lib/tenti/momentos.ts).
  await expect(tenti(page)).toHaveAttribute('data-estado', 'pregunta');
  await todosVivosYDecorativos(page);
});

test('sin canvas 2D, cada icono es el Tenti quieto de siempre, en su misma caja', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, tipo: string, ...resto: unknown[]) {
      if (tipo === '2d') return null;
      return (original as (...a: unknown[]) => RenderingContext | null).call(this, tipo, ...resto);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  const scripts = recolectarScripts(page);
  await montarHome(page, { estadoEstudio: BANDEJA_CON_MARCHA });
  await expect(page.getByText(/^Tentare ha encontrado/)).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => scripts.contiene(HUELLA_DEL_MOTOR), { timeout: 30_000 }).toBe(true);
  await expect(tenti(page)).toHaveCount(3);
  await expect(page.locator('canvas[data-tenti]')).toHaveCount(0);
  for (const t of await tenti(page).all()) {
    await expect(t.locator('svg[data-tenti-svg]')).toHaveCount(1);
    const [caja, dibujo] = await Promise.all([t.boundingBox(), t.locator('svg').boundingBox()]);
    // El SVG ocupa la caja del icono, ni un píxel movido.
    expect(Math.abs(caja!.x - dibujo!.x)).toBeLessThan(0.6);
    expect(Math.abs(caja!.y - dibujo!.y)).toBeLessThan(0.6);
    expect(Math.abs(caja!.width - dibujo!.width)).toBeLessThan(0.6);
  }
});
