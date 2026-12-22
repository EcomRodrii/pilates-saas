// El aviso de las recuperaciones concedidas, aparte del barrido para que éste se pueda probar sin el motor de avisos.
import type { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { publish } from '@/lib/notifications/engine';
import { EVENTOS } from '@/lib/notifications/catalog';
import { fechaCortaEstudio } from '@/lib/utils';

type Admin = NonNullable<ReturnType<typeof getSupabaseAdmin>>;

// ─────────────────────────────────────────────────────────────────────────────
// El aviso. Ganar una recuperación era la mitad silenciosa del asunto: la app
// las enseña, pero solo a quien la abre — y quien no la abre se entera cuando
// ya han caducado.
// ─────────────────────────────────────────────────────────────────────────────
export async function avisarConcedidas(
  admin: Admin,
  studioId: string,
  porSocia: Map<string, string[]>,
  semanaDesde: string,
): Promise<void> {
  if (!admin) return;
  const ids = [...porSocia.values()].flat();

  // ⚠️ La caducidad se LEE de vuelta, no se recalcula aquí. La fija la RPC con
  // la política del estudio (`recuperacion_caducidad_tipo/_dias`); una segunda
  // fórmula en TS para la misma fecha acaba divergiendo, y la que la socia
  // leería sería justo la equivocada.
  const [{ data: filas }, { data: est }] = await Promise.all([
    admin.from('recuperaciones').select('id, socio_id, caduca_el').eq('studio_id', studioId).in('id', ids),
    admin.from('studios').select('slug').eq('id', studioId).maybeSingle(),
  ]);
  const slug = (est?.slug as string | null) ?? '';

  // La fecha que se enseña es la MÁS PRÓXIMA de las suyas: es el plazo que de
  // verdad corre. Enseñar la más lejana la dejaría perder la primera.
  const caducaPorSocia = new Map<string, string>();
  for (const f of filas ?? []) {
    const socioId = f.socio_id as string;
    const caduca = f.caduca_el as string | null;
    if (!caduca) continue;
    const previa = caducaPorSocia.get(socioId);
    if (!previa || caduca < previa) caducaPorSocia.set(socioId, caduca);
  }

  for (const [socioId, creadas] of porSocia) {
    const caduca = caducaPorSocia.get(socioId);
    if (!caduca) continue; // sin fecha no hay nada útil que contarle
    await publish({
      type: EVENTOS.RECUPERACION_OTORGADA,
      studioId,
      data: {
        socioId, slug,
        clases: creadas.length === 1 ? '1 clase' : `${creadas.length} clases`,
        fecha: fechaCortaEstudio(new Date(caduca + 'T12:00:00Z')),
      },
      resource: { type: 'recuperacion', id: creadas[0] },
      // Idempotencia de verdad la da la RPC (`YA_EXISTE` por reserva de
      // origen): repetir el barrido no crea filas, así que no llega aquí. Esta
      // clave es el segundo cierre, por semana y persona.
      dedupKey: `recuperaciones-semana:${socioId}:${semanaDesde}`,
    });
  }
}
