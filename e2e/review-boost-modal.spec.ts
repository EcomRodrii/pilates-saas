import { test, expect, type Page, type Route } from '@playwright/test';

// ─────────────────────────────────────────────────────────────────────────────
// Review Boost — prueba real del flujo completo en navegador: el modal
// aparece cuando el estudio está marcado elegible, CUALQUIER nota sigue el
// mismo camino (sin premio y sin enlaces a Capterra/GetApp), y una vez
// respondido no vuelve a aparecer al recargar.
// ─────────────────────────────────────────────────────────────────────────────

const AUTH_UID = 'auth-e2e-duena';
const STUDIO_ID = 'studio-test';
const STORAGE_KEY = 'sb-example-auth-token';

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

async function montarDashboard(page: Page, opts: {
  elegible?: boolean;
  mostrado?: boolean;
  /** Cierre sin responder anterior: con ≥14 días y `veces` < 2, el modal reaparece. */
  pospuesto?: string | null;
  veces?: number;
  feedbackPost?: { status: number; body: unknown };
} = {}) {
  const {
    elegible = true, mostrado = false, pospuesto = null, veces = 0,
    feedbackPost = { status: 200, body: { estado: 'guardado' } },
  } = opts;
  const feedbackRequests: unknown[] = [];

  await page.addInitScript(([key, uid]) => {
    localStorage.setItem(key, JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh',
      expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: {
        id: uid, email: 'duena@example.com', aud: 'authenticated',
        role: 'authenticated', app_metadata: {}, user_metadata: {},
        created_at: '2026-01-01T00:00:00Z',
      },
    }));
  }, [STORAGE_KEY, AUTH_UID] as const);

  await page.route('**/api/**', route => json(route, {}));
  await page.route('**/api/layout**', route =>
    json(route, { orden: [], ocultos: [], menuPosition: 'lateral', home: { orden: [], ocultos: [] } }));
  await page.route('**/api/billing/estado**', route => json(route, { bloqueado: false }));
  await page.route('**/api/theme**', route =>
    json(route, { primary: '#6D28D9', secondary: '#7C3AED', logoUrl: null, radius: 12 }));
  await page.route('**/api/decisiones**', route => json(route, {
    resumen: null,
    veredicto: { tipo: 'SIN_ANALIZAR', recomendacion: null, fraseConfianza: null, semanaTranquila: false },
    seguimiento: [], prioridades: [], masSituaciones: [], porEspecialista: [], actividad: [],
  }));
  await page.route('**/api/growth/review-boost/feedback', route => {
    feedbackRequests.push(route.request().postDataJSON());
    return json(route, feedbackPost.body, feedbackPost.status);
  });

  await page.route('**/rest/v1/**', route => json(route, []));
  // Con estado: un PATCH se aplica y la siguiente carga lo lee, como la BD.
  const estudio: Record<string, unknown> = {
    id: STUDIO_ID, nombre: 'Studio Carmen', slug: 'studio-carmen', owner_auth_user_id: AUTH_UID,
    review_boost_elegible_en: elegible ? '2026-08-20T06:00:00Z' : null,
    review_boost_mostrado_en: mostrado ? '2026-08-20T07:00:00Z' : null,
    review_boost_pospuesto_en: pospuesto,
    review_boost_veces_mostrado: veces,
  };
  const escriturasEstudio: Record<string, unknown>[] = [];
  await page.route('**/rest/v1/studios**', route => {
    const req = route.request();
    if (req.method() === 'PATCH') {
      const cambios = req.postDataJSON() as Record<string, unknown>;
      escriturasEstudio.push(cambios);
      Object.assign(estudio, cambios);
      // `dbUpdateStudio` pide `select=id` y cuenta filas: con un 204 sin cuerpo
      // contaría como no guardado y saldría el aviso global de escritura
      // fallida, cuyo ✕ también se llama «Cerrar».
      return json(route, [{ id: STUDIO_ID }]);
    }
    return json(route, estudio);
  });
  await page.route('**/rest/v1/rpc/current_studio_id', route => json(route, STUDIO_ID));

  await page.goto('/dashboard');
  return { feedbackRequests, escriturasEstudio };
}

test.describe('Review Boost — modal tras el trial', () => {
  test('estudio elegible: aparece el modal de valoración', async ({ page }) => {
    await montarDashboard(page, { elegible: true });
    await expect(page.getByText('¿Qué te está pareciendo Tentare?')).toBeVisible({ timeout: 30_000 });
  });

  test('estudio NO elegible: el dashboard carga normal y el modal no aparece', async ({ page }) => {
    await montarDashboard(page, { elegible: false });
    await expect(page.getByText('Clientes hoy')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('¿Qué te está pareciendo Tentare?')).toHaveCount(0);
  });

  test('ya mostrado antes: no se repite en una nueva carga', async ({ page }) => {
    await montarDashboard(page, { elegible: true, mostrado: true });
    await expect(page.getByText('Clientes hoy')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('¿Qué te está pareciendo Tentare?')).toHaveCount(0);
  });

  test('recargar con el modal abierto NO lo vuelve a enseñar: se apunta al enseñarlo', async ({ page }) => {
    // «Entro, recargo y pum, otra vez la reseña» (14-sep): solo se apuntaba al
    // CERRAR, así que recargar o salir con el modal abierto no escribía nada.
    const { escriturasEstudio } = await montarDashboard(page, { elegible: true });
    await expect(page.getByText('¿Qué te está pareciendo Tentare?')).toBeVisible({ timeout: 30_000 });

    // Contador: sin esta escritura, que no salga al recargar no probaría nada.
    await expect.poll(() => escriturasEstudio.length, { timeout: 10_000 }).toBeGreaterThan(0);
    expect(escriturasEstudio[0].review_boost_veces_mostrado).toBe(1);
    expect(escriturasEstudio[0].review_boost_mostrado_en).toBeTruthy();
    expect(escriturasEstudio[0].review_boost_pospuesto_en).toBeTruthy();

    await page.reload();
    await expect(page.getByText('Clientes hoy')).toBeVisible({ timeout: 30_000 });
    // Margen para que el estudio cargue y el modal decida: sin él, «no está» podría ser «aún no».
    await page.waitForTimeout(2_000);
    await expect(page.getByText('¿Qué te está pareciendo Tentare?')).toHaveCount(0);
  });

  // El fallo que se corrigió: 4-5★ daba un 20 % y los enlaces; 1-3★, no.
  for (const nota of [1, 3, 5]) {
    test(`${nota}★: mismo camino, sin premio ni enlaces a plataformas`, async ({ page }) => {
      const { feedbackRequests } = await montarDashboard(page, { elegible: true });
      const modal = page.getByRole('dialog', { name: '¿Qué te está pareciendo Tentare?' });
      await expect(modal).toBeVisible({ timeout: 30_000 });

      // Sin nota no se manda nada.
      await expect(modal.getByRole('button', { name: 'Enviar' })).toBeDisabled();
      await modal.getByRole('radio').nth(nota - 1).click();
      await modal.getByLabel('Comentario').fill('El calendario tarda en cargar.');
      expect(feedbackRequests).toEqual([]);
      await modal.getByRole('button', { name: 'Enviar' }).click();

      const gracias = page.getByRole('dialog', { name: 'Gracias por tu opinión' });
      await expect(gracias).toBeVisible({ timeout: 10_000 });
      await expect(gracias.getByText('Ya la tenemos. No volveremos a preguntártelo.')).toBeVisible();
      await expect(gracias.getByText(/descuento|%/)).toHaveCount(0);
      await expect(gracias.getByRole('link')).toHaveCount(0);
      expect(feedbackRequests).toEqual([{ rating: nota, comentario: 'El calendario tarda en cargar.' }]);
    });
  }

  test('ya había valorado (409): se le dice y no se le vuelve a preguntar', async ({ page }) => {
    await montarDashboard(page, {
      mostrado: true, pospuesto: '2026-08-26T09:00:00Z', veces: 1,
      feedbackPost: { status: 409, body: { error: 'Ya nos habías compartido tu opinión, gracias de nuevo.' } },
    });
    await expect(page.getByText('¿Qué te está pareciendo Tentare?')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('radio', { name: '5 estrellas' }).click();
    await page.getByRole('button', { name: 'Enviar' }).click();

    await expect(page.getByText('Ya nos habías dado tu opinión')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/20% de descuento/)).toHaveCount(0);
    await page.getByRole('button', { name: 'Cerrar', exact: true }).first().click();
    await expect(page.getByText('Ya nos habías dado tu opinión')).toHaveCount(0);
  });

  test('si no se guarda, se dice y se conserva lo escrito', async ({ page }) => {
    await montarDashboard(page, { feedbackPost: { status: 500, body: { error: 'x' } } });
    await expect(page.getByText('¿Qué te está pareciendo Tentare?')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('radio', { name: '2 estrellas' }).click();
    await page.getByLabel('Comentario').fill('Algo que mejorar');
    await page.getByRole('button', { name: 'Enviar' }).click();
    await expect(page.getByText(/No hemos podido guardar tu opinión/)).toBeVisible();
    await expect(page.getByLabel('Comentario')).toHaveValue('Algo que mejorar');
  });
});
