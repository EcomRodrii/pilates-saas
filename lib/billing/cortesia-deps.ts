import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import { registrarAuditoriaServidor, avisarAuditoria } from '@/lib/auditoria/registrar-servidor';
import { filaDeAuditoriaServidor } from '@/lib/auditoria/entrada-servidor';
import { contarPlanesDePago } from '@/lib/billing/primer-plan';
import { hoyEnEstudio } from '@/lib/utils';
import type { DepsCortesia, PlanCortesia, SuscripcionLeida } from '@/lib/billing/cortesia-servidor';
import type { TipoPlan } from '@/lib/types';

// Las dependencias REALES de `lib/billing/cortesia-servidor.ts`: lecturas y
// escritura con service-role, siempre filtradas por el estudio de la sesión.
export function depsCortesiaSupabase(admin: SupabaseClient): DepsCortesia {
  const fallo = (donde: string, mensaje: string) =>
    Sentry.captureException(new Error(`[cortesia] ${donde}: ${mensaje}`), { tags: { area: 'cobros' } });
  return {
    async ajusteRecepcion(studioId) {
      const { data, error } = await admin.from('studios').select('recepcion_da_cortesias').eq('id', studioId).maybeSingle();
      if (error || !data) { if (error) fallo('ajuste', error.message); return null; }
      return (data as { recepcion_da_cortesias?: boolean | null }).recepcion_da_cortesias === true;
    },
    async existeSocia(studioId, socioId) {
      const { data, error } = await admin.from('socios').select('id').eq('studio_id', studioId).eq('id', socioId).maybeSingle();
      if (error) { fallo('socia', error.message); return null; }
      return Boolean(data);
    },
    async leerPlan(studioId, planId) {
      const { data, error } = await admin.from('planes_tarifa')
        .select('id, nombre, tipo, activo, sesiones, validez_dias, periodicidad_meses, matricula')
        .eq('studio_id', studioId).eq('id', planId).maybeSingle();
      if (error) { fallo('plan', error.message); return 'ERROR'; }
      if (!data) return null;
      const p = data as Record<string, unknown>;
      const plan: PlanCortesia = {
        id: p.id as string, nombre: p.nombre as string, tipo: p.tipo as TipoPlan, activo: Boolean(p.activo),
        sesiones: (p.sesiones as number | null) ?? null, validezDias: (p.validez_dias as number | null) ?? null,
        periodicidadMeses: (p.periodicidad_meses as number | null) ?? null,
        matricula: p.matricula == null ? null : Number(p.matricula),
      };
      return plan;
    },
    async insertarSuscripcion(fila) {
      const { error } = await admin.from('suscripciones').insert(fila);
      if (!error) return { ok: true };
      if (error.code === '23505') return { ok: false, codigo: 'DUPLICADO', mensaje: error.message };
      if (error.message.includes('CUPO_ALTAS_LLENO')) return { ok: false, codigo: 'CUPO_ALTAS_LLENO', mensaje: error.message };
      fallo('insertar', error.message);
      return { ok: false, codigo: 'ERROR', mensaje: error.message };
    },
    async leerSuscripcion(studioId, id) {
      const { data, error } = await admin.from('suscripciones').select('socio_id, plan_id, es_cortesia, estado, fecha_inicio')
        .eq('studio_id', studioId).eq('id', id).maybeSingle();
      if (error) { fallo('leer suscripción', error.message); return undefined; }
      return (data as SuscripcionLeida | null) ?? null;
    },
    planesDePago: (studioId, socioId, excluirId) => contarPlanesDePago(admin, studioId, socioId, excluirId),
    async exencionAnotada(studioId, suscripcionId) {
      const { count, error } = await admin.from('auditoria_estudio').select('id', { count: 'exact', head: true })
        .eq('studio_id', studioId).eq('tabla', 'suscripciones').eq('fila_id', suscripcionId)
        .eq('contexto->>accion', 'MATRICULA_EXIMIDA');
      if (error || count == null) { if (error) fallo('exención anotada', error.message); return null; }
      return count > 0;
    },
    auditar: entrada => registrarAuditoriaServidor(admin, entrada),
    async auditarObligatorio(entrada) {
      const r = filaDeAuditoriaServidor(entrada);
      if (!r.ok) { avisarAuditoria('AUDITORIA_ENTRADA_INVALIDA', { tabla: entrada.tabla, filaId: entrada.filaId }); return false; }
      const { error } = await admin.from('auditoria_estudio').insert(r.fila);
      if (error) { avisarAuditoria('AUDITORIA_FALLO', { tabla: entrada.tabla, filaId: entrada.filaId, error: error.message }); return false; }
      return true;
    },
    ahoraISO: () => new Date().toISOString(),
    hoy: () => hoyEnEstudio(),
  };
}
