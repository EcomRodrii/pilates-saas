import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
// Rutas relativas: lo prueba `node --test`.
import {
  MAX_AVISOS_POR_PASADA, avisoMargenConfigurado, enHorarioDeAviso, tocaAvisoMargen, type TipoAvisoMargen,
} from './aviso-margen-gratis-reglas.ts';
import { ESTADO_GRATIS } from './plan-gratis.ts';
import { estudiosGratisDeLaDuena, leerUsoGratis } from './uso-gratis-servidor.ts';
import { PLANES } from './entitlements.ts';
import { priceIdDe } from './billing.ts';
import { encendidaPara } from '../interruptor-por-estudio.ts';
import { todasLasFilas, type Pagina } from '../clientas/estado-servidor.ts';
import { emailDeLaPropietaria } from '../notifications/recipients.ts';
import { enviarAvisoMargenGratis, type EnvioAvisoMargen } from '../emails/aviso-margen-gratis-server.ts';

// ─────────────────────────────────────────────────────────────────────────────
// «Has pasado de 150 reservas» y «tu panel se cierra el …», por correo, a la
// propietaria de un estudio gratis (aviso-margen-gratis-reglas.ts). Va colgado
// del cron horario `notif-trial`: sin cron nuevo.
//
// · Apagado por defecto: solo con AVISO_MARGEN_GRATIS (`on` o `estudios:…`).
// · SOLO LEE el plan y su uso. No mide, no escribe `uso_plan_gratis` ni
//   `studios`: quién se cierra y cuándo lo sigue decidiendo el gate. Por eso un
//   estudio que nadie abre sigue sin medirse y sin margen, y aquí tampoco se le
//   escribe.
// · La fase y la fecha salen de `leerUsoGratis`, la misma lectura del gate.
// · Solo si el panel se va a cerrar de verdad (la misma condición que
//   /api/billing/status): sin cierre, el correo mentiría.
// · El texto aprobado habla de UN estudio. Si el uso lo suman varios (de la
//   misma dueña o de una cuenta vinculada), no se manda nada: diría algo falso.
//   Queda en `sinTexto` y en Sentry.
// · Un correo por dueña, tipo y fecha de cierre. Se reclama la fila ANTES de enviar (clave primaria): dos pasadas a la vez no
//   mandan dos. Si el envío falla, se suelta y se reintenta en la hora siguiente.
// ─────────────────────────────────────────────────────────────────────────────

export interface ResumenAvisoMargen {
  /** Dueñas a las que toca escribir ahora. */
  candidatos: number;
  enviados: number;
  fallidos: number;
  sinCorreo: number;
  /** En margen sumando varios estudios: el texto aprobado no vale para ellos. */
  sinTexto: number;
}

export interface OpcionesAvisoMargen {
  entorno?: Record<string, string | undefined>;
  ahora?: Date;
  /** Para las pruebas: por defecto, la condición del gate. */
  panelSeCierra?: boolean;
  enviar?: (p: EnvioAvisoMargen) => Promise<{ ok: boolean; skipped?: boolean; error?: string }>;
}

/** La misma condición con la que /api/billing/status cierra el panel (`bloqueado`). */
function elPanelSeCierra(entorno: Record<string, string | undefined>): boolean {
  const clave = entorno.STRIPE_SECRET_KEY;
  return entorno.BILLING_ENFORCED === 'true'
    && !!clave && !clave.startsWith('sk_test_XXXX')
    && PLANES.every(p => priceIdDe(p));
}

interface Ficha {
  id: string;
  nombre: string | null;
  email: string | null;
  owner_auth_user_id: string | null;
  es_demo: boolean | null;
  supresion_pedida_en: string | null;
  suspendido_en: string | null;
}

interface Pendiente { ficha: Ficha; duena: string; cierraEl: string; diasRestantes: number }

const TROZO = 200;

export async function avisarMargenGratis(
  admin: SupabaseClient, opciones: OpcionesAvisoMargen = {},
): Promise<ResumenAvisoMargen | { skipped: string }> {
  const entorno = opciones.entorno ?? process.env;
  const ahora = opciones.ahora ?? new Date();
  const interruptor = entorno.AVISO_MARGEN_GRATIS;
  if (!avisoMargenConfigurado(interruptor)) return { skipped: 'AVISO_MARGEN_GRATIS apagado' };
  if (!(opciones.panelSeCierra ?? elPanelSeCierra(entorno))) return { skipped: 'el panel no se cierra (BILLING_ENFORCED o Stripe)' };
  if (!enHorarioDeAviso(ahora)) return { skipped: 'fuera de horario' };
  const enviar = opciones.enviar ?? enviarAvisoMargenGratis;

  // 1) Los estudios con margen empezado según lo guardado.
  const usos = await todasLasFilas<{ studio_id: string }>((d, h) => admin.from('uso_plan_gratis')
    .select('studio_id').not('excedido_desde', 'is', null).order('studio_id').range(d, h) as unknown as Pagina<{ studio_id: string }>);
  if (usos.error) throw new Error(`uso_plan_gratis: ${usos.error.message}`);
  const ids = usos.data.map(u => u.studio_id).filter(id => encendidaPara(interruptor, id));

  const fichas: Ficha[] = [];
  for (let i = 0; i < ids.length; i += TROZO) {
    // Solo 'gratis': quien paga, está pagando o ya está cerrado no recibe nada.
    const { data, error } = await admin.from('studios')
      .select('id, nombre, email, owner_auth_user_id, es_demo, supresion_pedida_en, suspendido_en')
      .in('id', ids.slice(i, i + TROZO)).eq('subscription_status', ESTADO_GRATIS);
    if (error) throw new Error(`studios: ${error.message}`);
    fichas.push(...((data ?? []) as Ficha[]));
  }

  // 2) Cuáles siguen en margen, con la lectura del gate. Una por dueña: el grupo comparte margen.
  let sinCorreo = 0, sinTexto = 0;
  const porDuena = new Map<string, Pendiente>();
  for (const ficha of fichas.sort((a, b) => a.id.localeCompare(b.id))) {
    if (ficha.es_demo || ficha.supresion_pedida_en || ficha.suspendido_en) continue;
    const duena = ficha.owner_auth_user_id;
    if (!duena) { sinCorreo++; continue; }
    if (porDuena.has(duena)) continue;
    const { estado } = await leerUsoGratis(admin, ficha.id, duena, ahora);
    if (estado.fase !== 'MARGEN' || !estado.cierraEl) continue;
    porDuena.set(duena, { ficha, duena, cierraEl: estado.cierraEl, diasRestantes: estado.diasRestantes });
  }
  // Solo a quien el texto aprobado le dice la verdad: un estudio cuyo grupo es él solo.
  for (const [duena, p] of porDuena) {
    const grupo = await estudiosGratisDeLaDuena(admin, p.ficha.id, duena);
    if (grupo?.length === 1) continue;
    porDuena.delete(duena);
    // Sin poder leer el grupo no se decide nada: la hora siguiente.
    if (!grupo) continue;
    sinTexto++;
    Sentry.captureMessage('[aviso-margen-gratis] en margen sumando varios estudios: sin texto aprobado, no se le escribe', {
      level: 'warning', tags: { area: 'billing' }, extra: { studioId: p.ficha.id, estudiosDelGrupo: grupo.length },
    });
  }
  if (porDuena.size === 0) return { candidatos: 0, enviados: 0, fallidos: 0, sinCorreo, sinTexto };

  // 3) Lo ya enviado.
  const { data: previos, error: errPrevios } = await admin.from('avisos_margen_gratis')
    .select('owner_auth_user_id, cierra_el, tipo').in('owner_auth_user_id', [...porDuena.keys()]);
  if (errPrevios) throw new Error(`avisos_margen_gratis: ${errPrevios.message}`);
  const enviadosDe = (duena: string, cierraEl: string) => new Set(
    ((previos ?? []) as { owner_auth_user_id: string; cierra_el: string; tipo: TipoAvisoMargen }[])
      .filter(f => f.owner_auth_user_id === duena && f.cierra_el === cierraEl).map(f => f.tipo),
  );
  const tocan = [...porDuena.values()]
    .flatMap(p => {
      const tipo = tocaAvisoMargen({ fase: 'MARGEN', diasRestantes: p.diasRestantes, enviados: enviadosDe(p.duena, p.cierraEl) });
      return tipo ? [{ ...p, tipo }] : [];
    })
    // Primero a quien antes se le cierra.
    .sort((a, b) => a.cierraEl.localeCompare(b.cierraEl) || a.ficha.id.localeCompare(b.ficha.id));

  let enviados = 0, fallidos = 0, intentos = 0;
  for (const p of tocan) {
    if (intentos >= MAX_AVISOS_POR_PASADA) break;
    const email = await emailDeLaPropietaria(admin, p.duena, p.ficha.email);
    if (!email) { sinCorreo++; continue; }

    const clave = { owner_auth_user_id: p.duena, cierra_el: p.cierraEl, tipo: p.tipo };
    const { error: errReclamo } = await admin.from('avisos_margen_gratis').insert({ ...clave, studio_id: p.ficha.id });
    if (errReclamo) {
      if (errReclamo.code === '23505') continue; // ya lo reclamó otra pasada
      throw new Error(`avisos_margen_gratis: ${errReclamo.message}`);
    }
    intentos++;

    const r = await enviar({
      to: email, tipo: p.tipo, estudioNombre: p.ficha.nombre ?? 'tu estudio',
      cierraEl: p.cierraEl, diasRestantes: p.diasRestantes,
    });
    if (r.ok) { enviados++; continue; }

    // No salió: se suelta la reclamación para reintentarlo. Se sigue con las demás (una dirección mala no
    // puede dejar sin aviso a quien va detrás); el tope de intentos acota el gasto si Resend está caído.
    fallidos++;
    const { error: errSoltar } = await admin.from('avisos_margen_gratis').delete()
      .eq('owner_auth_user_id', clave.owner_auth_user_id).eq('cierra_el', clave.cierra_el).eq('tipo', clave.tipo);
    Sentry.captureMessage('[aviso-margen-gratis] el correo no salió', {
      level: 'warning', tags: { area: 'billing' },
      extra: { studioId: p.ficha.id, tipo: p.tipo, soltado: !errSoltar, error: r.error ?? (r.skipped ? 'Resend sin configurar' : null) },
    });
  }
  return { candidatos: tocan.length, enviados, fallidos, sinCorreo, sinTexto };
}
