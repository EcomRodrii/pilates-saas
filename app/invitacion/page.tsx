'use client';

// Pantalla de invitación al equipo.
//
// Existe porque el correo llevaba un `/login` pelado: quien lo abría con otra
// sesión iniciada acababa en SU panel sin enterarse de que le habían invitado.
// Aquí se dice quién invita y a qué estudio, y al pulsar se GUARDA el token, que
// es lo que vincula la ficha (app/api/equipo/reclamar) — junto con el correo de
// la ficha: desde el 13-oct-2026 solo vale una cuenta con ese correo verificado
// (lib/equipo/reclamar-reglas.ts).
//
// Esta pantalla es el consentimiento: el token se guarda al PULSAR, no al abrir.
// Abrir la invitación no es aceptarla.

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { CLAVE_INVITACION, olvidarTokenInvitacion, recordarTokenInvitacion } from '@/lib/equipo/invitacion-pendiente';
import { ElegirEstudio } from '@/components/equipo/elegir-estudio';
import { EntrarConCodigo } from '@/components/auth/entrar-con-codigo';
import { dbReclamarAccesoEquipo } from '@/lib/supabase-data';
import { pasoDobleFactorDelPanel } from '@/lib/auth/doble-factor-cliente';
import { supabase } from '@/lib/db/supabase';

interface Invitacion {
  yaVinculada: boolean;
  nombre?: string;
  email?: string | null;
  estudio: string;
  rol?: string | null;
}

export default function PaginaInvitacion() {
  const { user, signOut } = useAuth();
  // El estudio al que acaba de unirse (o `?estudio=` al volver de /login).
  const [unido, setUnido] = useState<string | null>(null);
  const [rechazo, setRechazo] = useState<string | null>(null);
  const [inv, setInv] = useState<Invitacion | null>(null);
  const [error, setError] = useState<string | null>(null);
  // FE-07: protección contra el doble clic (ver `continuar`).
  const [yendo, setYendo] = useState(false);
  // Con el código ya enviado, su pantalla se queda aunque la sesión llegue antes de «verificado».
  const [conCodigo, setConCodigo] = useState(false);

  const cargar = useCallback(async () => {
    const params = new URLSearchParams(window.location.search);
    const estudio = params.get('estudio');
    if (estudio) { setUnido(estudio); return; }
    const token = params.get('token');
    if (!token) { setError('Falta el enlace de invitación.'); return; }
    try {
      const res = await fetch(`/api/public/invitacion?token=${encodeURIComponent(token)}`);
      const cuerpo = await res.json();
      if (!res.ok) { setError(cuerpo.error ?? 'No hemos podido abrir la invitación.'); return; }
      setInv(cuerpo as Invitacion);
    } catch {
      setError('No hemos podido abrir la invitación. Inténtalo en unos segundos.');
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void cargar(); }, [cargar]);

  async function continuar(yaTieneCuenta = false) {
    // ⚠️ Auditoría 2026-09-23 (FE-07): estos dos botones eran los ÚNICOS de todo
    // el flujo de auth sin protección contra el doble envío (/login usa
    // `disabled={submitting}`, /crear-estudio `disabled={enviando}`,
    // /clave-nueva `disabled={guardando}`, y todo el portal `<Button loading>`).
    // Dos clics rápidos lanzaban dos `signOut()` concurrentes antes de navegar.
    if (yendo) return;
    setYendo(true);
    // Si hay otra sesión abierta (el caso que rompía el flujo), se cierra antes
    // de mandar al alta: si no, el login rebota al panel de esa otra persona.
    if (user) await signOut();
    // El alta ocurre en otra pantalla, y sin esto el token se pierde al salir.
    const tokenPulsado = new URLSearchParams(window.location.search).get('token');
    if (tokenPulsado) recordarTokenInvitacion(tokenPulsado);
    // El token viaja TAMBIÉN por la URL, no solo en sessionStorage (que se
    // acaba de guardar). Detectado en producción: una
    // propietaria invitó a alguien como PROPIETARIO, el alta y el código OTP
    // fueron perfectos, pero la cuenta acabó sin vincular a ningún estudio
    // (recayó en el enrutado de Tentare Network) — sessionStorage se había
    // vaciado en el salto de esta pantalla a /login, sin dejar rastro de la
    // causa exacta (partición de almacenamiento del navegador, un cliente de
    // correo reescribiendo el enlace...). Pasarlo también por la URL (mismo
    // origen, sin el problema de "emailRedirectTo debe coincidir con las
    // redirect URLs permitidas" que sí aplica al enlace del CORREO — ver
    // lib/equipo/invitacion-pendiente.ts) le da una segunda vía que no
    // depende de que ese storage sobreviva el salto.
    //
    // Sin `alta=1` si ya tiene cuenta: /login abre en «Iniciar sesión» y, al
    // entrar, reclama con el mismo token. Antes solo había «Crear mi cuenta» y
    // quien ya tenía cuenta chocaba con «ya existe una cuenta con ese email».
    const token = new URLSearchParams(window.location.search).get('token');
    // ⚠️ FE-06: aquí iba `?destino=/dashboard`, y /login lo DESCARTA — su lista
    // blanca de destinos solo acepta `/interno*` y `/oauth/authorize*`, a
    // propósito, para no convertir el login en un redirector abierto. El
    // parámetro no hacía nada salvo sugerir un contrato que no existe: quien
    // decide a dónde va esta cuenta es /api/auth/destino-post-login.
    const destino = `/login?${yaTieneCuenta ? '' : 'alta=1'}${token ? `${yaTieneCuenta ? '' : '&'}token=${encodeURIComponent(token)}` : ''}`;
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- recarga dura a propósito: /login arranca desde cero, sin el estado de esta pantalla.
    window.location.href = destino;
  }

  // El enlace deja de estar pendiente: si se quedara guardado, cada entrada en esta
  // pestaña volvería a intentar unirse con él.
  async function olvidarEnlace() {
    olvidarTokenInvitacion();
    if (user?.user_metadata?.[CLAVE_INVITACION]) await supabase.auth.updateUser({ data: { [CLAVE_INVITACION]: null } }).catch(() => undefined);
  }

  // Seguir con lo suyo sin aceptar. El enlace del correo sigue valiendo.
  async function irAMiPanel() {
    if (yendo) return;
    setYendo(true);
    await olvidarEnlace();
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- recarga dura a propósito: el estado del panel tiene que rehacerse.
    window.location.assign('/dashboard');
  }

  // Aceptar con la cuenta que ya está abierta: sin cerrar sesión para volver a
  // entrar en la misma. El correo lo comprueba el servidor.
  /** Antes del código: la cuenta de este correo queda sin ninguna contraseña que no sea suya. */
  async function prepararAcceso(): Promise<string | null> {
    const token = new URLSearchParams(window.location.search).get('token');
    const res = await fetch('/api/equipo/preparar-acceso', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
    }).catch(() => null);
    if (res?.ok) return null;
    const d = await res?.json().catch(() => null) as { error?: string } | null | undefined;
    return d?.error ?? 'No hemos podido preparar tu acceso. Inténtalo de nuevo en unos segundos.';
  }

  async function aceptar() {
    const token = new URLSearchParams(window.location.search).get('token');
    if (!token || yendo) return;
    setYendo(true); setRechazo(null);
    // La sesión se lee aquí: tras escribir el código, este render aún no la tiene.
    const { data: { session: actual } } = await supabase.auth.getSession();
    if (!actual) { setYendo(false); setConCodigo(false); return; }
    let r = await dbReclamarAccesoEquipo(token);
    if (!r.vinculadas && !r.yaEra && !r.rechazo) {
      const paso = await pasoDobleFactorDelPanel(actual.access_token);
      // Navegador recordado: la sesión acaba de contar como verificada, así que ahora sí.
      if (paso === 'recargar') r = await dbReclamarAccesoEquipo(token);
      else if (paso !== 'ok') {
        const volver = encodeURIComponent(`/invitacion?token=${encodeURIComponent(token)}`);
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- recarga dura a propósito: el estado del panel tiene que rehacerse.
        window.location.assign(`/verificar-acceso?${paso === 'activar' ? 'activar=1&' : ''}volver=${volver}`);
        return;
      }
    }
    // Aceptada, o un «no» definitivo: en los dos casos ya no hay nada pendiente (igual que en /login).
    if (r.vinculadas > 0 || r.yaEra || r.rechazo) await olvidarEnlace();
    if (r.vinculadas > 0 || r.yaEra) {
      if (r.estudioId) { window.history.replaceState(null, '', `/invitacion?estudio=${encodeURIComponent(r.estudioId)}`); setUnido(r.estudioId); }
      else {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- recarga dura a propósito: el estado del panel tiene que rehacerse.
        window.location.assign('/dashboard');
      }
      return;
    }
    setRechazo(r.rechazo ?? 'No hemos podido activar tu acceso. Inténtalo de nuevo en unos segundos.');
    setYendo(false);
    setConCodigo(false);
  }

  const botonMiPanel = user && (
    <button
      type="button" onClick={() => void irAMiPanel()} disabled={yendo} data-testid="invitacion-mi-panel"
      className="text-[13px] font-semibold text-muted-foreground underline underline-offset-2 hover:text-foreground disabled:opacity-60"
    >
      Ahora no, ir a mi panel
    </button>
  );
  const caja = 'w-full max-w-sm rounded-2xl border border-border bg-card px-6 py-7 text-center flex flex-col gap-3';

  if (unido) return <ElegirEstudio estudioInvitado={unido} />;

  if (error) {
    return (
      <main className="min-h-dvh grid place-items-center px-6">
        <div className={caja}>
          <h1 className="text-[17px] font-bold text-foreground">Invitación no disponible</h1>
          <p className="text-[13.5px] text-muted-foreground">{error}</p>
          <p className="text-[12.5px] text-muted-foreground">Pídele a tu estudio que te la envíe de nuevo.</p>
          {!user && (
            <a href="/login" className="text-[13px] font-semibold text-foreground underline underline-offset-2">
              ¿Ya activaste tu acceso? Entrar
            </a>
          )}
          {botonMiPanel}
        </div>
      </main>
    );
  }

  if (!inv) {
    return (
      <main className="min-h-dvh grid place-items-center px-6">
        <p className="text-[13.5px] text-muted-foreground">Abriendo tu invitación…</p>
      </main>
    );
  }

  // Instructor: entra en el panel con su correo y un código, sin contraseña y sin elegir
  // nada. El estudio y el rol salen de la invitación firmada y de su ficha; quién puede
  // unirse lo decide el servidor (lib/equipo/reclamar-reglas.ts).
  if (inv.rol === 'INSTRUCTOR') {
    return (
      <main className="min-h-dvh grid place-items-center px-6">
        <div className={caja} data-testid="invitacion-instructor">
          <p className="text-[12px] font-bold uppercase tracking-wide text-brand-medio">Invitación</p>
          <h1 className="text-[19px] font-bold text-foreground leading-tight">
            {inv.yaVinculada ? `Tu acceso a ${inv.estudio} ya está activo` : `${inv.nombre}, te han dado de alta en ${inv.estudio}`}
          </h1>
          <p className="text-[13.5px] text-muted-foreground">
            Entra con {inv.email ? <strong className="text-foreground break-all">{inv.email}</strong> : 'tu correo'} y un código que te mandamos. No hace falta contraseña.
          </p>
          {rechazo && <p role="alert" data-testid="invitacion-no-aceptada" className="text-[12.5px] text-destructive">{rechazo}</p>}
          {user && !conCodigo ? (
            <>
              <button
                type="button" onClick={() => void aceptar()} disabled={yendo} data-testid="invitacion-aceptar"
                className="mt-1 px-4 py-2.5 rounded-xl bg-brand text-brand-foreground text-[13.5px] font-bold break-all disabled:opacity-60"
              >
                Entrar con {user.email}
              </button>
              <button
                type="button" onClick={() => void signOut()} disabled={yendo} data-testid="invitacion-otro-correo"
                className="px-4 py-2.5 rounded-xl border border-border text-[13.5px] font-semibold text-foreground hover:bg-muted disabled:opacity-60"
              >
                Usar otro correo
              </button>
              {botonMiPanel}
            </>
          ) : (
            <>
              <EntrarConCodigo
                crearCuenta={!inv.yaVinculada}
                correoEsperado={inv.email}
                antesDeEnviar={prepararAcceso}
                onCodigoEnviado={() => { setRechazo(null); setConCodigo(true); }}
                onEntrado={() => void aceptar()}
              />
              <button
                type="button" onClick={() => void continuar(true)} disabled={yendo} data-testid="invitacion-ya-tengo-cuenta"
                className="text-[13px] font-semibold text-muted-foreground underline underline-offset-2 hover:text-foreground disabled:opacity-60"
              >
                Entrar con contraseña, Google o Apple
              </button>
            </>
          )}
        </div>
      </main>
    );
  }

  if (inv.yaVinculada) {
    return (
      <main className="min-h-dvh grid place-items-center px-6">
        <div className={caja}>
          <h1 className="text-[17px] font-bold text-foreground">Ya tienes cuenta</h1>
          <p className="text-[13.5px] text-muted-foreground">
            Tu cuenta de <strong className="text-foreground">{inv.estudio}</strong> ya está activa. Entra normalmente.
          </p>
          {rechazo && <p role="alert" data-testid="invitacion-no-aceptada" className="text-[12.5px] text-destructive">{rechazo}</p>}
          {/* Con el enlace, no a secas: quien tiene además otro estudio acabaría en ese sin que nada lo dijera. */}
          {user && (
            <button
              type="button" onClick={() => void aceptar()} disabled={yendo} data-testid="invitacion-entrar"
              className="mt-1 px-4 py-2.5 rounded-xl bg-brand text-brand-foreground text-[13.5px] font-bold break-all disabled:opacity-60"
            >
              Entrar con {user.email}
            </button>
          )}
          <button
            type="button" onClick={() => void continuar(true)} disabled={yendo} data-testid="invitacion-ya-tengo-cuenta"
            className={user
              ? 'px-4 py-2.5 rounded-xl border border-border text-[13.5px] font-semibold text-foreground hover:bg-muted disabled:opacity-60'
              : 'mt-1 px-4 py-2.5 rounded-xl bg-brand text-brand-foreground text-[13.5px] font-bold disabled:opacity-60'}
          >
            {user ? 'Entrar con otra cuenta' : 'Iniciar sesión'}
          </button>
          {botonMiPanel}
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-dvh grid place-items-center px-6">
      <div className={caja}>
        <p className="text-[12px] font-bold uppercase tracking-wide text-brand-medio">Invitación</p>
        <h1 className="text-[19px] font-bold text-foreground leading-tight">
          {inv.nombre}, te han dado de alta en {inv.estudio}
        </h1>
        <p className="text-[13.5px] text-muted-foreground">
          Crea tu contraseña y tendrás acceso a tu horario, tus clases y los avisos del estudio.
        </p>

        {inv.email && (
          <div className="rounded-xl bg-accent px-3.5 py-2.5 text-left">
            <p className="text-[11.5px] text-muted-foreground">Tu estudio te tiene apuntada como:</p>
            <p className="text-[13.5px] font-bold text-foreground break-all">{inv.email}</p>
            {/* Desde el 13-oct-2026 el enlace solo vale con el correo de la
                ficha (lib/equipo/reclamar-reglas.ts). El correo llega tapado de
                la ruta pública; a quien es suyo le basta para reconocerlo. */}
            <p className="text-[11.5px] text-muted-foreground mt-1">
              Entra o crea tu cuenta con este correo. Si quieres usar otro, pídele a tu estudio que lo cambie en tu ficha y te reenvíe la invitación.
            </p>
          </div>
        )}

        {rechazo && <p role="alert" data-testid="invitacion-no-aceptada" className="text-[12.5px] text-destructive">{rechazo}</p>}

        {user && (
          <>
            <button
              type="button" onClick={() => void aceptar()} disabled={yendo} data-testid="invitacion-aceptar"
              className="mt-1 px-4 py-2.5 rounded-xl bg-brand text-brand-foreground text-[13.5px] font-bold break-all disabled:opacity-60"
            >
              Aceptar con {user.email}
            </button>
            <p className="text-[12.5px] text-muted-foreground">
              ¿No es ese el correo de la invitación? Al crear otra cuenta o iniciar sesión se cierra esta.
            </p>
          </>
        )}

        <button
          type="button" onClick={() => void continuar()} disabled={yendo}
          className={user
            ? 'px-4 py-2.5 rounded-xl border border-border text-[13.5px] font-semibold text-foreground hover:bg-muted disabled:opacity-60'
            : 'mt-1 px-4 py-2.5 rounded-xl bg-brand text-brand-foreground text-[13.5px] font-bold disabled:opacity-60'}
        >
          {user ? 'Cerrar sesión y crear mi cuenta' : 'Crear mi cuenta'}
        </button>
        <button
          type="button" onClick={() => void continuar(true)} data-testid="invitacion-ya-tengo-cuenta" disabled={yendo}
          className="px-4 py-2.5 rounded-xl border border-border text-[13.5px] font-semibold text-foreground hover:bg-muted disabled:opacity-60"
        >
          Ya tengo cuenta: iniciar sesión
        </button>
        {botonMiPanel}
      </div>
    </main>
  );
}
