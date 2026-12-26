'use client';

// ─────────────────────────────────────────────────────────────────────────────
// Lo que hace cada paso de la bienvenida del alta, sin cómo se pinta: qué se
// guarda, dónde, qué falta y qué se dice si falla. Lo usan las dos pieles: la de
// siempre (paso-*.tsx) y la nueva (foco/), que monta los pasos a la vez porque la
// app de al lado se va llenando con todos.
//
// Cada `guardar` devuelve si se puede seguir. Si algo falla, lo deja en `error` y
// devuelve `false`: nadie avanza como si hubiera salido.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useStudio } from '@/lib/studio-context';
import { supabase } from '@/lib/db/supabase';
import type { Studio } from '@/lib/types';
import type { ThemeConfig } from '@/lib/theme-schema';
import { authHeader, fetchThemePublicado, publicarThemeApi } from '@/lib/api-client';
import { eliminarLogoEstudio, subirLogoEstudio } from '@/lib/portal-storage';
import { capturarExcepcion } from '@/lib/sentry-cliente';
import { serializeCsv } from '@/lib/csv';
import type { PlantillaImportar } from '@/lib/importar-plantillas';
import { colorValido, contrasteDeBotones } from '@/lib/apariencia/paletas';
import { PROGRAMAS, origenDeSoftware, softwareAnteriorDe, type Origen } from '@/lib/alta/bienvenida-nueva';
import { colorDelLogo } from '@/lib/alta/color-del-logo';
import { apuntarTuEstudio } from '@/lib/alta/embudo-cliente';
import {
  HORARIO_POR_DEFECTO, aHoraBd, aHoraCorta, diasDe, erroresCuando, erroresDonde, filasHorario, franjaDe, horarioGuardado, horarioIdDe,
  limpiarDonde, onbCentrosDe, type DatosDonde, type HorarioId, type Sedes,
} from '@/lib/alta/tu-estudio';

/** El texto del botón de esa piel: los avisos lo nombran («vuelve a pulsar «Seguir»»). */
export type BotonSeguir = 'Siguiente' | 'Seguir' | 'Terminar' | 'Continuar' | 'Crear mi sala';

const mensajeDeRed = (boton: BotonSeguir) => `No hemos podido guardarlo. Revisa la conexión y vuelve a pulsar «${boton}».`;

function anotar(err: unknown) {
  capturarExcepcion(err instanceof Error ? err : new Error(String(err)), { tags: { area: 'onboarding' } });
}

// ── «Dónde está» ─────────────────────────────────────────────────────────────

export function useDonde({ studio, sedes, direccionOpcional = false, boton }: {
  studio: Studio; sedes: Sedes; direccionOpcional?: boolean; boton: BotonSeguir;
}) {
  const { user } = useAuth();
  const { updateStudio } = useStudio();
  const nombreGuardado = ((user?.user_metadata?.nombre as string | undefined) ?? '').trim();
  const [datos, setDatos] = useState<DatosDonde>(() => ({
    nombre: nombreGuardado, direccion: studio.direccion ?? '', codigoPostal: studio.codigoPostal ?? '', ciudad: studio.ciudad ?? '',
  }));
  const [tocado, setTocado] = useState<Partial<Record<keyof DatosDonde, boolean>>>({});
  const [intentado, setIntentado] = useState(false);
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // El nombre llega con la sesión: si aún no estaba al montar, se rellena sin pisar lo escrito.
  const [nombreVisto, setNombreVisto] = useState(nombreGuardado);
  if (nombreGuardado !== nombreVisto) {
    setNombreVisto(nombreGuardado);
    if (!datos.nombre) setDatos(d => ({ ...d, nombre: nombreGuardado }));
  }

  const errores = erroresDonde(datos, { direccionOpcional });

  /** `campo`: el primero que no vale, para llevar el foco a él. */
  async function guardar(): Promise<{ ok: boolean; campo?: keyof DatosDonde }> {
    if (trabajando) return { ok: false };
    setIntentado(true);
    const limpio = limpiarDonde(datos);
    const faltan = erroresDonde(limpio, { direccionOpcional });
    const campo = (['nombre', 'direccion', 'codigoPostal', 'ciudad'] as const).find(k => faltan[k]);
    if (campo) return { ok: false, campo };
    setTrabajando(true);
    setError(null);
    try {
      // Su nombre: en su cuenta (user_metadata), que es de donde lo leen el saludo y Mi perfil.
      if (limpio.nombre !== nombreGuardado) {
        const { error: e1 } = await supabase.auth.updateUser({ data: { nombre: limpio.nombre } });
        if (e1) {
          capturarExcepcion(new Error(`[alta-nueva] nombre: ${e1.message}`), { tags: { area: 'onboarding' } });
          setError(`No hemos podido guardar tu nombre. Vuelve a pulsar «${boton}».`);
          return { ok: false };
        }
      }
      // Dirección y sedes: una sola actualización de `studios`, con su fila contada. Lo que dejó en
      // blanco y ya lo estaba no se manda: «sin dirección» se guarda como estaba, no como un texto vacío.
      const res = await updateStudio({
        ...(limpio.direccion || studio.direccion ? { direccion: limpio.direccion } : {}),
        ...(limpio.codigoPostal || studio.codigoPostal ? { codigoPostal: limpio.codigoPostal } : {}),
        ...(limpio.ciudad || studio.ciudad ? { ciudad: limpio.ciudad } : {}),
        onbCentros: onbCentrosDe(sedes),
      });
      if (!res.ok) {
        setError(`No hemos podido guardar la dirección. ${res.error}`);
        return { ok: false };
      }
      setDatos(limpio);
      return { ok: true };
    } catch (err) {
      anotar(err);
      setError(mensajeDeRed(boton));
      return { ok: false };
    } finally {
      setTrabajando(false);
    }
  }

  return {
    datos, trabajando, error, guardar,
    cambiar: (k: keyof DatosDonde, valor: string) => setDatos(d => ({ ...d, [k]: valor })),
    salirDe: (k: keyof DatosDonde) => setTocado(t => ({ ...t, [k]: true })),
    /** El aviso de ese campo, solo si ya pasó por él o ya intentó seguir. */
    ver: (k: keyof DatosDonde): string | undefined => (intentado || tocado[k] ? errores[k] : undefined),
  };
}

// ── «Cuándo abre» ────────────────────────────────────────────────────────────

export function useCuando({ studio, boton }: { studio: Studio; boton: BotonSeguir }) {
  const { updateStudio, updateHorarioEstudio } = useStudio();
  const yaGuardado = horarioGuardado(studio.horarioSemana);
  // Sin horario por día guardado, las horas de `studios` son las de serie de la
  // columna (08:00-22:00), no una elección suya: se propone «Mañana y tarde».
  const [horario, setHorario] = useState<HorarioId>(() => (yaGuardado ? horarioIdDe(studio.horaApertura, studio.horaCierre) : HORARIO_POR_DEFECTO));
  const [otro, setOtro] = useState(() => ({
    apertura: aHoraCorta(studio.horaApertura) || '08:00', cierre: aHoraCorta(studio.horaCierre) || '21:00',
  }));
  const [dias, setDias] = useState<boolean[]>(() => diasDe(studio.horarioSemana));
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const errores = erroresCuando(horario, otro, dias);
  const franja = franjaDe(horario, otro);

  async function guardar(): Promise<boolean> {
    if (trabajando || !franja || errores.dias) return false;
    setTrabajando(true);
    setError(null);
    try {
      const res = await updateStudio({ horaApertura: aHoraBd(franja.apertura), horaCierre: aHoraBd(franja.cierre) });
      if (!res.ok) { setError(`No hemos podido guardar el horario. ${res.error}`); return false; }
      const porDia = await updateHorarioEstudio(filasHorario(dias, franja.apertura, franja.cierre));
      if (!porDia.ok) { setError(`No hemos podido guardar los días que abres. ${porDia.error}`); return false; }
      // «Tu estudio» está guardado: que lo apunte el embudo (el servidor lo comprueba).
      apuntarTuEstudio();
      return true;
    } catch (err) {
      anotar(err);
      setError(mensajeDeRed(boton));
      return false;
    } finally {
      setTrabajando(false);
    }
  }

  return {
    horario, setHorario, otro, setOtro, dias, errores, franja, trabajando, error, guardar,
    alternarDia: (i: number) => setDias(prev => prev.map((v, j) => (j === i ? !v : v))),
  };
}

// ── «¿Con qué lo llevas ahora?» ──────────────────────────────────────────────

export function descargarPlantilla(p: PlantillaImportar) {
  const blob = new Blob(['\ufeff' + serializeCsv(p.cabeceras, p.ejemplo)], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = p.archivo;
  a.click();
  URL.revokeObjectURL(url);
}

export function useImportar({ studio, programaDeEntrada, boton }: {
  studio: Studio;
  boton: BotonSeguir;
  /** Lo que sale en «Tu programa» sin haberlo elegido; `null` = nada, que lo elija. */
  programaDeEntrada: string | null;
}) {
  const { updateStudio } = useStudio();
  const guardado = origenDeSoftware(studio.onbSoftwareAnterior);
  const [origen, setOrigen] = useState<Origen | null>(guardado?.origen ?? null);
  const [programa, setPrograma] = useState<string | null>(guardado?.origen === 'programa' ? guardado.programa : programaDeEntrada);
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Guarda la respuesta si ha cambiado. */
  async function guardar(): Promise<boolean> {
    if (trabajando) return false;
    if (!origen || (origen === 'programa' && !programa)) return true;
    const valor = softwareAnteriorDe(origen, programa ?? PROGRAMAS[0].valor);
    if (valor === studio.onbSoftwareAnterior) return true;
    setTrabajando(true);
    setError(null);
    try {
      const res = await updateStudio({ onbSoftwareAnterior: valor });
      if (!res.ok) setError(`No hemos podido guardar tu respuesta. ${res.error}`);
      return res.ok;
    } catch (err) {
      anotar(err);
      setError(mensajeDeRed(boton));
      return false;
    } finally {
      setTrabajando(false);
    }
  }

  return {
    origen, programa, trabajando, error, guardar,
    elegirOrigen: (o: Origen) => { setError(null); setOrigen(o); },
    elegirPrograma: (p: string) => { setError(null); setPrograma(p); },
  };
}

// ── «Que se vea tu estudio» ──────────────────────────────────────────────────

export function useMarca({ studio, boton }: { studio: Studio; boton: BotonSeguir }) {
  const { updateStudio } = useStudio();
  const [publicado, setPublicado] = useState<ThemeConfig | null>(null);
  const [sinTema, setSinTema] = useState(false);
  const [color, setColor] = useState('');
  const [nombre, setNombre] = useState(studio.nombre ?? '');
  /** Sube con cada cosa ya guardada, para que la app de al lado se vuelva a cargar. */
  const [recarga, setRecarga] = useState(0);
  const [subiendo, setSubiendo] = useState(false);
  const [delLogo, setDelLogo] = useState<string | null>(null);
  const [errorLogo, setErrorLogo] = useState<string | null>(null);
  const [errorNombre, setErrorNombre] = useState<string | null>(null);
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    fetchThemePublicado()
      .then(t => { if (vivo) { setPublicado(t); setColor(c => c || t.primary); } })
      .catch(() => { if (vivo) setSinTema(true); });
    return () => { vivo = false; };
  }, []);

  const valido = colorValido(color);
  const contraste = useMemo(() => contrasteDeBotones(color), [color]);

  // El logo, AL SUBIRLO: es un fichero que ya está en Storage, y fingir que espera al botón sería mentir.
  async function elegirLogo(file: File | undefined) {
    if (!file || subiendo) return;
    setErrorLogo(null);
    setSubiendo(true);
    try {
      const r = await subirLogoEstudio(studio.id, file);
      if ('error' in r) { setErrorLogo(r.error); return; }
      // Se enseña cuando `studios.logo_url` lo ha aceptado, no al subir.
      const res = await updateStudio({ logoUrl: r.url });
      if (!res.ok) { setErrorLogo(res.error); return; }
      setRecarga(n => n + 1);
      setDelLogo(await colorDelLogo(file));
      // El favicon sale del logo si no tiene uno. Sin respuestas, el ejecutor del asistente
      // de siempre no crea nada más (`planVacio`). Si falla, el logo ya está: no se dice nada.
      void (async () => {
        try {
          await fetch('/api/onboarding/configurar', {
            method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) }, body: '{}',
          });
        } catch { /* el favicon no es el paso */ }
      })();
    } catch {
      setErrorLogo('No hemos podido subir la imagen. Prueba otra vez o hazlo luego desde Configuración › Marca.');
    } finally {
      setSubiendo(false);
    }
  }

  async function quitarLogo() {
    if (subiendo) return;
    setErrorLogo(null);
    setSubiendo(true);
    try {
      await eliminarLogoEstudio(studio.id);
      const res = await updateStudio({ logoUrl: null });
      if (!res.ok) { setErrorLogo(res.error); return; }
      setDelLogo(null);
      setRecarga(n => n + 1);
    } finally {
      setSubiendo(false);
    }
  }

  /** Guarda el nombre si ha cambiado. `false` si no se pudo (y lo dice). */
  async function guardarNombre(): Promise<boolean> {
    const limpio = nombre.replace(/\s+/g, ' ').trim();
    if (!limpio) { setErrorNombre('Ponle un nombre a tu estudio.'); return false; }
    if (limpio === studio.nombre) return true;
    const res = await updateStudio({ nombre: limpio });
    if (!res.ok) { setErrorNombre(`No hemos podido guardar el nombre. ${res.error}`); return false; }
    setErrorNombre(null);
    setRecarga(n => n + 1);
    return true;
  }

  /** El nombre y el color, al seguir (el servidor vuelve a comprobar el contraste). */
  async function guardar(): Promise<boolean> {
    if (trabajando || subiendo) return false;
    setError(null);
    if (color && !valido) { setError('Escribe el color como #RRGGBB: seis cifras, por ejemplo #2F6F8F.'); return false; }
    setTrabajando(true);
    try {
      if (!(await guardarNombre())) return false;
      // Sin saber qué hay publicado (la lectura del principio falló) no se da su color por guardado: se vuelve a leer.
      let actual = publicado;
      if (valido && !actual) {
        actual = await fetchThemePublicado().catch(() => null);
        if (!actual) { setError(`No hemos podido guardar tu color. Vuelve a pulsar «${boton}», o déjalo para más tarde.`); return false; }
        setPublicado(actual);
      }
      if (actual && valido && color.toLowerCase() !== actual.primary.toLowerCase()) {
        const res = await publicarThemeApi({ primary: color });
        if (!res.ok) {
          setError(res.errores[0]?.mensaje ?? 'Ese color no tiene contraste suficiente para leerse encima.');
          return false;
        }
        setPublicado(res.theme);
        // El color de marca es también el del panel: que se repinte.
        window.dispatchEvent(new CustomEvent('tentare-theme-changed'));
      }
      return true;
    } catch (err) {
      anotar(err);
      setError(err instanceof Error && err.message ? err.message : `No hemos podido publicar tu color. Vuelve a pulsar «${boton}».`);
      return false;
    } finally {
      setTrabajando(false);
    }
  }

  return {
    publicado, sinTema, color, valido, contraste, nombre, recarga, subiendo, delLogo, errorLogo, errorNombre, trabajando, error,
    elegirLogo, quitarLogo, guardarNombre, guardar,
    /** «Más tarde»: lo elegido y no guardado no se queda en la vista previa como si lo estuviera. */
    descartar: () => { setError(null); setErrorNombre(null); setColor(publicado?.primary ?? ''); setNombre(studio.nombre ?? ''); },
    elegirColor: (c: string) => { setError(null); setColor(c); },
    escribirNombre: (n: string) => { setErrorNombre(null); setNombre(n); },
  };
}

// ── «¿En qué te podemos ayudar?» ─────────────────────────────────────────────

export function useAyuda({ studio, boton }: { studio: Studio; boton: BotonSeguir }) {
  const { updateStudio } = useStudio();
  const [elegidas, setElegidas] = useState<string[]>(() => studio.onbPrioridad ?? []);
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Es opcional: sin elegir nada, o sin cambios, no escribe y deja seguir. */
  async function guardar(): Promise<boolean> {
    if (trabajando) return false;
    if (elegidas.length === 0 || JSON.stringify(elegidas) === JSON.stringify(studio.onbPrioridad ?? [])) return true;
    setTrabajando(true);
    setError(null);
    try {
      const res = await updateStudio({ onbPrioridad: elegidas });
      if (!res.ok) setError(`No hemos podido guardar tu respuesta. ${res.error}`);
      return res.ok;
    } catch (err) {
      anotar(err);
      setError(mensajeDeRed(boton));
      return false;
    } finally {
      setTrabajando(false);
    }
  }

  return {
    elegidas, trabajando, error, guardar,
    alternar: (opcion: string) => {
      setError(null);
      setElegidas(e => (e.includes(opcion) ? e.filter(x => x !== opcion) : [...e, opcion]));
    },
  };
}
