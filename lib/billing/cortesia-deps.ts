import 'server-only';
import { reevaluarSinRomper } from '../lista-espera/reevaluar-sin-romper.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import { avisarAuditoria } from '@/lib/auditoria/registrar-servidor';
import { filaDeAuditoriaServidor } from '@/lib/auditoria/entrada-servidor';
import { hoyEnEstudio } from '@/lib/utils';
import { periodoDeCuotaAnterior } from '@/lib/billing/prorrateo';
import { recuperarReservasDeCuotaDeSocia } from '@/lib/opening/cupo';
import type { DepsCortesia, PlanCortesia, ReciboLeido, SuscripcionLeida } from '@/lib/billing/cortesia-servidor';
import type { CasoReactivacion, CodigoReactivar, DepsReactivar } from '@/lib/billing/reactivar-servidor';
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
      const { data, error } = await admin.from('studios')
        .select('cobro_proporcional_alta_activo, cobro_proporcional_dias_minimos').eq('id', studioId).maybeSingle();
      if (error || !data) { if (error) fallo('prorrateo', error.message); return null; }
      const fila = data as { cobro_proporcional_alta_activo?: boolean | null; cobro_proporcional_dias_minimos?: unknown };
      return { activo: fila.cobro_proporcional_alta_activo === true, diasMinimos: fila.cobro_proporcional_dias_minimos };
    },
    async contextoProrrateo(studioId, socioId, planId, cancelar, hoy) {
      // Las cuotas que se dan de baja y las CANCELADAS cuyo periodo llega a hoy: con
      // ellas se decide si es un cambio y si ya tenía este periodo cobrado.
      const [bajas, canceladas] = await Promise.all([
        cancelar.length > 0
          ? admin.from('suscripciones').select('id, plan_id').eq('studio_id', studioId).eq('socio_id', socioId).in('id', cancelar)
          : Promise.resolve({ data: [] as { id: string; plan_id: string | null }[], error: null }),
        admin.from('suscripciones').select('id, socio_id, plan_id, estado, fecha_fin')
          .eq('studio_id', studioId).eq('socio_id', socioId).eq('plan_id', planId).eq('estado', 'CANCELADA').gte('fecha_fin', hoy),
      ]);
      if (bajas.error || canceladas.error) { fallo('contexto del prorrateo', (bajas.error ?? canceladas.error)!.message); return null; }
      const subs = (canceladas.data ?? []) as { id: string; socio_id: string; plan_id: string | null; estado: string; fecha_fin: string | null }[];
      const planIds = [...new Set([...(bajas.data ?? []), ...subs].map(x => x.plan_id).filter((x): x is string => Boolean(x)))];
      const [planes, recibos] = await Promise.all([
        planIds.length > 0
          ? admin.from('planes_tarifa').select('id, tipo, periodicidad_meses').eq('studio_id', studioId).in('id', planIds)
          : Promise.resolve({ data: [] as { id: string; tipo: string; periodicidad_meses: number | null }[], error: null }),
        subs.length > 0
          ? admin.from('recibos').select('id, suscripcion_id, estado, fecha_vencimiento').eq('studio_id', studioId).in('suscripcion_id', subs.map(x => x.id))
          : Promise.resolve({ data: [] as { suscripcion_id: string | null; estado: string; fecha_vencimiento: string | null }[], error: null }),
      ]);
      if (planes.error || recibos.error) { fallo('contexto del prorrateo', (planes.error ?? recibos.error)!.message); return null; }
      // Una cuota vendida en la Caja no tiene recibo propio: su pago es la venta (la misma
      // regla que `periodo_cuota_anterior` en la base, que lo vuelve a comprobar).
      const listaRecibos: { id?: string; suscripcionId: string | null; estado: string; fechaVencimiento: string | null }[] = ((recibos.data ?? []) as { id: string; suscripcion_id: string | null; estado: string; fecha_vencimiento: string | null }[])
        .map(r => ({ id: r.id, suscripcionId: r.suscripcion_id, estado: r.estado, fechaVencimiento: r.fecha_vencimiento }));
      const sinRecibo = subs.map(x => x.id).filter(id => !listaRecibos.some(r => r.suscripcionId === id));
      if (sinRecibo.length > 0) {
        const lineas = await admin.from('ventas_pos_lineas').select('suscripcion_id, venta_id, cantidad, devuelta_cantidad').in('suscripcion_id', sinRecibo);
        if (lineas.error) { fallo('contexto del prorrateo', lineas.error.message); return null; }
        // Una venta devuelta ya no es un pago (igual que en la base).
        const filas = ((lineas.data ?? []) as { suscripcion_id: string; venta_id: string; cantidad: number; devuelta_cantidad: number }[])
          .filter(l => l.devuelta_cantidad < l.cantidad);
        if (filas.length > 0) {
          const ventas = await admin.from('ventas_pos').select('id, estado').eq('studio_id', studioId).is('devuelta_en', null).in('id', filas.map(f => f.venta_id));
          if (ventas.error) { fallo('contexto del prorrateo', ventas.error.message); return null; }
          for (const f of filas) {
            const v = ((ventas.data ?? []) as { id: string; estado: string }[]).find(x => x.id === f.venta_id);
            const estado = v?.estado === 'PAGADA' ? 'COBRADO' : v?.estado === 'PENDIENTE_PAGO' ? 'PENDIENTE' : null;
            if (estado) listaRecibos.push({ suscripcionId: f.suscripcion_id, estado, fechaVencimiento: null });
          }
        }
      }
      const listaPlanes = ((planes.data ?? []) as { id: string; tipo: string; periodicidad_meses: number | null }[])
        .map(p => ({ id: p.id, tipo: p.tipo, periodicidadMeses: p.periodicidad_meses }));
      const tipoDe = (planId: string | null) => listaPlanes.find(p => p.id === planId)?.tipo;
      return {
        sustituyeCuotaActiva: ((bajas.data ?? []) as { plan_id: string | null }[]).some(b => tipoDe(b.plan_id) === 'MENSUAL'),
        periodoAnterior: periodoDeCuotaAnterior({
          socioId,
          suscripciones: subs.map(x => ({ id: x.id, socioId: x.socio_id, planId: x.plan_id, estado: x.estado, fechaFin: x.fecha_fin })),
          recibos: listaRecibos,
          planes: listaPlanes,
          hoyISO: hoy,
          planId,
        }),
      };
    },
    async existeSocia(studioId, socioId) {
      const { data, error } = await admin.from('socios').select('id').eq('studio_id', studioId).eq('id', socioId).maybeSingle();
      if (error) { fallo('socia', error.message); return null; }
      return Boolean(data);
    },
    async leerPlan(studioId, planId) {
      const { data, error } = await admin.from('planes_tarifa')
        .select('*')
        .eq('studio_id', studioId).eq('id', planId).maybeSingle();
      if (error) { fallo('plan', error.message); return 'ERROR'; }
      if (!data) return null;
      const p = data as Record<string, unknown>;
      const plan: PlanCortesia = {
        id: p.id as string, nombre: p.nombre as string, tipo: p.tipo as TipoPlan, activo: Boolean(p.activo), ventaInterna: p.venta_interna === true, archivado: p.archivado_en != null, precio: Number(p.precio ?? 0),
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
      // Una compra online de cuota de esta clienta ya abandonada no debe bloquear el alta.
      await recuperarReservasDeCuotaDeSocia(admin, p.studioId, p.socioId);
      // TODO el alta en una transacción (migr 20261220180000): o queda todo, o nada.
      const { data, error } = await admin.rpc('asignar_plan_completo', {
        p_studio_id: p.studioId, p_socio_id: p.socioId, p_suscripcion: p.suscripcion, p_recibo_cuota: p.reciboCuota,
        p_matricula: p.matricula, p_matricula_recibo_id: p.matriculaReciboId, p_cancelar: p.cancelar, p_auditoria: r.fila,
      });
      if (!error) {
        await reevaluarSinRomper(admin, p.studioId, p.socioId);
        const d = (data ?? {}) as { importe_matricula?: number | string | null; recibo_matricula_id?: string | null };
        return { ok: true, importeMatricula: Number(d.importe_matricula ?? 0), reciboMatriculaId: d.recibo_matricula_id ?? null };
      }
      if (error.code === '23505') return { ok: false, codigo: 'DUPLICADO', mensaje: error.message };
      // La capacidad del estudio llena es, para quien asigna, lo mismo: no hay plaza.
      if (error.message.includes('CAPACIDAD_LLENA')) return { ok: false, codigo: 'CUPO_ALTAS_LLENO', mensaje: error.message };
      // La garantía final (al confirmar): otra cuota apareció entre medias; la ficha está desfasada.
      if (error.message.includes('CUOTA_YA_ACTIVA')) return { ok: false, codigo: 'PLAN_ANTERIOR_CAMBIADO', mensaje: error.message };
      for (const codigo of ['CUPO_ALTAS_LLENO', 'NADA_QUE_EXIMIR', 'SALDO_EN_PLAN_ANTERIOR', 'PLAN_ANTERIOR_CAMBIADO', 'PERIODO_CAMBIADO', 'CUOTA_EN_CAJA', 'CUOTA_SIN_EMPEZAR', 'CUOTA_EN_CURSO', 'CUOTA_STRIPE', 'CUOTA_PAUSADA', 'PLAN_NO_VALIDO', 'SOCIA_NO_ENCONTRADA'] as const) {
        if (error.message.includes(codigo)) return { ok: false, codigo, mensaje: error.message };
      }
      fallo('asignar plan', error.message);
      return { ok: false, codigo: 'ERROR', mensaje: error.message };
    },
    async leerSuscripcion(studioId, id) {
      const { data } = await admin.from('suscripciones')
        .select('socio_id, plan_id, es_cortesia, estado, fecha_inicio, fecha_fin, sesiones_restantes, baja_al_vencer')
        .eq('studio_id', studioId).eq('id', id).maybeSingle();
      return (data as SuscripcionLeida | null) ?? null;
    },
    async leerAccionAlta(studioId, suscripcionId) {
      const { data, error } = await admin.from('auditoria_estudio').select('contexto')
        .eq('studio_id', studioId).eq('tabla', 'suscripciones').eq('fila_id', suscripcionId).eq('operacion', 'INSERT')
        .order('id', { ascending: true }).limit(1).maybeSingle();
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
    hoy: (ahoraISO) => hoyEnEstudio(ahoraISO ? new Date(ahoraISO) : undefined),
  };
}

/** Lo de `depsCortesiaSupabase` más la lectura y la transacción de la reactivación. */
export function depsReactivarSupabase(admin: SupabaseClient): DepsReactivar {
  const base = depsCortesiaSupabase(admin);
  return {
    ajusteRecepcion: base.ajusteRecepcion, cobroProporcional: base.cobroProporcional, leerPlan: base.leerPlan,
    ahoraISO: base.ahoraISO, hoy: base.hoy,
    nuevoId: () => crypto.randomUUID().replace(/-/g, '').slice(0, 24),
    async leerParaReactivar(studioId, id) {
      const { data, error } = await admin.from('suscripciones').select('socio_id, plan_id, es_cortesia')
        .eq('studio_id', studioId).eq('id', id).maybeSingle();
      if (error) { Sentry.captureMessage('[reactivar] leer suscripción', { level: 'error', extra: { error: error.message } }); return 'ERROR'; }
      if (!data || !data.plan_id || !data.socio_id) return null;
      return { socio_id: data.socio_id as string, plan_id: data.plan_id as string, es_cortesia: data.es_cortesia === true };
    },
    async reactivarTx(p) {
      const r = filaDeAuditoriaServidor(p.auditoria);
      if (!r.ok) {
        avisarAuditoria('AUDITORIA_ENTRADA_INVALIDA', { tabla: p.auditoria.tabla, filaId: p.auditoria.filaId });
        return { ok: false, codigo: 'ERROR', mensaje: 'auditoría no válida' };
      }
      if (p.auditoria.socioId) await recuperarReservasDeCuotaDeSocia(admin, p.studioId, p.auditoria.socioId);
      const { data, error } = await admin.rpc('reactivar_suscripcion', {
        p_studio_id: p.studioId, p_suscripcion_id: p.suscripcionId, p_hoy: p.hoy, p_ciclo: p.ciclo, p_recibo_id: p.reciboId,
        p_cortesia_autorizada: p.cortesiaAutorizada, p_confirmar: p.confirmar, p_importe_esperado: p.importeEsperado, p_auditoria: r.fila,
      });
      if (!error) {
        await reevaluarSinRomper(admin, p.studioId, p.auditoria.socioId);
        const d = (data ?? {}) as Record<string, unknown>;
        return {
          ok: true, caso: d.caso as CasoReactivacion, importe: Number(d.importe ?? 0), reciboId: (d.recibo_id as string | null) ?? null,
          fechaFin: (d.fecha_fin as string | null) ?? null, sesionesRestantes: d.sesiones_restantes == null ? null : Number(d.sesiones_restantes),
          cicloNuevo: d.ciclo_nuevo === true,
        };
      }
      if (error.message.includes('CAPACIDAD_LLENA')) return { ok: false, codigo: 'CUPO_ALTAS_LLENO', mensaje: error.message };
      if (error.message.includes('CUOTA_YA_ACTIVA')) return { ok: false, codigo: 'CUOTA_DUPLICADA', mensaje: error.message };
      const codigos: Exclude<CodigoReactivar, 'ERROR'>[] = ['SUSCRIPCION_NO_ENCONTRADA', 'NO_CANCELADA', 'CUOTA_PAUSADA', 'CUOTA_STRIPE',
        'CUOTA_DUPLICADA', 'PLAN_NO_VALIDO', 'SIN_PERMISO_CORTESIA', 'REACTIVACION_CAMBIADA', 'CUPO_ALTAS_LLENO', 'REVISAR_PAGO', 'RECIBO_IMPAGADO',
        'BONO_COMBINADO_SALDO_PARCIAL'];
      for (const codigo of codigos) if (error.message.includes(codigo)) return { ok: false, codigo, mensaje: error.message };
      Sentry.captureMessage('[reactivar] transacción', { level: 'error', extra: { error: error.message } });
      return { ok: false, codigo: 'ERROR', mensaje: error.message };
    },
  };
}
