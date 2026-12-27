import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { verificarSesionStaff } from "@/lib/auth-server";
import { getSupabaseAdmin } from "@/lib/db/supabase-admin";
import { puedeMoverDinero } from "@/lib/permisos-reglas";
import { enforceRateLimit } from "@/lib/rate-limit";
import { hoyEnEstudio } from "@/lib/utils";
import { afectadasAlApagarClaseFija } from "@/lib/plazas-fijas-apagar";

export const dynamic = "force-dynamic";

const responder = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

const PAGINA = 1000;
/** Todas las filas, o una excepción: con un recuento a medias no se guarda nada. */
async function todas<T>(pagina: (desde: number, hasta: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const filas: T[] = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await pagina(desde, desde + PAGINA - 1);
    if (error || !Array.isArray(data)) throw new Error("lectura incompleta");
    filas.push(...(data as T[]));
    if (data.length < PAGINA) return filas;
  }
}
const trozos = <T,>(x: T[]) => Array.from({ length: Math.ceil(x.length / 100) }, (_, i) => x.slice(i * 100, i * 100 + 100));

/**
 * Apagar «Permitir clase fija» puede soltar reservas ya hechas. Sin `huella` solo cuenta; con la `huella` que se
 * confirmó, vuelve a contar y apaga la opción únicamente si las reservas afectadas siguen siendo las mismas.
 */
export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return responder({ error: "No autorizado" }, 401);
  if (!puedeMoverDinero(sesion.rol)) return responder({ error: "Tu rol no puede cambiar tarifas" }, 403);
  const limitado = await enforceRateLimit(req, "apagar-clase-fija", { max: 30, windowSeconds: 60 });
  if (limitado) return limitado;
  const cuerpo = (await req.json().catch(() => null)) as { planId?: unknown; huella?: unknown } | null;
  const planId = typeof cuerpo?.planId === "string" ? cuerpo.planId : "";
  if (!planId) return responder({ error: "Falta la tarifa" }, 400);
  const admin = getSupabaseAdmin();
  if (!admin) return responder({ error: "Servicio no disponible" }, 503);
  const estudio = sesion.studioId;
  const sinContar = () => responder({ error: "No se han podido contar las reservas afectadas, así que no se ha guardado nada." }, 503);

  const { data: plan, error: errorPlan } = await admin.from("planes_tarifa")
    .select("id, plaza_fija_con_reparto").eq("id", planId).eq("studio_id", estudio).maybeSingle();
  if (errorPlan) return sinContar();
  if (!plan) return responder({ error: "Esa tarifa no existe" }, 404);
  if (!plan.plaza_fija_con_reparto) return responder({ reservas: 0, clientas: 0, politica: null, huella: "", apagada: true });

  let afectadas: ReturnType<typeof afectadasAlApagarClaseFija>;
  let politica: string;
  try {
    const { data: studio, error } = await admin.from("studios").select("plaza_fija_sin_cuota").eq("id", estudio).single();
    if (error || !studio) throw new Error("sin política");
    politica = studio.plaza_fija_sin_cuota as string;

    const conEsta = await todas<{ socio_id: string }>((a, b) => admin.from("suscripciones").select("socio_id")
      .eq("studio_id", estudio).eq("plan_id", planId).eq("estado", "ACTIVA").order("id").range(a, b));
    const socias = trozos([...new Set(conEsta.map(s => s.socio_id))]);

    const cuotas: { socio_id: string; plan_id: string; baja_al_vencer: boolean | null; fecha_fin: string | null }[] = [];
    const reservas: { id: string; socio_id: string; sesiones: { inicio: string; tipo_clase_id: string | null } }[] = [];
    for (const lote of socias) {
      cuotas.push(...await todas<(typeof cuotas)[number]>((a, b) => admin.from("suscripciones")
        .select("socio_id, plan_id, baja_al_vencer, fecha_fin")
        .eq("studio_id", estudio).eq("estado", "ACTIVA").in("socio_id", lote).order("id").range(a, b)));
      reservas.push(...await todas<(typeof reservas)[number]>((a, b) => admin.from("reservas")
        .select("id, socio_id, sesiones!inner(inicio, tipo_clase_id, cancelada)")
        .eq("studio_id", estudio).in("socio_id", lote).like("id", "res-pf-%")
        .in("estado", ["CONFIRMADA", "LISTA_ESPERA"]).gt("sesiones.inicio", new Date().toISOString())
        .not("sesiones.cancelada", "is", true).order("id").range(a, b)));
    }
    const planes = await todas<{ id: string; tipo: string; reparto_sesiones: { tipos?: string[] }[] | null; plaza_fija_con_reparto: boolean | null }>(
      (a, b) => admin.from("planes_tarifa").select("id, tipo, reparto_sesiones, plaza_fija_con_reparto").eq("studio_id", estudio).order("id").range(a, b));
    const cobertura: { plan_id: string; tipo_clase_id: string }[] = [];
    for (const lote of trozos(planes.map(p => p.id)))
      cobertura.push(...await todas<(typeof cobertura)[number]>((a, b) => admin.from("plan_tipos_clase")
        .select("plan_id, tipo_clase_id").in("plan_id", lote).order("plan_id").order("tipo_clase_id").range(a, b)));

    afectadas = afectadasAlApagarClaseFija(
      planId,
      reservas.map(r => ({ id: r.id, socioId: r.socio_id, tipoClaseId: r.sesiones.tipo_clase_id, dia: hoyEnEstudio(new Date(r.sesiones.inicio)) })),
      cuotas.map(c => ({ socioId: c.socio_id, planId: c.plan_id, bajaAlVencer: !!c.baja_al_vencer, fechaFin: c.fecha_fin?.slice(0, 10) ?? null })),
      planes.map(p => ({
        id: p.id, tipo: p.tipo, reparto: p.reparto_sesiones, conFija: !!p.plaza_fija_con_reparto,
        tiposClaseIds: cobertura.filter(c => c.plan_id === p.id).map(c => c.tipo_clase_id),
      })),
    );
  } catch {
    return sinContar();
  }

  const huella = createHash("sha256").update(afectadas.map(r => r.id).sort().join("\n")).digest("hex");
  const resumen = { reservas: afectadas.length, clientas: new Set(afectadas.map(r => r.socioId)).size, politica, huella };
  if (typeof cuerpo?.huella !== "string") return responder({ ...resumen, apagada: false });
  if (cuerpo.huella !== huella) return responder({ ...resumen, apagada: false, cambiado: true }, 409);

  const { data: tocadas, error } = await admin.from("planes_tarifa")
    .update({ plaza_fija_con_reparto: false }).eq("id", planId).eq("studio_id", estudio).select("id");
  if (error || !tocadas?.length) return responder({ error: "No se ha podido guardar. Inténtalo de nuevo." }, 503);
  return responder({ ...resumen, apagada: true });
}
