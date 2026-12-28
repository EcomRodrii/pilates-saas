import { useCallback, useEffect, useRef, useState } from 'react';
import { conservarALaEspera } from '@/lib/student/sesion-portal';
import { supabasePortal } from '@/lib/db/supabase-portal';
import type { SociaSesion } from '@/lib/use-socia-session';
import { CacheSesion, claveSesion } from './sesion-cache';
import { pasoDelPortal } from '@/lib/student/doble-factor-portal';
import { CODIGO_SEGUNDO_PASO } from '@/lib/auth/doble-factor-reglas';
import { personaEnElDispositivo } from '@/lib/student/persona-dispositivo';
import { enMarcoSoloMirar } from '@/lib/student/solo-mirar';
import { credencialesPortal } from '@/lib/student/sesion-portal-app';
import { useReintentarSinConexion } from '@/lib/auth/usar-reintento-sin-conexion';

/** La sesión es buena pero le falta el segundo paso (lo dice `/api/public/session`). */
class SegundoPasoPendiente extends Error {}
/** El servidor ha dicho que esta cuenta no tiene ficha en el estudio (404), no que haya fallado. */
class SinFicha extends Error {}
/** La consulta del perfil no ha dado respuesta (red, 429, 5xx…): no dice nada sobre la sesión ni sobre la ficha. */
class Recuperando extends Error {}
/** El servidor rechaza la credencial y tampoco se puede renovar. */
class SinSesion extends Error {}

// Compartida por TODAS las instancias del hook (guardia + pantalla + …): una
// sola petición a /api/public/session por (estudio, usuario), no una por
// componente montado. Ver sesion-cache.ts.
const cacheSocia = new CacheSesion<SociaSesion | null>(30_000);

// Acaba de crearse su ficha (al reservar): todas las instancias montadas vuelven a preguntar.
// Comparten el vuelo forzado, así que es una sola petición.
const alCrearFicha = new Set<() => unknown>();
/** Quién ya gastó su renovación por un 401 en este episodio. De módulo: varias instancias no rotan el token cada una. */
const renovadas = new Set<string>();
export function avisarFichaCreada(): Promise<unknown> {
  return Promise.all([...alCrearFicha].map((f) => f()));
}

// La última sesión RESUELTA por estudio, para que un componente que se monta de
// nuevo (cambiar de pestaña en la app de la alumna) arranque ya resuelto en vez
// de pasar por `isLoading` —que en la guardia es un esqueleto a pantalla
// completa— mientras pregunta otra vez lo que ya sabía. Se vuelve a comprobar
// por detrás igual que siempre.
//
// ⚠️ Solo vale para la MISMA persona que tiene la sesión en el dispositivo
// (`personaEnElDispositivo`), y se vacía al cerrar sesión: una sesión recordada
// de otra alumna es el mismo error que ya cometió una caché «por estudio».
interface SesionRecordada { userId: string; socia: SociaSesion; email: string | null }
const recordadas = new Map<string, SesionRecordada>();

function sesionRecordada(baseUrl: string, slug: string): SesionRecordada | null {
  if (typeof window === 'undefined') return null;
  const r = recordadas.get(`${baseUrl}|${slug}`);
  return r && r.userId === personaEnElDispositivo() ? r : null;
}

// Versión mínima de `useSociaSession` (lib/use-socia-session.ts) para el
// bundle embebible: mismo bootstrap de sesión (JWT de supabasePortal →
// /api/public/session), pero SIN la llamada a `useStudio()` que tiene el
// original — esa llamada exige un <StudioProvider> ancestro y, más grave
// para un bundle compilado con esbuild fuera de Next, arrastra el import
// completo de lib/studio-context.tsx (God file con next/navigation y medio
// árbol de dependencias) al bundle final. El widget no necesita ese
// recargarPublico(): su propio hook (usar-datos-widget.ts) ya recarga solo.
//
// Este hook solo BOOTSTREA la sesión (lee lo que ya haya en supabasePortal,
// vía /api/public/session). Las ACCIONES de login/registro (Fase 2 del
// Booking Engine, docs/auth-widget-diseno.md) viven aparte, en
// lib/widget/usar-auth-widget.ts — separado a propósito: este hook es puro
// lectura/estado, ese otro es el que escribe (signInWithPassword,
// signInWithOtp, alta de socia).
// `baseUrl`: igual que en usar-datos-widget.ts — el bundle embebible corre en
// el DOM de la web del estudio, así que una ruta relativa a `/api/public/...`
// resolvería contra el origen del estudio, no el de Tentare.
export function useSesionWidget(slug: string, baseUrl = '') {
  // En el marco de «solo mirar» del alta nueva (la app de la alumna en el portal,
  // `baseUrl` vacío) no se usa ninguna sesión: se ve como una recién llegada y no
  // se resuelve nada que pueda escribir (lib/student/solo-mirar.ts).
  const [recordada] = useState(() => (baseUrl === '' && enMarcoSoloMirar() ? null : sesionRecordada(baseUrl, slug)));
  const [socia, setSocia] = useState<SociaSesion | null>(recordada?.socia ?? null);
  // Autenticada (JWT válido) pero SIN ficha de socia todavía en este estudio —
  // walk-in recién logueada por primera vez. Distinto de `socia === null` sin
  // más: el formulario de acceso necesita saber si toca pedir login o registro
  // (Fase 2, docs/auth-widget-diseno.md §1/§3).
  const [usuarioEmail, setUsuarioEmail] = useState<string | null>(recordada?.email ?? null);
  const [isLoading, setIsLoading] = useState(!recordada);
  // Tiene la verificación en dos pasos activada y esta sesión aún no la ha
  // pasado (lib/student/doble-factor-portal.ts). Las guardias la mandan a
  // `/acceso/dos-pasos`; el widget le pide ahí mismo el código de la app. Quien
  // no la tiene activada nunca lo ve en `true`, y no paga ninguna petición.
  const [segundoPaso, setSegundoPaso] = useState(false);
  // Solo con el 404 del servidor: un fallo de red o un 500 NO es «no eres alumna».
  const [sinFicha, setSinFicha] = useState(false);
  // Hay sesión guardada pero no se puede renovar ahora (sin red o fallo del servidor). NO es «no ha entrado».
  const [sinConexion, setSinConexion] = useState(false);
  // En un dispositivo compartido puede entrar otra persona sin recargar: lo de la anterior se olvida antes de esperar
  // al servidor, y una respuesta suya que llegue tarde no se escribe.
  const cuentaRef = useRef<string | null>(recordada?.userId ?? null);
  /** Sube cuando la cuenta que había se va o cambia: lo que quedara abierto de ella se cierra. */
  const [relevo, setRelevo] = useState(0);
  // Sube con cada cierre de sesión: lo que estuviera en vuelo ya no puede escribir nada.
  const generacionRef = useRef(0);

  const resolver = useCallback(async (forzar = false) => {
    const claveRecordada = `${baseUrl}|${slug}`;
    const soloMirar = baseUrl === '' && enMarcoSoloMirar();
    const generacion = generacionRef.current;
    const cerradaEntretanto = () => generacionRef.current !== generacion;
    const vaciar = () => {
      if (cuentaRef.current !== null) { cuentaRef.current = null; setRelevo(n => n + 1); }
      recordadas.delete(claveRecordada);
      cacheSocia.vaciar(); setSocia(null); setUsuarioEmail(null); setSegundoPaso(false); setSinFicha(false);
    };
    // Autenticación incierta: `isLoading` con `sinConexion` (nadie redirige). Solo se sigue enseñando lo que ya se
    // había confirmado de ESTA misma persona.
    const esperarIdentidad = () => {
      const quien = personaEnElDispositivo();
      const misma = quien !== null && cuentaRef.current === quien;
      setSinConexion(true);
      if (misma && recordadas.get(claveRecordada)?.userId === quien) { setIsLoading(false); return; }
      if (!misma) vaciar();
      setIsLoading(true);
    };
    // ⚠️ `getSession()` da null también cuando el token caducó y la renovación falló por la red: antes de tratarlo
    // como «fuera», se intenta recuperar. Si sigue sin poder, no se toca nada (ni se manda a entrar).
    if (!soloMirar && (await credencialesPortal.leer()).estado === 'recuperable') {
      setSinConexion(true);
      const r = await credencialesPortal.recuperar({});
      if (cerradaEntretanto()) return;
      if (!r.ok && r.motivo === 'sin-red' && personaEnElDispositivo() !== null) { esperarIdentidad(); return; }
    }
    setSinConexion(false);
    const { data: { session: sb }, error } = soloMirar ? { data: { session: null }, error: null } : await supabasePortal.auth.getSession();
    if (cerradaEntretanto()) return;
    // Sin red o con el servidor caído al renovar no hay sesión que usar, pero sigue guardada: no es un cierre.
    if (!sb?.access_token && conservarALaEspera(error, personaEnElDispositivo())) { esperarIdentidad(); return; }
    if (!sb?.access_token) { vaciar(); setIsLoading(false); return; }
    const token = sb.access_token;
    const cuenta = sb.user?.id ?? token;
    if (cuentaRef.current !== null && cuentaRef.current !== cuenta) {
      setRelevo(n => n + 1); setSocia(null); setUsuarioEmail(null); setSinFicha(false); setSegundoPaso(false); setIsLoading(true);
    }
    cuentaRef.current = cuenta;
    const atrasada = () => cerradaEntretanto() || cuentaRef.current !== cuenta;
    // El paso ANTES de dar la sesión por buena: así ninguna guardia llega a
    // pedir datos con una sesión a la que el servidor se los va a negar. Sin la
    // verificación activada esto no va a la red (ver `pasoDelPortal`).
    const paso = await pasoDelPortal(token, baseUrl === '');
    if (atrasada()) return;
    setUsuarioEmail(sb.user?.email ?? null);
    if (paso === 'dos-pasos') {
      recordadas.delete(claveRecordada);
      cacheSocia.vaciar(); setSocia(null); setSegundoPaso(true); setIsLoading(false); return;
    }
    setSegundoPaso(false);
    let incierto = false;
    try {
      const socia = await cacheSocia.obtener(claveSesion(baseUrl, slug, sb.user?.id ?? token), async () => {
        // ?slug= en la URL (además del body): el preflight CORS no puede leer
        // el body JSON, así que resuelve la lista blanca desde la query string.
        const res = await fetch(`${baseUrl}/api/public/session?slug=${encodeURIComponent(slug)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ slug }),
        }).catch(() => { throw new Recuperando(); });
        if (res.status === 401) {
          // Por si la sesión del dispositivo aún no sabía del factor (activado en
          // otro dispositivo): el servidor manda, y lo dice con su código.
          const r = await res.json().catch(() => null) as { codigo?: string } | null;
          if (r?.codigo === CODIGO_SEGUNDO_PASO) throw new SegundoPasoPendiente();
          // Un 401 que llega tarde (ya cerró sesión o entró otra persona) no toca la credencial de nadie.
          if (atrasada() || personaEnElDispositivo() !== cuenta) throw new Recuperando();
          if (!renovadas.has(cuenta)) {
            renovadas.add(cuenta);
            const renovada = await credencialesPortal.recuperar({ forzar: true });
            if (!renovada.ok) {
              renovadas.delete(cuenta);
              if (renovada.motivo === 'ninguna') throw new SinSesion();
            }
          }
        }
        if (res.status === 404) throw new SinFicha();
        // 429, 5xx u otra respuesta: no dice que no tenga ficha.
        if (!res.ok) throw new Recuperando();
        renovadas.delete(cuenta);
        return await res.json().catch(() => { throw new Recuperando(); }) as SociaSesion;
      }, Date.now(), forzar);
      if (atrasada()) return;
      if (socia && sb.user?.id) recordadas.set(claveRecordada, { userId: sb.user.id, socia, email: sb.user.email ?? null });
      else recordadas.delete(claveRecordada);
      setSocia(socia);
      setSinFicha(false);
    } catch (e) {
      if (atrasada()) return;
      if (e instanceof SinSesion) { incierto = true; vaciar(); setIsLoading(false); return; }
      if (e instanceof Recuperando) { incierto = true; esperarIdentidad(); return; }
      recordadas.delete(claveRecordada);
      setSocia(null);
      setSinFicha(e instanceof SinFicha);
      if (e instanceof SegundoPasoPendiente) { cacheSocia.vaciar(); setSegundoPaso(true); }
    } finally {
      if (!incierto && !atrasada()) setIsLoading(false);
    }
  }, [slug, baseUrl]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Se suscribe a onAuthStateChange de Supabase. Sistema externo.
    resolver();
    const { data: sub } = supabasePortal.auth.onAuthStateChange((event) => {
      // auth-js emite SIGNED_IN en CADA vuelta de pestaña, no solo al entrar:
      // no se fuerza. Otra persona tiene otra clave (userId) → falla la caché
      // sola; la misma persona la aprovecha. SIGNED_OUT vacía todo.
      if (event === 'SIGNED_OUT') { generacionRef.current += 1; renovadas.clear(); recordadas.clear(); cacheSocia.vaciar(); resolver(); }
      else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') resolver();
      // Acaba de escribir el código de la app: la sesión sube a `aal2` y emite
      // este evento, no SIGNED_IN. Lo que hubiera en caché era de antes.
      else if (event === 'MFA_CHALLENGE_VERIFIED') { cacheSocia.vaciar(); resolver(true); }
    });
    return () => sub.subscription.unsubscribe();
  }, [resolver]);

  useEffect(() => {
    const otra = () => resolver(true);
    alCrearFicha.add(otra);
    return () => { alCrearFicha.delete(otra); };
  }, [resolver]);

  useReintentarSinConexion(sinConexion, resolver);

  // `refrescar` (tras login/alta/firma): siempre al servidor.
  const refrescar = useCallback(() => resolver(true), [resolver]);
  return { socia, usuarioEmail, autenticado: !!usuarioEmail, isLoading, segundoPaso, sinFicha, sinConexion, refrescar, relevo };
}
