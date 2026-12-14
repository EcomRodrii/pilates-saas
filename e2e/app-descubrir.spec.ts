import { test, expect, type Page } from '@playwright/test';

// «Descubrir» en la app Tentare (7-dic-2026): quien la instala sin estudio ve estudios,
// horarios y plazas, y reserva en la página de reservas de ese estudio.

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
test.describe.configure({ timeout: 120_000 });

// Para mirar las pantallas a mano: CAPTURAS=/ruta npx playwright test app-descubrir
const foto = async (page: Page, nombre: string) => {
  if (process.env.CAPTURAS) { await page.waitForTimeout(600); await page.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png` }); }
};

// Reloj fijo a media mañana: con la hora real, de noche «dentro de 3 horas» ya es mañana y la clase cae en otro día.
const AHORA = new Date(new Date().setUTCHours(9, 0, 0, 0));
const en = (horas: number) => new Date(AHORA.getTime() + horas * 3_600_000).toISOString();
const clase = (id: string, horas: number, nombre: string, disciplina: string, libres = 4) => ({ id, inicio: en(horas), nombre, disciplina, libres });
const estudio = (slug: string, nombre: string, ciudad: string, provincia: string, resto: object = {}) => ({
  slug, nombre, ciudad, provincia, color: '#3E6A82', foto: null, disciplinas: ['reformer'], clases: [], ...resto,
});
const ESTUDIOS = [
  estudio('aurora', 'Estudio Aurora', 'Barcelona', '08', {
    foto: '/landing/fotos/sala-pilates-espejos-arco-anoche-1120.webp', disciplinas: ['reformer', 'mat'],
    clases: [clase('s1', 2, 'Reformer inicial', 'reformer'), clase('s2', 30, 'Mat fluido', 'mat', 2)],
  }),
  estudio('casa-core', 'Casa Core', 'Barcelona', '08', {
    foto: '/landing/fotos/reformers-madera-tapizado-negro-plazas-1024.webp', clases: [clase('s3', 5, 'Reformer', 'reformer', 1)],
  }),
  estudio('sala-norte', 'Sala Norte', 'Madrid', '28', { color: '#5B2A33', clases: [clase('s4', 26, 'Yoga suave', 'yoga')], disciplinas: ['yoga'] }),
  estudio('linea', 'Línea Barre', 'Valencia', '46', { color: '#6B5B3E' }),
];
const FICHA = {
  estudio: { slug: 'aurora', nombre: 'Estudio Aurora', direccion: 'C/ de ejemplo, 12', descripcion: 'Grupos pequeños y mucha calma.', ciudad: 'Barcelona', color: '#3E6A82', foto: '/landing/fotos/sala-pilates-espejos-arco-anoche-1120.webp' },
  clases: [
    { id: 's1', inicio: en(2), fin: en(2.84), nombre: 'Reformer inicial', foto: '/landing/fotos/reformers-madera-tapizado-negro-plazas-1024.webp', nivel: 'PRINCIPIANTE', descripcion: 'Primeros pasos en la máquina, en grupo pequeño y sin prisa.', instructora: 'Laia Prueba', instructoraFoto: null, sala: 'Sala 1', aforo: 8, libres: 3, precio: 18, abreEl: null },
    { id: 's5', inicio: en(3), fin: en(3.84), nombre: 'Mat fluido', foto: null, nivel: 'TODOS', descripcion: null, instructora: 'Núria Prueba', instructoraFoto: null, sala: null, aforo: 10, libres: 0, precio: null, abreEl: null },
  ],
};

async function montar(page: Page, lista: () => { status: number; body: unknown } = () => ({ status: 200, body: { estudios: ESTUDIOS } })) {
  const n = { lista: 0, ficha: 0 };
  await page.clock.setFixedTime(AHORA);
  await page.route('**/api/public/app/descubrir', (r) => {
    n.lista++;
    const x = lista();
    return r.fulfill({ status: x.status, contentType: 'application/json', body: JSON.stringify(x.body) });
  });
  await page.route('**/api/public/app/descubrir/aurora', (r) => { n.ficha++; return r.fulfill({ contentType: 'application/json', body: JSON.stringify(FICHA) }); });
  return n;
}

test('la primera vez: tres preguntas y sus estudios', async ({ page }) => {
  const n = await montar(page);
  await page.goto('/app/descubrir');
  await expect(page.getByRole('heading', { name: '¿Dónde empieza tu ritual?' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: /Barcelona.*2 estudios/ })).toBeVisible();
  await foto(page, '2-donde');
  await page.getByRole('button', { name: /Barcelona/ }).click();

  await expect(page.getByRole('heading', { name: '¿Qué te apetece explorar?' })).toBeVisible();
  await page.getByRole('button', { name: /Reformer/ }).click();
  await foto(page, '3-que');
  await page.getByRole('button', { name: 'Seguir' }).click();

  await expect(page.getByRole('heading', { name: '2 estudios cerca de ti' })).toBeVisible();
  await foto(page, '4-cerca');
  await page.getByRole('button', { name: 'Ver estudios' }).click();

  await expect(page.locator('[data-estudio]')).toHaveCount(2);
  await foto(page, '5-lista');
  expect(n.lista).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Guardar Casa Core en favoritos' }).click();
  await page.getByRole('link', { name: 'Favoritos' }).click();
  await expect(page.getByRole('heading', { name: 'Tus favoritos' })).toBeVisible();
  await expect(page.locator('[data-estudio]')).toHaveCount(1);

  // Al volver a abrirla ya no repite las preguntas, y se pueden ver todos.
  await page.goto('/app/descubrir');
  await expect(page.getByRole('heading', { name: 'Cerca de ti' })).toBeVisible();
  await page.getByRole('button', { name: 'Reformer', exact: true }).click();
  await page.getByRole('button', { name: 'Ver el mapa' }).click();
  await expect(page.getByRole('button', { name: 'Madrid: 1 estudio' })).toBeVisible();
  await foto(page, '6-mapa');
  await page.getByRole('button', { name: 'Todas' }).click();
  await expect(page.getByRole('link', { name: /Sala Norte/ })).toBeVisible();
});

test('del estudio a la clase, y reservar lleva a su página con la clase abierta', async ({ page }) => {
  const n = await montar(page);
  await page.goto('/app/descubrir/aurora');
  await expect(page.getByRole('heading', { name: 'Estudio Aurora' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('link', { name: /Mat fluido.*Completa/ })).toBeVisible();
  await expect(page.getByText('Grupos pequeños y mucha calma.')).toBeVisible();
  await foto(page, '7-estudio');
  await page.getByRole('link', { name: /Reformer inicial/ }).click();
  await expect(page.getByRole('heading', { name: 'Reformer inicial' })).toBeVisible();
  await expect(page.getByText('3 de 8')).toBeVisible();
  await expect(page.getByTestId('reservar')).toHaveAttribute('href', '/reservar/aurora?sesion=s1&directo=1');
  await foto(page, '8-clase');
  expect(n.ficha).toBeGreaterThan(0);
});

test('si la lista falla lo dice y deja reintentar; volver desde la primera pregunta lleva a la entrada', async ({ page }) => {
  let fallar = true;
  const n = await montar(page, () => (fallar ? { status: 500, body: { error: 'x' } } : { status: 200, body: { estudios: ESTUDIOS } }));
  await page.goto('/app/descubrir?v=lista');
  await expect(page.getByText('No hemos podido cargar los estudios.')).toBeVisible({ timeout: 60_000 });
  fallar = false;
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.locator('[data-estudio]')).toHaveCount(4);
  expect(n.lista).toBeGreaterThan(1);
  await foto(page, '9-todos');

  await page.goto('/app/descubrir');
  await page.getByRole('button', { name: 'Atrás' }).or(page.getByRole('button', { name: 'Volver' })).click();
  await expect(page.getByTestId('bienvenida')).toBeVisible({ timeout: 60_000 });
});
