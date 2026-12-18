// Simulación SIN CAMBIOS de la migración de grupos / series de Momence a clases fijas de Tentare.
//
// Compara lo que Momence dice (grupos, horarios, próximas reservas, saldos y renovaciones) con lo que Tentare haría y con lo que ya
// hay, y devuelve un informe. NO escribe, NO reserva y NO cobra: no hay ninguna función de aplicar y el informe lo declara
// (`escrituras: 0`, `cobros: 0`). Aplicarla será otra decisión, con un estudio real, y no es esta.
//
// Lo que no se puede verificar con los datos que llegan NO se rellena ni se supone: queda en `revision` con el motivo, para que lo
// mire una persona. Es idempotente: no guarda estado, y cada plaza lleva una clave estable (`momence:<grupo>:<cliente>`); repetirla
// con los mismos datos da el mismo informe, y una plaza que ya existe sale «YA_EXISTE», nunca «CREAR» otra vez.
//
// Las fechas se evalúan con el MISMO planificador que la vista previa y el motor (`planificarClaseFija`): una sola regla.

import { planificarClaseFija, sesionesDeLaFranja, type CuotaDelPlan, type FechaCandidata } from '../plazas-fijas-previsualizacion.ts';

export interface MiembroMomence {
  clienteId: string;
  email: string | null;
  /** Nombre de la tarifa/membresía en Momence. */
  tarifa: string | null;
  /** Sesiones que le quedan según Momence. `null` = el export no lo trae. */
  saldoSesiones: number | null;
  /** Próxima renovación según Momence (YYYY-MM-DD). `null` = no consta. */
  renovacion: string | null;
  /** Fechas (YYYY-MM-DD) que Momence tiene reservadas para esta persona en el grupo. */
  fechasReservadas: string[];
}

export interface GrupoMomence {
  id: string;
  nombre: string;
  /** 0 = domingo … 6 = sábado. */
  diaSemana: number;
  /** HH:MM, hora local del estudio. */
  hora: string;
  sala: string | null;
  miembros: MiembroMomence[];
}

/** Lo que Tentare ya tiene, leído por quien llama (solo lectura). */
export interface EstadoTentare {
  clientesPorEmail: Record<string, string>;
  /** Nombre normalizado de sala → id. */
  salas: Record<string, string>;
  /** Nombre normalizado de tarifa → su ficha. */
  tarifas: Record<string, { id: string; tipo: 'MENSUAL' | 'BONO' | 'OTRO'; limiteMensual: number | null; respetaLimiteMensual: boolean; repartoPorActividad: boolean }>;
  /** Cuota vigente de cada cliente (id de tarifa, saldo y fin), para comparar saldos y renovaciones. */
  cuotas: Record<string, { tarifaId: string; sesionesRestantes: number | null; fechaFin: string | null }>;
  /** Clases futuras de Tentare, con lo que hace falta para planificar cada fecha. */
  sesiones: Array<{ id: string; salaId: string; fecha: string; hora: string; cancelada: boolean; diaCerrado: boolean; plazasLibres: number; tipoClaseId: string | null;
    /** La lectura falló: no se sabe si queda sitio / si el día está cerrado. Esa fecha no se da por reservable. */
    ocupacionNoVerificable?: boolean; cierreNoVerificable?: boolean }>;
  plazasExistentes: Array<{ socioId: string; salaId: string; diaSemana: number; hora: string }>;
  reservasExistentes: Array<{ socioId: string; sesionId: string }>;
  /** Tope explícito de clientes con clase fija por tipo de clase (`tipos_clase.max_plazas_fijas`). */
  topePorTipo: Record<string, number | null>;
}

export type MotivoRevision =
  | 'SIN_EMAIL' | 'CLIENTE_NO_EXISTE' | 'SIN_SALA' | 'SALA_NO_EXISTE' | 'SIN_CLASE_EN_TENTARE' | 'TARIFA_SIN_EQUIVALENTE'
  | 'TARIFA_NO_COMPATIBLE' | 'TARIFA_REPARTIDA' | 'SIN_CUPO_FIJO' | 'SALDO_NO_VERIFICABLE' | 'SALDO_DISTINTO'
  | 'RENOVACION_NO_VERIFICABLE' | 'RENOVACION_DISTINTA' | 'SIN_CUOTA_EN_TENTARE' | 'FECHA_DISTINTA'
  | 'OCUPACION_NO_VERIFICABLE' | 'CIERRE_NO_VERIFICABLE';

export interface FilaSimulada {
  /** Clave estable: la misma persona en el mismo grupo da siempre la misma. */
  clave: string;
  clienteId: string;
  plaza: 'CREAR' | 'YA_EXISTE' | 'NO_SE_CREA';
  fechas: Array<{ fecha: string; tentare: 'RESERVARIA' | 'YA_RESERVADA' | 'SIN_PLAZA'; motivo: string }>;
  revision: MotivoRevision[];
}

export interface InformeSimulacion {
  /** Lo que esta simulación ha escrito y cobrado. Siempre 0: no puede hacerlo. */
  escrituras: 0;
  cobros: 0;
  grupos: Array<{ id: string; nombre: string; filas: FilaSimulada[] }>;
  resumen: { grupos: number; personas: number; plazasACrear: number; plazasYaExistentes: number; filasParaRevisar: number };
}

const norm = (t: string | null | undefined) => (t ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');

export function simularMigracionGrupos(grupos: GrupoMomence[], t: EstadoTentare): InformeSimulacion {
  const ocupadasEnSimulacion = new Map<string, number>();
  const informe: InformeSimulacion['grupos'] = [];

  for (const g of grupos) {
    const salaId = g.sala ? t.salas[norm(g.sala)] ?? null : null;
    const hora = g.hora.slice(0, 5);
    // Sin tipo conocido en el export, la franja se identifica por sala + día + hora y se toma el tipo de su primera clase; luego se
    // filtra con la MISMA función que la app, para no contar clases de otra actividad (Yoga) en la misma sala y hora.
    const candidatas = salaId ? sesionesDeLaFranja(t.sesiones, { salaId, diaSemana: g.diaSemana, hora, tipoClaseId: null }) : [];
    const tipo = candidatas[0]?.tipoClaseId ?? null;
    const sesiones = salaId ? sesionesDeLaFranja(t.sesiones, { salaId, diaSemana: g.diaSemana, hora, tipoClaseId: tipo }) : [];
    const tope = tipo ? t.topePorTipo[tipo] ?? null : null;
    const franja = `${salaId}|${g.diaSemana}|${hora}`;
    const ocupadasPrevias = salaId ? new Set(t.plazasExistentes.filter((p) => p.salaId === salaId && p.diaSemana === g.diaSemana && p.hora.slice(0, 5) === hora).map((p) => p.socioId)) : new Set<string>();
    const filas: FilaSimulada[] = [];

    for (const m of g.miembros) {
      const revision: MotivoRevision[] = [];
      const clave = `momence:${g.id}:${m.clienteId}`;
      const socioId = m.email ? t.clientesPorEmail[norm(m.email)] ?? null : null;
      if (!m.email) revision.push('SIN_EMAIL');
      else if (!socioId) revision.push('CLIENTE_NO_EXISTE');
      if (!g.sala) revision.push('SIN_SALA'); else if (!salaId) revision.push('SALA_NO_EXISTE');
      else if (sesiones.length === 0) revision.push('SIN_CLASE_EN_TENTARE');

      // La tarifa decide si la clase fija es posible: solo cuota mensual sin reparto por actividad (el reparto aún no es compatible).
      const tarifa = m.tarifa ? t.tarifas[norm(m.tarifa)] ?? null : null;
      if (!tarifa) revision.push('TARIFA_SIN_EQUIVALENTE');
      else if (tarifa.tipo !== 'MENSUAL') revision.push('TARIFA_NO_COMPATIBLE');
      else if (tarifa.repartoPorActividad) revision.push('TARIFA_REPARTIDA');
      const cuotaT = socioId ? t.cuotas[socioId] ?? null : null;
      if (socioId && !cuotaT) revision.push('SIN_CUOTA_EN_TENTARE');

      // Saldo y renovación: solo se comparan si ambos lados los tienen; si no, no se inventan.
      if (m.saldoSesiones == null || cuotaT?.sesionesRestantes == null) revision.push('SALDO_NO_VERIFICABLE');
      else if (m.saldoSesiones !== cuotaT.sesionesRestantes) revision.push('SALDO_DISTINTO');
      if (!m.renovacion || !cuotaT?.fechaFin) revision.push('RENOVACION_NO_VERIFICABLE');
      else if (m.renovacion !== cuotaT.fechaFin) revision.push('RENOVACION_DISTINTA');

      // ¿Ya tiene su plaza? Entonces nada se crea (idempotencia), pase lo que pase.
      const yaExiste = !!socioId && ocupadasPrevias.has(socioId);
      const bloqueada = revision.some((r) => ['SIN_EMAIL', 'CLIENTE_NO_EXISTE', 'SIN_SALA', 'SALA_NO_EXISTE', 'SIN_CLASE_EN_TENTARE', 'TARIFA_SIN_EQUIVALENTE', 'TARIFA_NO_COMPATIBLE', 'TARIFA_REPARTIDA', 'SIN_CUOTA_EN_TENTARE'].includes(r));
      let plaza: FilaSimulada['plaza'] = yaExiste ? 'YA_EXISTE' : bloqueada ? 'NO_SE_CREA' : 'CREAR';

      // El tope explícito cuenta a quien ya está y a quien esta simulación crearía antes (en el orden del export, que es estable).
      if (plaza === 'CREAR') {
        const ocupadas = ocupadasPrevias.size + (ocupadasEnSimulacion.get(franja) ?? 0);
        if (tope != null && ocupadas >= tope) { revision.push('SIN_CUPO_FIJO'); plaza = 'NO_SE_CREA'; }
        else ocupadasEnSimulacion.set(franja, (ocupadasEnSimulacion.get(franja) ?? 0) + 1);
      }

      // Las fechas, con el mismo planificador que usa la app. Una cuota sin límite = todas las semanas.
      const cuota: CuotaDelPlan | null = tarifa && tarifa.tipo === 'MENSUAL'
        ? { nombre: m.tarifa as string, limiteMensual: tarifa.limiteMensual, respetaLimiteMensual: tarifa.respetaLimiteMensual } : null;
      const reservadas = new Set(t.reservasExistentes.filter((r) => r.socioId === socioId).map((r) => r.sesionId));
      const hechos: FechaCandidata[] = sesiones.map((s) => ({
        sesionId: s.id, fecha: s.fecha, cancelada: s.cancelada, diaCerrado: s.diaCerrado, dentroDePlazo: false, enPausa: false,
        // Lo que no se pudo leer se planifica como si contara contra la cuota (así no «sobra» sitio para otra fecha) y abajo se retira.
        reserva: reservadas.has(s.id) ? 'CONFIRMADA' : null, canceladaPorElla: false, conflictoHorario: false, plazasLibres: s.ocupacionNoVerificable || s.cierreNoVerificable ? Math.max(1, s.plazasLibres) : s.plazasLibres,
      }));
      // Lo que ya tiene reservado ese mes (en cualquier clase) cuenta contra el máximo de su cuota, como en el motor.
      const usadasPorMes: Record<string, number> = {};
      for (const id of reservadas) {
        const ses = t.sesiones.find((x) => x.id === id);
        if (ses && !ses.cancelada) usadasPorMes[ses.fecha.slice(0, 7)] = (usadasPorMes[ses.fecha.slice(0, 7)] ?? 0) + 1;
      }
      const plan = planificarClaseFija({ fechas: hechos, cuota: plaza === 'NO_SE_CREA' ? null : cuota, usadasPorMes, aprobacion: 'INMEDIATA' });
      const fechas = plan.fechas.map((f) => {
        const s = sesiones.find((x) => x.id === f.sesionId);
        if (s?.ocupacionNoVerificable) revision.push('OCUPACION_NO_VERIFICABLE');
        if (s?.cierreNoVerificable) revision.push('CIERRE_NO_VERIFICABLE');
        const pendiente = f.motivo !== 'YA_RESERVADA' && !!(s?.ocupacionNoVerificable || s?.cierreNoVerificable);
        return {
          fecha: f.fecha,
          tentare: (pendiente ? 'SIN_PLAZA' : f.motivo === 'YA_RESERVADA' ? 'YA_RESERVADA' : f.estado === 'CONFIRMADA' ? 'RESERVARIA' : 'SIN_PLAZA') as 'RESERVARIA' | 'YA_RESERVADA' | 'SIN_PLAZA',
          motivo: pendiente ? 'Pendiente de revisión: no se ha podido comprobar el aforo o los cierres.' : f.texto,
        };
      });
      // Lo que Momence tiene reservado y Tentare no reservaría (o al revés) se enseña: es lo que hay que mirar a mano.
      const tentareReserva = new Set(fechas.filter((f) => f.tentare !== 'SIN_PLAZA').map((f) => f.fecha));
      const momence = new Set(m.fechasReservadas);
      if ([...momence].some((d) => !tentareReserva.has(d)) || [...tentareReserva].some((d) => !momence.has(d))) revision.push('FECHA_DISTINTA');

      filas.push({ clave, clienteId: m.clienteId, plaza, fechas, revision: [...new Set(revision)] });
    }
    informe.push({ id: g.id, nombre: g.nombre, filas });
  }

  const todas = informe.flatMap((g) => g.filas);
  return {
    escrituras: 0, cobros: 0, grupos: informe,
    resumen: {
      grupos: informe.length, personas: todas.length,
      plazasACrear: todas.filter((f) => f.plaza === 'CREAR').length,
      plazasYaExistentes: todas.filter((f) => f.plaza === 'YA_EXISTE').length,
      filasParaRevisar: todas.filter((f) => f.revision.length > 0).length,
    },
  };
}
