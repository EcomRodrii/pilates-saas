import { test } from '@playwright/test';
import { montar, ir, enOscuro } from './panel-sembrado';
import { esRutaCongelada } from '../lib/frozen-features.ts';

// ─────────────────────────────────────────────────────────────────────────────
// Auditoría visual del panel. No afirma nada: deja las imágenes en
// test-results/ para mirarlas.
//
// Con datos SEMBRADOS, no vacíos: un panel sin filas enseña estados iniciales
// —que también hay que revisar, pero son otra cosa— y no cómo se ve la pantalla
// cuando el estudio lleva meses funcionando, que es donde se rompen las
// rejillas, se desbordan los textos y aparecen los huecos.
//
// Hermana de `caja-captura.spec.ts`, que hace lo mismo con el TPV.
// ─────────────────────────────────────────────────────────────────────────────

// Cada test carga una pantalla ENTERA. Con los 30 s por defecto no cabe: solo
// esperar a que el panel monte y a que se vayan sus esqueletos puede llevarse
// 25, y entonces el test muere sin haber capturado nada. Mismo motivo y mismo
// valor que en `panel-contraste.spec.ts`.
test.describe.configure({ timeout: 60_000 });

const RUTAS = [
  'dashboard', 'rendimiento', 'rendimiento?tab=oportunidades', 'rendimiento?tab=autopilot', 'rendimiento?tab=campanas', 'calendario', 'clientas',
  'cobros', 'equipo', 'informes', 'productos', 'configuracion', 'citas',
  // Segunda tanda: el resto del panel vivo. Fuera quedan las tres congeladas
  // (/chat, /ondemand y el kiosko), las cuatro que solo redirigen a /cobros
  // (/facturas, /pagos, /socios, /transacciones) y las dos que redirigen a
  // /dashboard mientras el módulo de marketing está apagado (/contenido,
  // /marketing): ninguna de esas seis pinta pantalla propia.
  //
  // `network/buscar` sigue en la lista pero la quita el filtro mientras Network
  // esté congelado (2-oct-2026): el guardia del panel la rebota a /dashboard y la
  // captura salía de un punto al azar de esa carrera, o expiraba esperándola.
  // Medido y explicado en `panel-contraste.spec.ts`.
  'cierre', 'comunidad', 'explorar-funciones',
  'libreta', 'mensajeria', 'mi-perfil', 'migracion',
  'notificaciones', 'primeros-pasos', 'primeros-pasos/tu-horario', 'sustituciones', 'network/buscar',
].filter((ruta) => !esRutaCongelada(`/${ruta}`));

// ⚠️ Un test POR PANTALLA, no un bucle dentro de un test. Con el bucle, diez
// rutas por tres segundos de espera se comían el límite de 30 s por test de
// Playwright y la corrida moría a la segunda captura, dejando ocho pantallas
// sin mirar — que es como no auditar nada.
for (const ruta of RUTAS) {
  test(`escritorio — ${ruta}`, async ({ page }) => {
    await montar(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await ir(page, ruta);
    await page.screenshot({ path: `test-results/panel-${ruta.replace(/\W+/g, '-')}.png`, fullPage: false });
  });
}

// El panel tiene modo oscuro desde siempre y nunca se había capturado. Es donde
// aparecen los colores calculados para fondo claro puestos sobre fondo oscuro:
// `.dark` y las custom properties de marca viven en el MISMO div, y un `style`
// en línea gana a una regla de clase.
for (const ruta of ['dashboard', 'productos', 'cobros', 'clientas', 'equipo']) {
  test(`escritorio oscuro — ${ruta}`, async ({ page }) => {
    await montar(page);
    await enOscuro(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await ir(page, ruta);
    await page.screenshot({ path: `test-results/oscuro-${ruta}.png`, fullPage: false });
  });
}

for (const ruta of ['dashboard', 'calendario', 'clientas', 'cobros']) {
  test(`iPad — ${ruta}`, async ({ page }) => {
    await montar(page);
    await page.setViewportSize({ width: 834, height: 1112 });
    await ir(page, ruta);
    await page.screenshot({ path: `test-results/tablet-${ruta}.png`, fullPage: false });
  });
}
