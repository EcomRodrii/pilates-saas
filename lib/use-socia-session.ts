'use client';

import { referidorUtilizable } from '@/lib/student/referido';
import { useState, useEffect, useRef, useCallback } from 'react';
import { captchaGastado } from './auth/captcha-usado.ts';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { useStudio } from '@/lib/studio-context';
import { mensajeSeguro } from '@/lib/errores';
import { alEntrarEnClientes, soltarPushDeLaCuenta } from '@/lib/student/push';
import { esFalloTransitorioDeRefresh } from './recuperar-sesion.ts';
import { alCambiarDeCuenta, cuentaPrevista, fijarCuentaPrevista } from './student/cuenta-prevista.ts';
import { senalConLimite } from './senal-con-limite.ts';
import { sessionIdWidget } from './reservar/eventos.ts';
import { origenDeVisita } from './reservar/origen-sesion.ts';
import { ESCRITURA_EN_VISTA_PREVIA, enVistaPreviaDelPanel } from './reservar/vista-previa-sin-escrituras.ts';
import { enMarcoPreviewReservas } from './reservar/auth-preview.ts';
import { pasoDelPortal } from '@/lib/student/doble-factor-portal';
import { CODIGO_SEGUNDO_PASO } from '@/lib/auth/doble-factor-reglas';

/** `storageKey` de `supabasePortal`: su evento `storage` dice que otra pestaña ha cambiado la sesión. */
const CLAVE_SESION_PORTAL = 'sb-portal-auth';

/** 429 (demasiadas peticiones) y 409 (otra pestaña renovó a la vez) son 4xx, pero la sesión sigue viva. */
function noSeSabe(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return status === 429 || status === 409 || esFalloTransitorioDeRefresh(error);
}

export interface SociaSesion {
  socioId: string;
  nombre: string;
  email: string;
  /**
   * Su foto de perfil, para la cabecera de la app. Opcional porque este mismo
   * tipo lo consume el bundle embebible, que no la pinta — y porque una socia
   * puede no haber subido ninguna, y entonces se ven sus iniciales.
   */
  fotoUrl?: string | null;
}

// Sesión de socia para páginas públicas SIN el provider del portal (p. ej.
// /reservar). Usa el mismo cliente Supabase del portal (magic link) y resuelve
// la socia vía /api/public/session con el JWT verificado. Expone además
// `usuarioEmail`: autenticada aunque todavía NO sea socia del estudio (walk-in
// que se registrará al reservar).
export function useSociaSession(slug: string) {
  const [socia, setSocia] = useState<SociaSesion | null>(null);
  const [usuarioEmail, setUsuarioEmail] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  // Tiene la verificación en dos pasos activada y esta sesión aún no la ha
  // pasado: la página la manda a la pantalla del código de la app del estudio
  // (misma sesión: `/reservar` y la app comparten `supabasePortal`).
  const [segundoPaso, setSegundoPaso] = useState(false);
  // Hay sesión, pero no se ha podido preguntar de quién es (sin red, 5xx).
  const [errorSesion, setErrorSesion] = useState(false);

  // El ref se actualiza en un efecto, no en el cuerpo del render: escribir un
  // ref mientras se renderiza rompe si React descarta ese render. El
  // `useRef(...)` ya deja puesto el primer valor, y solo se lee dentro de
  // callbacks asíncronos posteriores al montaje.
  const { recargarPublico, olvidarSociaPublica } = useStudio();
  const recargarRef = useRef(recargarPublico);
  const olvidarRef = useRef(olvidarSociaPublica);
  useEffect(() => { recargarRef.current = recargarPublico; olvidarRef.current = olvidarSociaPublica; }, [recargarPublico, olvidarSociaPublica]);

  // Dos resoluciones pueden cruzarse (entrar mientras se renueva la sesión,
  // cambiar de cuenta en otra pestaña): solo escribe la última que empezó.
  const turnoRef = useRef(0);
  /** La cuenta de la que ya contestó el servidor, con ficha o sin ella. */
  const conocidaRef = useRef<string | null>(null);
  /** La última cuenta con sesión, haya contestado o no: de ella pueden ser los datos ya cargados. */
  const vistaRef = useRef<string | null>(null);

  /** Ya no hay sesión: fuera lo de quien estaba, sin volver a mirar el almacén. */
  const salir = useCallback(() => {
    turnoRef.current += 1; conocidaRef.current = null;
    if (vistaRef.current !== null) { vistaRef.current = null; olvidarRef.current(); }
    setSocia(null); setUsuarioEmail(null); setSegundoPaso(false); setErrorSesion(false); setIsLoading(false);
    try { localStorage.removeItem('ps_portal_socia'); } catch { /* ignore */ }
  }, []);

  const resolver = useCallback(async () => {
    const turno = ++turnoRef.current;
    const atrasada = () => turno !== turnoRef.current;
    // `usuarioEmail` es lo que hace `autenticado`: va SIEMPRE junto a `socia`,
    // nunca antes. «Ha entrado» sin saber aún si tiene ficha se leía como «es
    // nueva», y a una alumna del estudio se le pedía el nombre al reservar.
    const fijar = (correo: string | null, ficha: SociaSesion | null, extra?: { segundoPaso?: boolean; error?: boolean }) => {
      setUsuarioEmail(correo); setSocia(ficha);
      setSegundoPaso(extra?.segundoPaso === true); setErrorSesion(extra?.error === true);
      setIsLoading(false);
      if (!ficha) { try { localStorage.removeItem('ps_portal_socia'); } catch { /* ignore */ } }
      if (ficha) recargarRef.current?.();
    };

    // Vista previa de «Reservas» del panel: no se usa ninguna sesión de cliente, aunque la haya en este
    // navegador. Resolverla puede vincular una ficha (`/api/public/session`) y da de alta avisos: escrituras de verdad.
    if (enMarcoPreviewReservas()) {
      setUsuarioEmail(null); setSocia(null); setIsLoading(false);
      return;
    }

    const leida = await supabasePortal.auth.getSession().catch((error: unknown) => ({ data: { session: null }, error }));
    if (atrasada()) return;
    const sb = leida.data.session;
    if (!sb?.access_token) {
      // Sin poder renovarla por la red tampoco se sabe si ha entrado.
      const error = noSeSabe(leida.error);
      conocidaRef.current = null;
      if (!error && vistaRef.current !== null) { vistaRef.current = null; olvidarRef.current(); }
      fijar(null, null, { error });
      return;
    }
    const cuenta = sb.user?.id ?? sb.access_token;
    const correo = sb.user?.email ?? null;
    // Otra cuenta: lo de la anterior no se enseña ni un momento con la sesión nueva.
    // La cuenta prevista NO se suelta aquí: hasta que esta página se desmonte, lo que le quedara por mandar es de la anterior.
    if (vistaRef.current !== null && vistaRef.current !== cuenta) olvidarRef.current();
    vistaRef.current = cuenta;
    // Y mientras no se sepa quién es, `isLoading`: quien decide un paso, espera.
    if (conocidaRef.current !== cuenta) { conocidaRef.current = null; setUsuarioEmail(null); setSocia(null); setIsLoading(true); }

    // Antes de dar la sesión por buena (sin la verificación activada, no va a la red).
    const paso = await pasoDelPortal(sb.access_token);
    // Quien entra por aquí no hereda los avisos de otra persona en este navegador.
    void alEntrarEnClientes().catch(() => {});
    if (atrasada()) return;
    if (paso === 'dos-pasos') { fijar(correo, null, { segundoPaso: true }); return; }
    try {
      const res = await fetch('/api/public/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sb.access_token}` },
        body: JSON.stringify({ slug }),
        // Una red que no contesta acaba en el mismo aviso que un 5xx, no en «Comprobando…» para siempre.
        signal: senalConLimite(15_000),
      });
      if (res.ok) {
        const data = await res.json() as SociaSesion;
        if (atrasada()) return;
        conocidaRef.current = cuenta;
        // Lo que salga de esta pantalla es de esta cuenta, y el servidor lo comprueba.
        fijarCuentaPrevista(sb.user?.id ?? null);
        fijar(correo, data);
        try { localStorage.setItem('ps_portal_socia', JSON.stringify(data)); } catch { /* ignore */ }
        return;
      }
      if (res.status === 401) {
        const r = await res.json().catch(() => null) as { codigo?: string } | null;
        if (atrasada()) return;
        if (r?.codigo === CODIGO_SEGUNDO_PASO) { fijar(correo, null, { segundoPaso: true }); return; }
        // Sin ese código el 401 dice dos cosas distintas: que la sesión ha muerto, o
        // que el servidor no ha podido preguntar por ella (`usuarioConToken`). Se
        // pregunta: conservar a quien ya había salido dejaba su nombre a la vista.
        const { data, error } = await Promise.race([
          supabasePortal.auth.getUser(),
          new Promise<never>((_, falla) => { setTimeout(() => falla(new Error('GoTrue no contesta')), 10_000); }),
        ]);
        if (atrasada()) return;
        const muerta = !!error && !noSeSabe(error);
        const esDeOtra = !!data.user && data.user.id !== sb.user?.id;
        if (muerta || esDeOtra) {
          // Si ya se enseñaba a alguien, la página empieza de cero. Si no, no hay a
          // quién quitar: remontarla otra vez volvería a preguntar lo mismo, en bucle.
          if (conocidaRef.current !== null || cuentaPrevista() !== null) salir();
          else { vistaRef.current = null; fijar(null, null, { error: esDeOtra }); }
          return;
        }
      }
      if (res.status === 404) {
        if (atrasada()) return;
        // Autenticada pero aún no es socia de este estudio (walk-in).
        conocidaRef.current = cuenta;
        fijarCuentaPrevista(sb.user?.id ?? null);
        fijar(correo, null);
        return;
      }
      throw new Error(`public/session ${res.status}`);
    } catch {
      if (atrasada()) return;
      // Sin red o con un fallo del servidor NO se sabe si tiene ficha: ni se la
      // toma por nueva, ni se olvida lo que ya se sabía de esta misma cuenta.
      if (conocidaRef.current === cuenta) { setIsLoading(false); return; }
      fijar(null, null, { error: true });
    }
  }, [slug, salir]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Se suscribe a onAuthStateChange de Supabase. Sistema externo.
    resolver();
    const { data: sub } = supabasePortal.auth.onAuthStateChange((event) => {
      // El aviso de otra pestaña puede llegar unos ms ANTES de que aquí se vea el
      // almacén ya borrado: releerlo devolvía la sesión que acababa de cerrarse.
      if (event === 'SIGNED_OUT' && vistaRef.current !== null) { salir(); return; }
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'TOKEN_REFRESHED' || event === 'MFA_CHALLENGE_VERIFIED') resolver();
    });
    // Y esta es la señal que no se adelanta: el almacén ya ha cambiado. Solo si es otra persona (renovar el token también escribe).
    const alCambiarAlmacen = (e: StorageEvent) => {
      if (e.key !== null && e.key !== CLAVE_SESION_PORTAL) return;
      let ahora: string | null = null;
      try { ahora = (JSON.parse(e.newValue ?? 'null') as { user?: { id?: string } } | null)?.user?.id ?? null; } catch { /* ilegible: se vuelve a mirar */ }
      if (ahora === null || ahora !== vistaRef.current) resolver();
    };
    window.addEventListener('storage', alCambiarAlmacen);
    // Volver con Atrás (p. ej. desde el pago) puede devolver la página congelada, sin avisar de que la sesión cambió.
    const alVolver = (e: PageTransitionEvent) => { if (e.persisted) resolver(); };
    window.addEventListener('pageshow', alVolver);
    const dejarDeEscuchar = alCambiarDeCuenta(() => { resolver(); });
    return () => {
      turnoRef.current += 1;
      sub.subscription.unsubscribe();
      window.removeEventListener('pageshow', alVolver);
      window.removeEventListener('storage', alCambiarAlmacen);
      dejarDeEscuchar();
      fijarCuentaPrevista(null);
    };
  }, [resolver, salir]);

  // `sesionId` opcional: si la socia venía de pulsar "Reservar" en una clase
  // concreta, lo propagamos al enlace mágico (?sesion=…) para aterrizar directa
  // en la confirmación de ESA clase al volver del correo, sin re-buscarla.
  // Sin `sesionId` (acceso genérico, botón "Acceder" de la cabecera) se
  // propaga `?acceso=1` en su lugar — sin ESTO, volver del correo dejaba a la
  // socia en la página sin ninguna señal de si había entrado o no: tenía que
  // pulsar "Acceder" otra vez para que el modal reaccionara.
  const enviarEnlace = useCallback(async (email: string, sesionId?: string, captchaToken?: string): Promise<{ ok: true } | { error: string }> => {
    // La vista previa del panel no manda correos ni crea cuentas
    // (lib/reservar/vista-previa-sin-escrituras.ts).
    if (enVistaPreviaDelPanel()) return { error: ESCRITURA_EN_VISTA_PREVIA };
    // La «clase de prueba» (`?prueba=1`) sigue siéndolo al volver del correo:
    // sin esto aterrizaría en el horario normal, sin la oferta.
    const params = new URLSearchParams(window.location.search);
    const prueba = params.get('prueba') === '1' ? '&prueba=1' : '';
    // Quien la invita a ESTA clase (P04) viaja también: abriendo el correo en otra pestaña, lo guardado no está.
    const invitaUrl = params.get('invita');
    const invita = referidorUtilizable(invitaUrl, null) ? `&invita=${encodeURIComponent((invitaUrl as string).trim())}` : '';
    // El origen de la visita (Crecimiento F1) también: solo vive en memoria
    // (lib/reservar/origen-sesion.ts), así que la única forma de que el alta
    // al volver sepa por dónde llegó es que vaya en la URL, ya normalizado.
    const origenVisita = origenDeVisita(slug, params);
    const origen = origenVisita ? `&ref=${encodeURIComponent(origenVisita)}` : '';
    const base = `${sesionId ? `?sesion=${encodeURIComponent(sesionId)}` : '?acceso=1'}${prueba}${invita}${origen}`;
    // Fase 8 (CRO): propaga el sessionId ANÓNIMO (sessionStorage, no
    // identidad de socia — eventos.ts) al enlace mágico para poder medir
    // lead_completed al volver: es la única forma de emparejar "pidió el
    // enlace" con "lo abrió" cuando ambos ocurren en pestañas/sesiones de
    // navegador distintas (ver docs/cro-analytics-widget-diseno.md §1.1).
    const wsid = sessionIdWidget();
    const query = wsid ? `${base}&wsid=${encodeURIComponent(wsid)}` : base;
    const { error } = await supabasePortal.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: `${window.location.origin}/reservar/${slug}${query}`, captchaToken },
    });
    if (captchaToken) captchaGastado();
    // Mismo filtro que lib/portal-auth.tsx: Supabase a veces devuelve un
    // `message` que no es texto para una persona (p. ej. un "{}" en crudo
    // cuando el token de captcha ha caducado entre verificarlo y enviar).
    return error ? { error: mensajeSeguro(error.message, 'No se ha podido enviar el enlace. Inténtalo de nuevo en unos segundos.') } : { ok: true };
  }, [slug]);

  // Login del día a día, sin depender de un viaje de email + almacenamiento de
  // tercero entre pestañas (frágil dentro de un <iframe> embebido en la web
  // del estudio — Safari/Chrome recortan cada vez más ese acceso). Mismo
  // patrón que lib/portal-auth.tsx (`loginConPassword`), mismo cliente
  // Supabase — la socia solo llega aquí tras haber creado su contraseña
  // (ver `establecerPassword` más abajo).
  const loginConPassword = useCallback(async (email: string, password: string, captchaToken?: string): Promise<{ ok: true } | { error: string }> => {
    const { error } = await supabasePortal.auth.signInWithPassword({ email: email.trim(), password, options: { captchaToken } });
    if (captchaToken) captchaGastado();
    if (!error) return { ok: true };
    const msg = error.message.toLowerCase();
    if (msg.includes('invalid login credentials')) return { error: 'Email o contraseña incorrectos.' };
    if (msg.includes('rate limit') || msg.includes('too many')) return { error: 'Demasiados intentos. Espera un minuto y vuelve a intentarlo.' };
    return { error: mensajeSeguro(error.message, 'No se ha podido iniciar sesión. Inténtalo de nuevo en unos segundos.') };
  }, []);

  // Requiere una sesión de Supabase ya autenticada (por el magic link de
  // `enviarEnlace`, que ya probó que controla ese email) — esto solo fija la
  // contraseña sobre esa sesión, no es una prueba de identidad en sí misma.
  // Copia literal del mismo método en lib/portal-auth.tsx.
  const establecerPassword = useCallback(async (password: string): Promise<{ ok: true } | { error: string }> => {
    const { error } = await supabasePortal.auth.updateUser({ password });
    return error ? { error: mensajeSeguro(error.message, 'No se ha podido guardar la contraseña. Inténtalo de nuevo en unos segundos.') } : { ok: true };
  }, []);

  const logout = useCallback(async () => {
    await soltarPushDeLaCuenta().catch(() => undefined);
    await supabasePortal.auth.signOut({ scope: 'local' });
    salir();
  }, [salir]);

  return { socia, usuarioEmail, autenticado: !!usuarioEmail, isLoading, errorSesion, segundoPaso, enviarEnlace, loginConPassword, establecerPassword, logout, refrescar: resolver };
}
