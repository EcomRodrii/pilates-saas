// ─────────────────────────────────────────────────────────────────────────────
// A quién se le puede pedir una reseña de Tentare: evaluación diaria. Una sola
// consulta en la BD (`resenas_saas_invitar_elegibles`), que crea la fila de cada
// titular que cumple los mínimos de USO y aún no la tiene. Aquí no se escribe a
// nadie: la invitación la ve quien entra al panel (components/growth/invitacion-resena.tsx).
// ─────────────────────────────────────────────────────────────────────────────
import { inngest } from './client';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { RESENA_MINIMOS } from '@/lib/growth/invitacion-resena';
import { enviarAhora } from '@/lib/analytics';
import { barrerEstudiosSinClases } from './embudo-alta';

export const reviewBoostDispatcher = inngest.createFunction(
  { id: 'review-boost-evaluar', triggers: [{ cron: '0 6 * * *' }] },
  async ({ step }) => {
    const evaluados = await step.run('evaluar', async () => {
      const admin = getSupabaseAdmin();
      if (!admin) return { skipped: 'sin service-role' };

      const { data, error } = await admin.rpc('resenas_saas_invitar_elegibles', {
        p_dias_de_uso: RESENA_MINIMOS.diasDeUso,
        p_reservas: RESENA_MINIMOS.reservas,
        p_dias_con_reservas: RESENA_MINIMOS.diasConReservas,
      });
      // Sin lanzar: el barrido de altas de abajo cuelga de esta misma función y no puede caer por esto.
      if (error) {
        console.error('[resenas-saas] no se pudo evaluar:', error.message);
        return { error: true };
      }
      const nuevos = (data ?? []) as { studio_id: string }[];
      for (const { studio_id } of nuevos) await enviarAhora(studio_id, { nombre: 'review_boost_eligible', props: {} });
      return { nuevos: nuevos.length };
    });

    // Fase 3 del onboarding (embudo de alta), con su propio try/catch — mismo
    // patrón que app/api/cron/notif-trial. Un fallo aquí no tumba `evaluar`.
    // El aviso a CUENTAS sin estudio salió de aquí (1-oct-2026): ahora es el
    // cron de pg_cron `altas-sin-terminar`, con el paso exacto de cada alta.
    const embudoEstudios = await step.run('embudo-estudios-sin-clases', async () => {
      const admin = getSupabaseAdmin();
      if (!admin) return { skipped: 'sin service-role' };
      try {
        return await barrerEstudiosSinClases(admin);
      } catch (e) {
        console.error('[embudo-alta] estudios sin clases:', e instanceof Error ? e.message : e);
        return { error: true };
      }
    });

    return { evaluados, embudoEstudios };
  },
);
