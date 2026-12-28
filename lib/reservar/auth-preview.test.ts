import { test } from 'node:test';
import assert from 'node:assert/strict';
import { opcionesAuthPreviewReservas } from './auth-preview.ts';

test('solo el preview de Reservas aísla los clientes antes de arrancar; las opciones normales no se sobrescriben', async () => {
  const g = globalThis as unknown as { window?: unknown };
  const anterior = g.window;
  try {
    delete g.window;
    assert.deepEqual(opcionesAuthPreviewReservas(), {});
    const ventana = (pathname: string, search: string, iframe = false) => {
      const w: { self?: unknown; top?: unknown; location: { pathname: string; search: string } } = { location: { pathname, search } };
      w.self = w; w.top = iframe ? {} : w;
      return w;
    };
    for (const [pathname, search, iframe] of [['/reservar/estudio', '', false], ['/reservar/estudio', '?vista-previa=1', false], ['/reservar/estudio', '?embed=1', true], ['/portal/estudio', '?vista-previa=1', true], ['/configuracion', '?vista-previa=1', true]] as const) {
      g.window = ventana(pathname, search, iframe);
      assert.deepEqual(opcionesAuthPreviewReservas(), {});
    }
    const marco = ventana('/reservar/estudio', '?vista-previa=1', true);
    g.window = marco;
    const aisladas = { storageKey: 'sb-portal-preview-sin-sesion', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
    const { fetch, ...opciones } = opcionesAuthPreviewReservas();
    assert.deepEqual(opciones, aisladas);
    assert.ok(fetch);
    await assert.rejects(fetch, /vista previa no se reserva de verdad/);
    // Navegar dentro del preview no lo convierte en una página real con sesión.
    marco.location.search = '?tab=clases';
    assert.deepEqual(opcionesAuthPreviewReservas(), { ...aisladas, fetch });
    g.window = ventana('/reservar/estudio', '');
    assert.deepEqual(opcionesAuthPreviewReservas(), {}, 'no contamina otra ventana ni al auxiliar normal');
  } finally {
    if (anterior === undefined) delete g.window;
    else g.window = anterior;
  }
});
