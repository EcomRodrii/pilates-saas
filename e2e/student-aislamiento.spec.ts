import { test, expect } from '@playwright/test';
import { SLUG, sembrarSociaLista } from './socia-lista';

// Aislamiento por estudio, desde la interfaz.
//
// La prueba de fondo se hizo contra el servidor real atacándolo con una sesión
// legítima (401 en reservar, cancelar y editar ficha ajena de otro estudio, y
// el `id` del cuerpo ignorado al actualizar). Esto cubre la otra mitad: que la
// APP no se cuele a un estudio que no es el suyo cambiando el slug.

test.describe('Student PWA · aislamiento', () => {
  test('un slug desconocido NUNCA enseña el interior de otro estudio', async ({ page }) => {
    // ⚠️ Aquí NO se comprueba el código 404, y es a propósito. La suite corre
    // con un Supabase falso (`example.supabase.co`), así que la resolución del
    // estudio —que es de SERVIDOR y `page.route` no puede interceptar— falla
    // siempre. Con eso, todo slug cae en «no se ha podido leer», que desde F3
    // es un caso distinto de «no existe»: el primero enseña el error boundary
    // con reintento (200) y solo el segundo da 404.
    //
    // Esa distinción es deliberada —un parpadeo de la base de datos no puede
    // decirle a una clienta que su estudio no existe— y hace que el CÓDIGO no
    // sea comprobable sin base de datos. Lo que sí se comprueba, y es lo que
    // importa para el aislamiento, es que por ahí no se cuela contenido.
    //
    // Lo que la guardia no deja ver es el INTERIOR: ni la navegación ni nada de lo suyo.
    await sembrarSociaLista(page);
    // El mock compartido da por buena la sesión en CUALQUIER slug, y de un estudio que no se puede leer el servidor
    // de verdad no contesta eso: aquí contesta lo que contesta sin base de datos, un error.
    await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
    await page.goto('/portal/estudio-que-no-existe');
    // Sin portada (maqueta de oct-2026), la guardia tapa la pantalla entera con su marco ocupado.
    await expect(page.locator('[aria-busy="true"]').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await expect(page.getByText(/huecos de hoy|tu próxima clase|tu bono/i)).toHaveCount(0);
  });

  test('todos los enlaces de la app cuelgan del slug del estudio', async ({ page }) => {
    // Un enlace absoluto ('/reservar') mandaría a la alumna a la página pública
    // de otro sitio o a la landing de Tentare. El paquete los trae así.
    await sembrarSociaLista(page);
    await page.goto(`/portal/${SLUG}`);
    // ⚠️ Por NOMBRE, no «la navegación» a secas. Inicio tiene dos landmarks de
    // navegación desde que existen las baldosas de accesos rápidos —«Principal»
    // (la barra de abajo) y «Accesos rápidos»—, y las dos con su etiqueta, que
    // es como debe ser. Un `getByRole('navigation')` pelado resolvía a dos y
    // reventaba por modo estricto. Aquí lo que se comprueba es que el marco de
    // la app montó, o sea la barra.
    await expect(page.getByRole('navigation', { name: 'Principal' })).toBeVisible({ timeout: 30_000 });

    const hrefs = await page.locator('a[href^="/"]').evaluateAll(
      (as) => as.map((a) => a.getAttribute('href') ?? ''),
    );
    // Las dos salidas a Tentare (no a otro estudio): «Tus estudios» y, sin ficha aquí, la cuenta de Tentare.
    const deTentare = ['/portal/offline', '/app/inicio', '/app/cuenta'];
    const fuera = hrefs.filter((h) => !h.startsWith(`/portal/${SLUG}`) && !deTentare.includes(h));
    expect(fuera, `enlaces fuera del estudio: ${fuera.join(', ')}`).toEqual([]);
  });
});
