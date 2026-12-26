import { expect, test, type Locator, type Page } from '@playwright/test';

// Lo que comparten las pruebas del marco del alta (alta-foco.spec.ts y primera-clase-foco.spec.ts): que nada se salga,
// cuándo ha acabado de moverse y las capturas de cada tamaño.

export const titulo = (donde: Page | Locator, name: string | RegExp) => donde.getByRole('heading', { level: 1, name });
export const seguir = (donde: Page | Locator, name = 'Seguir') => donde.getByRole('button', { name, exact: true });

/**
 * Nada que se lea o se pulse queda fuera a lo ancho. No vale el `scrollWidth` de `.al`: cuenta también la luz del
 * fondo, que se mueve por fuera a propósito y está recortada.
 */
export async function sinDesborde(page: Page) {
  const fuera = () => page.evaluate(() => {
    const ancho = document.documentElement.clientWidth;
    const malos = [...document.querySelectorAll<HTMLElement>('.al-cab *, .al-linea *, .al-engrande, .al-hoja *')].filter((e) => {
      if (e.closest('[aria-hidden="true"], .sr-only')) return false;
      const c = e.getBoundingClientRect();
      return c.width > 0 && (c.left < -1 || c.right > ancho + 1);
    }).map((e) => `${e.tagName.toLowerCase()}.${e.className}: ${e.textContent?.slice(0, 40)}`);
    if (document.documentElement.scrollWidth > ancho) malos.push('la página entera');
    return malos;
  });
  await expect.poll(fuera, { message: 'nada se sale a lo ancho', timeout: 5_000 }).toEqual([]);
}

// La carpeta que el CI ya sube de cada PR (ci.yml): sin preview de Vercel, el diseño se revisa ahí. Datos inventados.
const FOTOS = 'test-results/capturas-rendimiento/alta';

type Tamano = readonly [donde: string, ancho: number, alto: number];
export const MOVIL: Tamano = ['movil', 390, 844];
export const IPAD: Tamano[] = [['ipad-vertical', 820, 1180], ['ipad-horizontal', 1180, 820]];
export const ESCRITORIO: Tamano = ['escritorio', 1440, 900];

/** El proyecto de Safari es un iPhone (pinta al triple): ahí, iPhone e iPad. El escritorio, en Chrome. */
export const enEsteNavegador = (todos: Tamano[]) => todos.filter((t) => t !== ESCRITORIO || test.info().project.name !== 'webkit-publico');

/** Hasta que acaba de moverse, no un tiempo fijo: en el CI, Safari puede tardar más de un segundo en pintar un fotograma. */
export async function quieta(page: Page) {
  await page.evaluate(async () => {
    const fotograma = () => new Promise(requestAnimationFrame);
    const vivas = () => document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getComputedTiming().endTime) < 4_000);
    const tope = Date.now() + 15_000;
    do { await fotograma(); await fotograma(); } while (vivas().length && Date.now() < tope);
  });
}

/** La pantalla que hay delante, en cada tamaño: que nada se salga y cómo se ve. `ALTA_FOTOS=ipad`: solo esos, para ir por tandas. */
export async function fotos(page: Page, n: string, todos: Tamano[] = [MOVIL, ...IPAD, ESCRITORIO]) {
  const tamanos = enEsteNavegador(todos);
  for (const [donde, width, height] of tamanos.filter(([d]) => d.startsWith(process.env.ALTA_FOTOS ?? ''))) {
    await page.setViewportSize({ width, height });
    await quieta(page);
    await sinDesborde(page);
    await page.screenshot({ path: `${FOTOS}/${test.info().project.name}/${donde}-${n}.png` });
  }
  const [, width, height] = tamanos.at(-1)!;
  await page.setViewportSize({ width, height });
}
