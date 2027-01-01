// Informe mensual para propietarias: clases impartidas, ingresos netos y ocupación por día.
// El nombre del módulo y endpoint se conserva para no cambiar el contrato del cron existente.
import { permisoNoEsencial } from '@/lib/comunicaciones/no-esenciales';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { idsEstudios } from '@/lib/inngest/estudios.ts';
import { dbListFeatureFlagRows } from '@/lib/decision/db';
import { enviarEmailInformeMensual } from '@/lib/emails/resumen-semanal-server';
import { emailDeLaPropietaria } from '@/lib/notifications/recipients';
import { inicioDelDiaEstudio, hoyEnEstudio } from '@/lib/utils';
import { importeIngresado } from '@/lib/billing/situacion-recibo';
import { periodoMesAnterior } from '@/lib/inngest/resumen-mensual-fechas.ts';
import * as Sentry from '@sentry/nextjs';

type AdminClient = NonNullable<ReturnType<typeof getSupabaseAdmin>>;
type DiaInforme = { dia: string; clases: number; ocupadas: number; plazas: number };

const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const euros = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });

function diaDe(inicio: string): string {
  return new Intl.DateTimeFormat('es-ES', { weekday: 'long', timeZone: 'Europe/Madrid' }).format(new Date(inicio));
}

async function traerTodas<T>(consulta: (desde: number, hasta: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const filas: T[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await consulta(desde, desde + 999);
    if (error) throw new Error(error.message);
    filas.push(...(data ?? []));
    if (!data || data.length < 1000) return filas;
  }
}

async function informeEstudio(admin: AdminClient, studioId: string, desde: string, hasta: string) {
  const desdeUtc = inicioDelDiaEstudio(desde);
  const hastaUtc = inicioDelDiaEstudio(hasta);
  const sesiones = await traerTodas<{ id: string; inicio: string; aforo_maximo: number; cancelada: boolean }>((a, b) =>
    admin.from('sesiones').select('id, inicio, aforo_maximo, cancelada').eq('studio_id', studioId)
      .gte('inicio', desdeUtc).lt('inicio', hastaUtc).order('id').range(a, b));
  const validas = sesiones.filter(s => !s.cancelada && s.aforo_maximo > 0);
  const ids = validas.map(s => s.id);
  const reservas: { sesion_id: string; estado: string }[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    reservas.push(...await traerTodas<{ sesion_id: string; estado: string }>((a, b) =>
    admin.from('reservas').select('id, sesion_id, estado').eq('studio_id', studioId).in('sesion_id', ids.slice(i, i + 200))
        .in('estado', ['CONFIRMADA', 'ASISTIDA']).order('sesion_id').order('id').range(a, b)));
  }
  const ocupadas = new Map<string, number>();
  for (const r of reservas) ocupadas.set(r.sesion_id, (ocupadas.get(r.sesion_id) ?? 0) + 1);

  const porDia = new Map<string, DiaInforme>(DIAS.map(dia => [dia, { dia, clases: 0, ocupadas: 0, plazas: 0 }] as const));
  for (const s of validas) {
    const nombre = diaDe(s.inicio);
    const d = porDia.get(nombre) ?? { dia: nombre, clases: 0, ocupadas: 0, plazas: 0 };
    d.clases++;
    d.plazas += s.aforo_maximo;
    d.ocupadas += Math.min(ocupadas.get(s.id) ?? 0, s.aforo_maximo);
    porDia.set(nombre, d);
  }
  const recibos = await traerTodas<{ estado: string; importe: number | string; importe_devuelto: number | string | null }>((a, b) =>
    admin.from('recibos').select('id, estado, importe, importe_devuelto').eq('studio_id', studioId).eq('estado', 'COBRADO')
      .gte('fecha_cobro', desde).lt('fecha_cobro', hasta).order('fecha_cobro').order('id').range(a, b));
  const ingresos = recibos.reduce((sum, r) => sum + importeIngresado({ estado: r.estado, importe: r.importe, importeDevuelto: r.importe_devuelto }), 0);
  const clases = validas.length;
  const ocupadasTotal = [...porDia.values()].reduce((sum, d) => sum + d.ocupadas, 0);
  const plazasTotal = [...porDia.values()].reduce((sum, d) => sum + d.plazas, 0);
  const ocupacionPct = plazasTotal ? Math.round((ocupadasTotal / plazasTotal) * 100) : null;
  const dias = [...porDia.values()].map(d => ({
    cuando: d.dia.charAt(0).toUpperCase() + d.dia.slice(1),
    que: `${d.clases} clases · ${d.plazas ? Math.round((d.ocupadas / d.plazas) * 100) : 0} % de ocupación (${d.ocupadas}/${d.plazas} plazas)`,
  }));
  return { clases, ingresosNeto: ingresos, ingresos: euros(ingresos), ocupacion: ocupacionPct === null ? 'Sin clases' : `${ocupacionPct} %`, dias };
}

export async function enviarInformesMensualesDeTodos(): Promise<{ estudios: number; enviados: number; fallidos: number }> {
  const admin = getSupabaseAdmin();
  if (!admin) return { estudios: 0, enviados: 0, fallidos: 0 };
  const studios = await idsEstudios(admin);
  const periodo = periodoMesAnterior(hoyEnEstudio(new Date()));
  let enviados = 0, fallidos = 0;
  for (const { id: studioId } of studios) {
    try {
      const resultado = await procesarEstudio(admin, studioId, periodo);
      if ('ok' in resultado && resultado.ok) enviados++;
      else if ('ok' in resultado && !resultado.ok && !resultado.skipped) {
        fallidos++;
        Sentry.captureMessage('[informe-mensual] el email no salió', { level: 'warning', tags: { area: 'informe-mensual' }, extra: { studioId, error: resultado.error ?? null } });
      }
    } catch (e) {
      fallidos++;
      Sentry.captureException(e instanceof Error ? e : new Error('informe mensual'), { level: 'error', tags: { area: 'informe-mensual' }, extra: { studioId } });
    }
  }
  return { estudios: studios.length, enviados, fallidos };
}

async function procesarEstudio(admin: AdminClient, studioId: string, periodo: ReturnType<typeof periodoMesAnterior>) {
  const flags = await dbListFeatureFlagRows(studioId);
  if (flags.some(f => f.flag === 'RESUMEN_SEMANAL' && f.activo === false)) return { skipped: 'opt-out' };

  const { data: studio, error } = await admin.from('studios').select('nombre, email, owner_auth_user_id').eq('id', studioId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!studio) return { skipped: 'estudio no encontrado' };
  // Sin cuenta propietaria no hay a quién preguntar si lo quiere: no se envía.
  if (!studio.owner_auth_user_id) return { skipped: 'sin cuenta propietaria' };
  const email = await emailDeLaPropietaria(admin, studio.owner_auth_user_id as string, studio.email as string | null);
  if (!email) return { skipped: 'sin email de contacto' };

  const informe = await informeEstudio(admin, studioId, periodo.desde, periodo.hasta);
  if (!informe.clases && informe.ingresosNeto === 0) return { skipped: 'mes sin actividad' };
  const { error: claimError } = await admin.from('resumen_mensual_envios').insert({ studio_id: studioId, mes: periodo.desde });
  if (claimError) {
    if (claimError.code === '23505') return { skipped: 'ya enviado este mes' };
    throw new Error(claimError.message);
  }
  const envio = await enviarEmailInformeMensual({
    permiso: () => permisoNoEsencial(admin, studio.owner_auth_user_id as string | null),
    to: email, estudioNombre: (studio.nombre as string | null) ?? 'tu estudio',
    periodoTexto: periodo.texto, clases: informe.clases, ingresos: informe.ingresos, ocupacion: informe.ocupacion, dias: informe.dias,
  });
  // Sin poder leer la cuenta no salió nada. El cron es mensual y no repite solo: se suelta el mes (se puede
  // relanzar a mano) y cuenta como fallo, para que llegue a Sentry en vez de perderse callado.
  if (envio.vetado === 'sin_saber') {
    await admin.from('resumen_mensual_envios').delete().eq('studio_id', studioId).eq('mes', periodo.desde);
    return { ok: false, error: 'no se pudo leer la cuenta propietaria' };
  }
  return envio;
}
