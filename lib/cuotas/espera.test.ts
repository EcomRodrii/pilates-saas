import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barrerEsperaDeCuotas, motivoDeApuntar } from './espera.ts';

// Un `admin` mínimo: lo que la base decide (reclamo, ofertas) se prueba en supabase/tests contra Postgres; aquí, que el
// barrido manda UN aviso por oferta aunque se repita, y que un fallo de envío no marca la oferta como avisada.
function falso(opts: { reclamosGanados: number; falloEnvio?: boolean }) {
  let reclamos = 0; const marcadas: string[] = [];
  const oferta = { id: 'o1', socio_id: 's1', oferta_n: 1, oferta_expira_en: new Date(Date.now() + 3_600_000).toISOString() };
  // Cadena encadenable y «esperable»: devuelve lo que toca según la tabla y si se llegó a `gt` (la consulta de ofertas por avisar).
  const tabla = (nombre: string) => {
    let porAvisar = false;
    const datos = () => nombre === 'notification' ? [] : nombre === 'planes_tarifa' ? { nombre: 'Mix 4' } : nombre === 'studios' ? { slug: 'room58' } : porAvisar ? [oferta] : [{ studio_id: 'S', plan_id: 'P' }];
    const cadena: Record<string, unknown> = new Proxy({}, {
      get: (_t, prop) => {
        if (prop === 'then') return (res: (v: unknown) => void) => res({ data: datos(), error: null });
        return (...a: unknown[]) => { if (prop === 'gt' || (prop === 'eq' && a[1] === 'OFRECIDA')) porAvisar = true; return cadena; };
      },
    });
    return cadena;
  };
  const admin = {
    from: tabla,
    rpc: (fn: string, args: { p_id?: string }) => {
      if (fn === 'tarifa_espera_ofrecer') return Promise.resolve({ data: [], error: null });
      if (fn === 'tarifa_espera_reclamar_aviso') return Promise.resolve({ data: ++reclamos <= opts.reclamosGanados, error: null });
      if (fn === 'tarifa_espera_marcar_avisada') { marcadas.push(args.p_id!); return Promise.resolve({ data: true, error: null }); }
      return Promise.resolve({ data: null, error: null });
    },
  };
  return { admin: admin as never, marcadas, reclamos: () => reclamos };
}

test('barrido: un aviso por oferta; el segundo barrido (reclamo perdido) no avisa otra vez', async () => {
  const enviados: { dedupKey: string; type: string }[] = [];
  const f = falso({ reclamosGanados: 1 });
  const publicar = async (e: { dedupKey: string; type: string }) => { enviados.push(e); };
  const a = await barrerEsperaDeCuotas(f.admin, publicar, new Date(), { avisosReales: true });
  const b = await barrerEsperaDeCuotas(f.admin, publicar, new Date(), { avisosReales: true });
  assert.deepEqual([a.avisos, b.avisos], [1, 0]);
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].dedupKey, 'cuota-espera:o1:1');
  assert.equal(enviados[0].type, 'cuota.espera_plaza');
  assert.deepEqual(f.marcadas, ['o1']);
});

test('barrido: si el envío falla, la oferta NO queda marcada como avisada (se reintenta)', async () => {
  const f = falso({ reclamosGanados: 1 });
  const r = await barrerEsperaDeCuotas(f.admin, async () => { throw new Error('canal caído'); }, new Date(), { avisosReales: true });
  assert.equal(r.fallos, 1);
  assert.equal(r.avisos, 0);
  assert.deepEqual(f.marcadas, []);
});

test('motivos de alta en la espera', () => {
  assert.equal(motivoDeApuntar({ message: 'TARIFA_CERRADA' }), 'TARIFA_CERRADA');
  assert.equal(motivoDeApuntar({ message: 'otra cosa' }), null);
});

test('barrido con el interruptor apagado (por defecto): no reclama, no avisa, no marca; cuenta lo pausado', async () => {
  const enviados: unknown[] = [];
  const f = falso({ reclamosGanados: 1 });
  const r = await barrerEsperaDeCuotas(f.admin, async e => { enviados.push(e); });
  assert.deepEqual([r.avisos, r.pausados, r.fallos, enviados.length, f.reclamos(), f.marcadas.length], [0, 1, 0, 0, 0, 0]);
});

test('barrido: sin canal habilitado (omitida) NO es fallo y se cierra; fallo real o [] sin motivo sí se reintentan', async () => {
  const opc = { avisosReales: true };
  const a = falso({ reclamosGanados: 1 });
  const omitida = await barrerEsperaDeCuotas(a.admin, async () => ({ creadas: [], omitidas: 1, fallos: 0 }), new Date(), opc);
  assert.deepEqual([omitida.avisos, omitida.omitidos, omitida.fallos, a.marcadas.length], [0, 1, 0, 1]);
  const b = falso({ reclamosGanados: 1 });
  const rota = await barrerEsperaDeCuotas(b.admin, async () => ({ creadas: [], omitidas: 0, fallos: 1 }), new Date(), opc);
  assert.deepEqual([rota.omitidos, rota.fallos, b.marcadas.length], [0, 1, 0]);
  const c = falso({ reclamosGanados: 1 });
  const vacia = await barrerEsperaDeCuotas(c.admin, async () => [], new Date(), opc);
  assert.deepEqual([vacia.fallos, c.marcadas.length], [1, 0], 'array vacío sin explicación: no se da por avisada');
});
