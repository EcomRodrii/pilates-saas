import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import { avisarAuditoria } from '@/lib/auditoria/registrar-servidor';
import { filaDeAuditoriaServidor } from '@/lib/auditoria/entrada-servidor';
import { hoyEnEstudio } from '@/lib/utils';
import type { DepsCortesia, PlanCortesia, ReciboLeido, SuscripcionLeida } from '@/lib/billing/cortesia-servidor';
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
    async cobroProporcional(studioId) {
      const { data, error } = await admin.from('studios').select('cobro_proporcional_alta_activo').eq('id', studioId).maybeSingle();
      if (error || !data) { if (error) fallo('prorrateo', error.message); return null; }
      return (data as { cobro_proporcional_alta_activo?: boolean | null }).cobro_proporcional_alta_activo === true;
    },
    async existeSocia(studioId, socioId) {
      const { data, error } = await admin.from('socios').select('id').eq('studio_id', studioId).eq('id', socioId).maybeSingle();
      if (error) { fallo('socia', error.message); return null; }
      return Boolean(data);
    },
    async leerPlan(studioId, planId) {
      const { data, error } = await admin.from('planes_tarifa')
        .select('id, nombre, tipo, activo, precio, sesiones, validez_dias, periodicidad_meses, matricula')
        .eq('studio_id', studioId).eq('id', planId).maybeSingle();
      if (error) { fallo('plan', error.message); return 'ERROR'; }
      if (!data) return null;
      const p = data as Record<string, unknown>;
      const plan: PlanCortesia = {
        id: p.id as string, nombre: p.nombre as string, tipo: p.tipo as TipoPlan, activo: Boolean(p.activo), precio: Number(p.precio ?? 0),
        sesiones: (p.sesiones as number | null) ?? null, validezDias: (p.validez_dias as number | null) ?? null,
        periodicidadMeses: (p.periodicidad_meses as number | null) ?? null,
        matricula: p.matricula == null ? null : Number(p.matricula),
      };
      return plan;
    },
    async asignarPlanTx(p) {
      const r = filaDeAuditoriaServidor(p.auditoria);
      if (!r.ok) {
        avisarAuditoria('AUDITORIA_ENTRADA_INVALIDA', { tabla: p.auditoria.tabla, filaId: p.auditoria.filaId });
        return { ok: false, codigo: 'ERROR', mensaje: 'auditoría no válida' };
      }
      // TODO el alta en una transacción (migr 20261220180000): o queda todo, o nada.
      const { data, error } = await admin.rpc('asignar_plan_completo', {
        p_studio_id: p.studioId, p_socio_id: p.socioId, p_suscripcion: p.suscripcion, p_recibo_cuota: p.reciboCuota,
        p_matricula: p.matricula, p_matricula_recibo_id: p.matriculaReciboId, p_cancelar: p.cancelar, p_auditoria: r.fila,
      });
      if (!error) {
        const d = (data ?? {}) as { importe_matricula?: number | string | null; recibo_matricula_id?: string | null };
        return { ok: true, importeMatricula: Number(d.importe_matricula ?? 0), reciboMatriculaId: d.recibo_matricula_id ?? null };
      }
      if (error.code === '23505') return { ok: false, codigo: 'DUPLICADO', mensaje: error.message };
      // La capacidad del estudio llena es, para quien asigna, lo mismo: no hay plaza.
      if (error.message.includes('CAPACIDAD_LLENA')) return { ok: false, codigo: 'CUPO_ALTAS_LLENO', mensaje: error.message };
      for (const codigo of ['CUPO_ALTAS_LLENO', 'NADA_QUE_EXIMIR', 'SALDO_EN_PLAN_ANTERIOR', 'PLAN_ANTERIOR_CAMBIADO', 'PLAN_NO_VALIDO', 'SOCIA_NO_ENCONTRADA'] as const) {
        if (error.message.includes(codigo)) return { ok: false, codigo, mensaje: error.message };
      }
      fallo('asignar plan', error.message);
      return { ok: false, codigo: 'ERROR', mensaje: error.message };
    },
    async leerSuscripcion(studioId, id) {
      const { data } = await admin.from('suscripciones').select('socio_id, plan_id, es_cortesia')
        .eq('studio_id', studioId).eq('id', id).maybeSingle();
      return (data as SuscripcionLeida | null) ?? null;
    },
    async leerAccionAlta(studioId, suscripcionId) {
      const { data, error } = await admin.from('auditoria_estudio').select('contexto')
        .eq('studio_id', studioId).eq('tabla', 'suscripciones').eq('fila_id', suscripcionId).limit(1).maybeSingle();
      if (error) { fallo('leer auditoría del alta', error.message); return null; }
      const accion = (data as { contexto?: { accion?: unknown } } | null)?.contexto?.accion;
      return typeof accion === 'string' ? accion : null;
    },
    async leerRecibos(studioId, ids) {
      if (ids.length === 0) return [];
      const { data, error } = await admin.from('recibos').select('id, suscripcion_id, concepto, importe, fecha_vencimiento')
        .eq('studio_id', studioId).in('id', ids);
      if (error) { fallo('leer recibos', error.message); return null; }
      return (data ?? []) as ReciboLeido[];
    },
    ahoraISO: () => new Date().toISOString(),
    hoy: () => hoyEnEstudio(),
  };
}
