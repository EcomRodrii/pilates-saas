import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { paginarTodo } from '@/lib/paginar-todo';
import { hoyEnEstudio } from '@/lib/utils';
import { fechaEnZona } from '@/lib/student/agenda-instructora';
import { lunesDe } from '@/lib/inicio/cifras';
import { addDias } from '@/lib/student/formato';
import { agendaDelEstudio } from '@/lib/gestion/agenda-servidor';
import {
  construirCobros, construirInformes, construirPortada, inicioDeMeses, inicioMesPasado, ocupacionSemana,
  type CobrosNegocio, type InformesNegocio, type PortadaNegocio, type ReciboNegocio,
} from '@/lib/gestion/negocio-reglas';

// Tentare Manager: el negocio de la propietaria. SOLO lectura: aquí no se cobra, ni se marca, ni se avisa a nadie.
//
// Corre con service-role y la sede sale SIEMPRE de la sesión verificada en la ruta, nunca del body: cada consulta va
// acotada a `studio_id`. Las cuentas son las del panel (`negocio-reglas.ts`); aquí solo se leen las filas.
// Si una lectura falla se lanza: una cifra de dinero a medias es peor que un «vuelve a intentarlo».

type Admin = NonNullable<ReturnType<typeof getSupabaseAdmin>>;

const COLUMNAS = 'id, socio_id, concepto, importe, estado, fecha_vencimiento, fecha_cobro, cobrado_en, fecha_devolucion, intentos_reintento, metodo_cobro, importe_devuelto, reembolso_stripe_id, reembolso_solicitado_en' as const;

interface FilaRecibo {
  id: string; socio_id: string | null; concepto: string | null; importe: number | string; estado: string;
  fecha_vencimiento: string | null; fecha_cobro: string | null; cobrado_en: string | null; fecha_devolucion: string | null;
  intentos_reintento: number | null; metodo_cobro: string | null; importe_devuelto: number | string | null;
  reembolso_stripe_id: string | null; reembolso_solicitado_en: string | null;
}

const aRecibo = (r: FilaRecibo): ReciboNegocio => ({
  id: r.id, socioId: r.socio_id, concepto: r.concepto, importe: r.importe, estado: r.estado,
  // Un recibo sin vencimiento vence el día que se cobró; sin ninguno de los dos no hay fecha que enseñar.
  fechaVencimiento: r.fecha_vencimiento ?? r.fecha_cobro ?? '', fechaCobro: r.fecha_cobro, cobradoEn: r.cobrado_en, fechaDevolucion: r.fecha_devolucion,
  intentosReintento: r.intentos_reintento, metodoCobro: r.metodo_cobro, importeDevuelto: r.importe_devuelto,
  reembolsoStripeId: r.reembolso_stripe_id, reembolsoSolicitadoEn: r.reembolso_solicitado_en,
});

async function todas<T>(que: string, pagina: Parameters<typeof paginarTodo<T>>[0]): Promise<T[]> {
  const r = await paginarTodo<T>(pagina);
  if (r.error) throw new Error(`${que}: ${r.error.message}`);
  return r.data;
}

/** Los cobrados desde `desde` y, con `deudas`, todo lo que aún no ha entrado sea de cuando sea. */
async function leerRecibos(admin: Admin, studioId: string, desde: string, deudas: boolean): Promise<ReciboNegocio[]> {
  const [cobrados, vivos] = await Promise.all([
    todas<FilaRecibo>('cobrados', (a, b) => admin.from('recibos').select(COLUMNAS)
      .eq('studio_id', studioId).eq('estado', 'COBRADO').gte('fecha_cobro', desde).order('id').range(a, b)),
    deudas
      ? todas<FilaRecibo>('sin cobrar', (a, b) => admin.from('recibos').select(COLUMNAS)
        .eq('studio_id', studioId).in('estado', ['PENDIENTE', 'FALLIDO', 'DEVUELTO', 'EN_CURSO']).order('id').range(a, b))
      : Promise.resolve([] as FilaRecibo[]),
  ]);
  // Son dos lecturas a la vez: el que se cobra justo en medio puede venir en las dos. Se cuenta una, ya cobrado.
  return [...new Map([...vivos, ...cobrados].map((r) => [r.id, r])).values()].map(aRecibo);
}

/** Los clientes del estudio (sin los borrados): para nombrar y para contar altas. */
async function leerSocios(admin: Admin, studioId: string): Promise<Array<{ id: string; nombre: string; fechaAlta: string | null }>> {
  const filas = await todas<{ id: string; nombre: string | null; apellidos: string | null; fecha_alta: string | null }>('clientes', (a, b) => admin
    .from('socios').select('id, nombre, apellidos, fecha_alta').eq('studio_id', studioId).is('borrado_en', null).order('id').range(a, b));
  return filas.map((s) => ({ id: s.id, nombre: [s.nombre, s.apellidos].filter(Boolean).join(' ').trim() || 'Cliente', fechaAlta: s.fecha_alta }));
}

function conAdmin(): Admin {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error('Service role no configurada');
  return admin;
}
const nombresDe = (socios: ReadonlyArray<{ id: string; nombre: string }>) => new Map(socios.map((s) => [s.id, s.nombre]));

/** Las cifras de «Hoy»: sin nombres. */
export async function portadaDelNegocio(studioId: string): Promise<PortadaNegocio> {
  const admin = conAdmin();
  const hoy = hoyEnEstudio();
  return construirPortada(await leerRecibos(admin, studioId, inicioMesPasado(hoy), true), hoy);
}

export async function cobrosDelNegocio(studioId: string): Promise<CobrosNegocio> {
  const admin = conAdmin();
  const hoy = hoyEnEstudio();
  const [recibos, socios] = await Promise.all([leerRecibos(admin, studioId, inicioMesPasado(hoy), true), leerSocios(admin, studioId)]);
  return construirCobros(recibos, nombresDe(socios), hoy);
}

export async function informesDelNegocio(studioId: string): Promise<InformesNegocio> {
  const admin = conAdmin();
  const hoy = hoyEnEstudio();
  const lunes = lunesDe(hoy);
  const semana = (desde: string) => Array.from({ length: 7 }, (_, i) => addDias(desde, i));
  const [esta, pasada] = [semana(lunes), semana(addDias(lunes, -7))];
  const [recibos, socios, a, b] = await Promise.all([
    leerRecibos(admin, studioId, inicioDeMeses(hoy, 6), false),
    leerSocios(admin, studioId),
    agendaDelEstudio({ studioId, desde: esta[0], hasta: esta[6] }),
    agendaDelEstudio({ studioId, desde: pasada[0], hasta: pasada[6] }),
  ]);
  return construirInformes({
    recibos, socios, hoy, diaDe: fechaEnZona,
    semana: ocupacionSemana(a.clases, esta), semanaPasada: ocupacionSemana(b.clases, pasada),
  });
}
