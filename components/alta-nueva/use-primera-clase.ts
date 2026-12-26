'use client';

// ─────────────────────────────────────────────────────────────────────────────
// Lo que hace «Tu primera clase», sin cómo se ve: la comparten el formulario de
// siempre (primera-clase.tsx) y el de una pregunta por pantalla
// (foco/primera-clase-foco.tsx). Lo que manda aquí:
//   · Todo viene puesto menos el precio (los valores de serie del asistente).
//     Lo que se valida y lo que se crea lo decide lib/alta/primera-clase.ts.
//   · Publicar enciende la carga ANTES de llamar, no deja pulsar dos veces, y
//     cualquier fallo del servidor dice qué pasó y NO avanza. El `intentoId` es
//     el mismo mientras el formulario no cambie: reintentar tras un fallo de red
//     no crea nada dos veces.
// ─────────────────────────────────────────────────────────────────────────────

import { useMemo, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useStudio } from '@/lib/studio-context';
import { supabase } from '@/lib/db/supabase';
import type { Studio } from '@/lib/types';
import { authHeader } from '@/lib/api-client';
import { capturarExcepcion } from '@/lib/sentry-cliente';
import { mensajeHttp } from '@/lib/errores';
import { avisoVentaOnline } from '@/lib/onboarding';
import { leerRespuestaPuedeReservar, type RespuestaPuedeReservar } from '@/lib/onboarding/puede-reservar';
import {
  VALORES_DE_SERIE, conTipo, diasParaElegir, formInicial, infoPrecio, primerError, resumenPrimeraClase, validarPrimeraClase,
  type CampoPrimeraClase, type ContextoChoques, type FormPrimeraClase, type TipoPrimeraClase, type Venta, type YaExiste,
} from '@/lib/alta/primera-clase';
import { hoyEnEstudio } from '@/lib/utils';

export interface PrimeraClasePublicada {
  clase: { nombre: string; cuando: string };
  /**
   * ¿Puede reservar ya una alumna nueva?, tal y como lo contestó el servidor al
   * publicar. `undefined` si no pudo ni preguntarlo: entonces lo vuelve a
   * preguntar el paso 7, en vez de quedarse con un «sin comprobar» mudo.
   */
  veredicto?: RespuestaPuedeReservar;
  /** El servidor ha mandado «Ya puedes recibir reservas» (sale una vez). */
  correo: boolean;
  sesiones: number;
}

/** El campo del nombre de «Yo», si su cuenta aún no lo tiene. */
export type Campo = CampoPrimeraClase | 'nombrePropio';

export const VENTAS: readonly { id: Venta; texto: string; etiquetaPrecio: string }[] = [
  { id: 'suelta', texto: 'Clase suelta', etiquetaPrecio: 'Precio por clase' },
  { id: 'bono', texto: 'Bono', etiquetaPrecio: 'Precio del bono' },
  { id: 'cuota', texto: 'Cuota mensual', etiquetaPrecio: 'Precio al mes' },
];

export const COBROS = [
  ['estudio', 'En el estudio', 'Reservan desde tu app y te pagan al llegar: efectivo, Bizum o datáfono.'],
  ['online', 'Online, con tarjeta', 'Pagan al reservar. Necesita conectar Stripe.'],
] as const;

export const AVISO_ONLINE_SIN_STRIPE = 'Hasta que conectes Stripe, un cliente nuevo no podrá pagar online ni reservar. Te pide tus datos y una cuenta bancaria; puedes hacerlo justo después de publicar.';

/** Un id por intento de publicar. `randomUUID` solo existe en contextos seguros. */
function nuevoIntento(): string {
  try { if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID(); } catch { /* abajo */ }
  return `i-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

const clave = (s: string) => s.trim().toLowerCase();

export function usePrimeraClase({ studio, onPublicada, saliendo = false }: {
  studio: Studio; onPublicada: (r: PrimeraClasePublicada) => void; saliendo?: boolean;
}) {
  const { salas, tiposClase, instructores, sesiones, resetDatosPilates } = useStudio();
  const { user } = useAuth();
  const hoy = useMemo(() => hoyEnEstudio(), []);
  const dias = useMemo(() => diasParaElegir(hoy), [hoy]);
  const [form, setForm] = useState<FormPrimeraClase>(() => formInicial({
    hoy, sala: salas[0]?.nombre ?? null, plazas: salas[0]?.capacidad ?? null, apertura: studio.horaApertura, cierre: studio.horaCierre,
  }));
  // Con el Calendario recién abierto, sus salas pueden llegar después que esta pantalla: si aún no ha tocado la de serie,
  // se pone la suya (si no, publicar crearía otra sala con el nombre de serie).
  const [conSala, setConSala] = useState(salas.length > 0);
  if (!conSala && salas.length > 0) {
    setConSala(true);
    if (form.sala === VALORES_DE_SERIE.sala && form.plazas === VALORES_DE_SERIE.plazas) {
      setForm({ ...form, sala: salas[0].nombre, plazas: salas[0].capacidad || form.plazas });
    }
  }
  const nombreCuenta = ((user?.user_metadata?.nombre as string | undefined) ?? '').trim();
  const userId = user?.id ?? null;
  const fichaPropia = useMemo(() => (userId ? instructores.find(i => i.authUserId === userId) ?? null : null), [instructores, userId]);
  const [nombrePropio, setNombrePropio] = useState('');
  // «Yo» necesita un nombre para su ficha solo si no tiene ficha ni nombre en la cuenta.
  const pideNombre = form.quien === 'yo' && !fichaPropia && !nombreCuenta;
  const yo = fichaPropia?.nombre?.trim() || nombreCuenta || nombrePropio.trim();

  const [tocados, setTocados] = useState<ReadonlySet<Campo>>(new Set());
  const [intentado, setIntentado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const enviandoRef = useRef(false);
  const intento = useRef<string | null>(null);
  const [fallo, setFallo] = useState<{ texto: string; campo?: Campo } | null>(null);
  const error = fallo?.texto ?? null;
  const setError = (texto: string | null, campo?: Campo) => setFallo(texto ? { texto, campo } : null);

  // Lo que ya tiene el estudio: para decir «que ya tienes» y no «se crea», y
  // para buscar choques con sus clases antes de publicar.
  const ya: YaExiste = useMemo(() => ({
    tipos: new Set(tiposClase.filter(t => !t.archivadoEn).map(t => clave(t.nombre))),
    salas: new Set(salas.map(s => clave(s.nombre))),
    fichaPropia: !!fichaPropia,
    instructoras: new Set(instructores.filter(i => i.activo !== false).map(i => clave(i.nombre))),
  }), [tiposClase, salas, instructores, fichaPropia]);
  const choques: ContextoChoques = useMemo(() => ({
    existentes: sesiones,
    salaId: salas.find(s => clave(s.nombre) === clave(form.sala))?.id ?? null,
    instructorId: form.quien === 'yo'
      ? fichaPropia?.id ?? null
      : instructores.find(i => i.activo !== false && clave(i.nombre) === clave(form.otraPersona))?.id ?? null,
  }), [sesiones, salas, instructores, fichaPropia, form.sala, form.quien, form.otraPersona]);

  // La hora con la que se valida. Con la pantalla abierta un rato, la elegida puede haber pasado: se mira otra vez al
  // seguir y al publicar, y lo que se enseña sale de esa misma cuenta (si no, devolvería a la hora sin decir por qué).
  const [ahora, setAhora] = useState(() => new Date());
  const errores = useMemo(() => validarPrimeraClase(form, ahora, choques), [form, ahora, choques]);
  function revisar() {
    const t = new Date();
    setAhora(t);
    return validarPrimeraClase(form, t, choques);
  }
  const errorNombrePropio = pideNombre && !nombrePropio.trim() ? 'Escribe tu nombre: así sale en tu ficha y en tu app.' : null;
  const sinStripe = avisoVentaOnline({ stripeAccountId: studio.stripeAccountId, reservaExigirPlan: true, numPlanesActivos: 1 }) !== null;

  /** Cualquier cambio del formulario es otro intento: el que falló no se reutiliza para otra cosa. */
  function cambiarCon(f: (antes: FormPrimeraClase) => FormPrimeraClase) {
    intento.current = null;
    setError(null);
    setAhora(new Date());
    setForm(f);
  }

  /** `enfocar`: llevar al campo que hay que corregir (cada piel sabe dónde lo tiene). */
  async function publicar(enfocar: (c: Campo) => void) {
    // El cerrojo antes que nada: un doble toque no manda dos peticiones.
    if (enviandoRef.current || saliendo) return;
    setIntentado(true);
    const primero: Campo | null = primerError(revisar()) ?? (errorNombrePropio ? 'nombrePropio' : null);
    if (primero) { enfocar(primero); return; }
    enviandoRef.current = true;
    setEnviando(true);
    setError(null);
    try {
      // Su nombre va a su CUENTA, que es de donde lo lee el servidor para su ficha.
      if (pideNombre) {
        const { error: e1 } = await supabase.auth.updateUser({ data: { nombre: nombrePropio.replace(/\s+/g, ' ').trim() } });
        if (e1) {
          capturarExcepcion(new Error(`[alta-nueva] nombre: ${e1.message}`), { tags: { area: 'onboarding' } });
          setError('No hemos podido guardar tu nombre. Vuelve a pulsar «Publicar mi primera clase».');
          return;
        }
      }
      intento.current ??= nuevoIntento();
      const res = await fetch('/api/alta/primera-clase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
        body: JSON.stringify({ intentoId: intento.current, form }),
      });
      const cuerpo = await res.json().catch(() => null) as {
        ok?: boolean; error?: string; campo?: Campo; clase?: { nombre?: string; cuando?: string }; veredicto?: unknown; correo?: boolean; sesiones?: number;
      } | null;
      if (!res.ok || !cuerpo?.ok) {
        // Todo o nada: no se ha creado nada, y se dice qué pasó. No avanza.
        setError(typeof cuerpo?.error === 'string' && cuerpo.error ? cuerpo.error : `${mensajeHttp(res.status)} No se ha creado nada.`, cuerpo?.campo);
        if (cuerpo?.campo) enfocar(cuerpo.campo);
        return;
      }
      // Lo creó el servidor: el panel lo vuelve a leer.
      resetDatosPilates();
      const veredicto = leerRespuestaPuedeReservar(cuerpo.veredicto);
      onPublicada({
        clase: { nombre: cuerpo.clase?.nombre ?? form.nombre.trim(), cuando: cuerpo.clase?.cuando ?? '' },
        veredicto: veredicto.estado === 'SIN_COMPROBAR' && veredicto.motivo === undefined ? undefined : veredicto,
        correo: cuerpo.correo === true,
        sesiones: typeof cuerpo.sesiones === 'number' ? cuerpo.sesiones : 1,
      });
    } catch (err) {
      capturarExcepcion(err instanceof Error ? err : new Error(String(err)), { tags: { area: 'onboarding' } });
      // No se sabe si llegó: el mismo intento no crea nada dos veces.
      setError('No hemos podido hablar con el servidor. Revisa la conexión y vuelve a pulsar «Publicar mi primera clase»: si ya se había creado, no se crea dos veces.');
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  }

  return {
    form, dias, hoy, salas, yo, pideNombre, nombrePropio, errores, errorNombrePropio, intentado, enviando, error, sinStripe,
    /** El campo del que habla `error`, si es de uno. */
    errorEn: fallo?.campo ?? null,
    ocupado: enviando || saliendo,
    precio: infoPrecio(form),
    resumen: resumenPrimeraClase(form, yo, ya),
    /** Quien la da, como saldrá en la app. */
    quien: form.quien === 'yo' ? yo : form.otraPersona,
    cambiar: (c: Partial<FormPrimeraClase>) => cambiarCon(f => ({ ...f, ...c })),
    elegirTipo: (t: TipoPrimeraClase) => cambiarCon(f => conTipo(f, t)),
    escribirNombrePropio: (v: string) => { setError(null); setNombrePropio(v); },
    tocar: (c: Campo) => setTocados(t => (t.has(c) ? t : new Set(t).add(c))),
    tocado: (c: Campo) => intentado || tocados.has(c),
    /** El error de un campo, si ya toca enseñarlo. */
    ver: (c: Campo) => (intentado || tocados.has(c)
      ? (c === 'nombrePropio' ? errorNombrePropio : errores[c]) ?? null
      : null),
    setIntentado, revisar, publicar,
  };
}

export type PrimeraClaseLogica = ReturnType<typeof usePrimeraClase>;
