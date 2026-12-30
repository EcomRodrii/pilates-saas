'use client';

// El marco de Tentare Manager: decide si se puede entrar, con qué sede y qué rol, y pinta la barra de abajo.
//
// Entrar no tiene pantalla propia: es el login del panel (`/login?destino=/manager/...`) y su segundo paso
// (`/verificar-acceso?volver=...`), con dispositivos recordados incluidos. Manager vive en admin.tentare.app,
// donde vive esa sesión (`lib/auth/admin-host.ts`).
//
// Quien ya entró en este dispositivo abre al momento, con su última sesión guardada, y el servidor la confirma por detrás:
// si le falta el segundo paso, ha perdido el acceso o es otra la sede, se atiende entonces. Nada de esto da permiso: cada
// ruta del servidor lo mira por su cuenta. Sin red se queda así, y cada pantalla dice que puede no estar al día.

import { soltarEntrada } from '@/lib/alta/entrada-panel';
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { supabase } from '@/lib/db/supabase';
import { pasoDobleFactorDelPanel } from '@/lib/auth/doble-factor-cliente';
import { useReintentarSinConexion } from '@/lib/auth/usar-reintento-sin-conexion';
import { useAppManager } from '@/components/app-manager/RaizAppManager';
import { callarSinSesion } from '@/lib/app-manager/avisos';
import { callarDispositivo, reanudarAvisos } from '@/lib/gestion/avisos-dispositivo';
import { dudarDeLaSesion, leerSesionGestion, leerSesionGuardada, resolverDuda, sesionEnDuda, type SesionGestion } from '@/lib/gestion/cliente';
import { claveCache, usuarioDeLaSesion, guardarCache, leerCache, vaciarCache } from '@/lib/gestion/cache-lectura';
import { enTelefono, esPantallaCompleta, pantallaEnMovil } from '@/lib/gestion/direcciones';
import { EsqueletoMovil } from '@/components/movil/esqueleto';
import { useRutaDeManager } from '@/lib/gestion/ruta-pintada';
import { esRutaDeManager, INICIO_MANAGER } from '@/lib/gestion/rutas';
import { PUESTA_EN_MARCHA } from '@/lib/gestion/alta-en-panel';
import { esAppManager } from '@/lib/app-manager/reglas';
import { CLAVE_KIOSCO, leerMarca } from '@/lib/gestion/kiosco-reglas';
import { CLAVE_CAMBIO_GLOBAL } from '@/lib/cambio-de-sede';
import { estiloBarraDeEstado } from '@/lib/nativo/puente';
import { tintaBarraDeEstado } from '@/lib/nativo/barra-de-estado';
import { useEscalaTexto } from '@/components/nativo/use-escala-texto';
import { hayMarcaPanelCompleto, usePanelCompleto } from '@/lib/gestion/panel-completo';
import { useInterruptorConEspera } from '@/lib/estudio/interruptores-cliente';
import { BarraDelEquipo } from './BarraDelEquipo';
import { direccion } from './enlace';
import { AJUSTES_MANAGER, MENU_MANAGER } from './pestanas';
import { Contexto, type ContextoManager } from './contexto';
import { EstudioCerrado } from './EstudioCerrado';
import { HojaAcciones } from './hojas';
import { Kiosco } from './Kiosco';
import { useBloqueo } from './use-bloqueo';
import { useKiosco } from './use-kiosco';
import { useCifrasOcultas } from '@/lib/cifras-ocultas';
import { useAroDeTeclado } from './usos';

type Arranque =
  | { tipo: 'mirando' }
  /** `porComprobar`: es la última sesión guardada y el servidor aún no ha dicho si sigue valiendo. */
  | { tipo: 'listo'; sesion: SesionGestion; sinRed: boolean; porComprobar?: boolean; haFallado?: boolean }
  | { tipo: 'sin-acceso' }
  | { tipo: 'sin-red' }
  | { tipo: 'error' };

function almacen(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}
/** La sesión de Manager (rol, sede, nombres) de esta persona, para abrir sin esperar. Sin datos de clientas. */
const claveSesion = (userId: string) => claveCache(userId, '-', 'sesion');
function ultimaSesion(): SesionGestion | null {
  const userId = usuarioDeLaSesion(almacen());
  return userId ? leerCache<SesionGestion>(almacen(), claveSesion(userId), Date.now())?.datos ?? null : null;
}
/** La de este documento: al volver de una pantalla del panel, Manager sigue donde estaba y se comprueba por detrás. */
let enMemoria: SesionGestion | null = null;
/** La misma persona, sede y papel: lo que se ve y lo que se guarde siguen siendo de ahí. */
const esLaMisma = (a: SesionGestion, b: SesionGestion) => a.userId === b.userId && a.studioId === b.studioId && a.rol === b.rol;
/** Lo que se queda en pantalla que no se ha podido cerrar la sesión: en el kiosco puede no haber nadie que lo quite. */
const SIN_CERRAR_MS = 20_000;
/** Lo que se espera a saber cuál es el segundo paso que falta. Sin respuesta, se pide el código. */
const PASO_MS = 10_000;

/** La pantalla en la que se está, para que el login vuelva a ella: en el móvil, la dirección es la del panel. */
function aqui(): string {
  const { pathname } = window.location;
  const pintada = pantallaEnMovil(pathname, new URLSearchParams());
  const ruta = pintada?.tipo === 'pintar' ? pintada.ruta : pathname;
  return esRutaDeManager(ruta) ? ruta : INICIO_MANAGER;
}
/** Cerrando sesión desde aquí: el aviso de `SIGNED_OUT` no manda a otro sitio a la vez. */
let saliendo = false;

function irAlLogin() {
  const login = `/login?destino=${encodeURIComponent(aqui())}`;
  saliendo = true;
  vaciarCache(almacen());
  // La sesión que ya no vale se quita de este dispositivo: con una cuenta borrada, auth la deja guardada y el login, al
  // verla, devolvía aquí una y otra vez.
  const quitarla = Promise.allSettled([callarSinSesion(), supabase.auth.signOut({ scope: 'local' })]);
  void Promise.race([quitarla, new Promise((ok) => setTimeout(ok, 3_000))]).then(() => window.location.replace(login));
}
/** Con la sesión en duda, a una pantalla le han dicho que no vale: si al final vale, se vuelve a leer todo. */
let dudan = false;
/** Lo llama la pantalla que se queda sin sesión. Sin comprobar aún puede ser que falte el segundo paso: a entrar solo manda `abrir`. */
function alCaducar() {
  if (sesionEnDuda()) dudan = true; else irAlLogin();
}
function irAlSegundoPaso(activar: boolean) {
  window.location.replace(`/verificar-acceso?${activar ? 'activar=1&' : ''}volver=${encodeURIComponent(aqui())}`);
}

/** La portada del día y el menú van sobre negro: el lienzo, el arranque y la barra de estado del iPhone también. */
const SOBRE_NEGRO: readonly string[] = [INICIO_MANAGER, MENU_MANAGER];

/** `true` la primera vez que se pide recargar esta pantalla (en 30 s): sin poder apuntarlo, no se recarga. */
function primeraRecarga(ruta: string): boolean {
  try {
    const antes = JSON.parse(sessionStorage.getItem('tentare-recarga-panel') ?? 'null') as { ruta?: string; t?: number } | null;
    if (antes?.ruta === ruta && Date.now() - (antes.t ?? 0) < 30_000) return false;
    sessionStorage.setItem('tentare-recarga-panel', JSON.stringify({ ruta, t: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

export function ShellManager({ children }: { children: ReactNode }) {
  useEscalaTexto();
  useAroDeTeclado();
  const [arranque, setArranque] = useState<Arranque>(() =>
    (enMemoria && enMemoria.userId === usuarioDeLaSesion(almacen()) ? { tipo: 'listo', sesion: enMemoria, sinRed: false } : { tipo: 'mirando' }));

  /** Cuenta las veces que hay que volver a leerlo todo aunque la sesión sea la misma (`dudan`). */
  const [relectura, setRelectura] = useState(0);
  /** La que está en pantalla, sea la confirmada o la guardada. */
  const vista = useRef<SesionGestion | null>(null);
  const abrir = useCallback(async () => {
    dudarDeLaSesion();
    const releer = () => { if (dudan) { dudan = false; setRelectura((n) => n + 1); } };
    const conLoUltimo = (respaldo: 'sin-red' | 'error') => {
      releer();
      const copia = ultimaSesion();
      // Sin red sigue por comprobar: se vuelve a probar solo. En la puerta se pregunta al salir del kiosco.
      const porComprobar = respaldo === 'sin-red';
      if (!porComprobar) resolverDuda(false);
      setArranque((a) => {
        // La que se ve va antes que la copia: en un kiosco que lleva días encendido, la copia ya ha caducado.
        const sesion = a.tipo === 'listo' ? a.sesion : copia;
        if (!sesion) return { tipo: respaldo };
        return a.tipo === 'listo' && a.sinRed && a.porComprobar === porComprobar ? a : { tipo: 'listo', sesion, sinRed: true, porComprobar };
      });
    };
    const copia = ultimaSesion();
    // El dispositivo ya sabe que no hay red: con la copia se abre sin esperar a que auth se canse de reintentar (~30 s).
    if (!navigator.onLine && copia) { conLoUltimo('sin-red'); return; }
    if (copia) setArranque((a) => (a.tipo === 'mirando' ? { tipo: 'listo', sesion: copia, sinRed: false, porComprobar: true } : a));
    let session;
    try { session = await leerSesionGuardada(); } catch { conLoUltimo('sin-red'); return; }
    if (!session) { irAlLogin(); return; }
    // En la puerta no hay nadie que pueda pasar el segundo paso ni arreglar un acceso: sigue el kiosco, y se pide al salir de él.
    // Se mira al usarlo: mientras se pregunta, alguien puede haber puesto el PIN.
    const usuario = session.user.id;
    const enLaPuerta = () => leerMarca(almacen()?.getItem(CLAVE_KIOSCO) ?? null)?.userId === usuario;
    // Las dos cosas a la vez. Sin el segundo paso el servidor no da la sesión: si la da, no hay que esperar a la otra. Saber
    // cuál es el paso que falta es comodidad, no la cerradura.
    const preguntaPaso = pasoDobleFactorDelPanel(session.access_token);
    const r = await leerSesionGestion();
    if (saliendo) return;
    if (r.tipo === 'ok') {
      // Se acaba de confiar en este dispositivo: lo pedido antes de eso llegó vacío.
      void preguntaPaso.then((paso) => { if (paso === 'recargar' && !saliendo) window.location.reload(); });
    } else if (r.tipo === 'sin-red') {
      // Tampoco se sabe si falta el segundo paso: un dispositivo recordado, sin red, contesta que sí.
      conLoUltimo('sin-red');
      return;
    } else {
      const paso = await Promise.race([preguntaPaso, new Promise<'ok'>((listo) => setTimeout(() => listo('ok'), PASO_MS))]);
      if (saliendo) return;
      if (paso === 'recargar') { window.location.reload(); return; }
      if (paso === 'verificar' || paso === 'activar') {
        if (enLaPuerta()) conLoUltimo('error'); else irAlSegundoPaso(paso === 'activar');
        return;
      }
    }

    if (r.tipo === 'ok') {
      // La bienvenida va primero, como en el panel. En la app de iPhone no hay panel, y en la puerta no hay nadie.
      if (r.sesion.alta === 'bienvenida' && !enLaPuerta() && !esAppManager(navigator.userAgent)) {
        window.location.replace(PUESTA_EN_MARCHA);
        return;
      }
      // Otra sede u otro papel desde la última vez: lo guardado de antes no se queda.
      if (copia && !esLaMisma(copia, r.sesion)) vaciarCache(almacen());
      const leida = r.sesion;
      resolverDuda(!vista.current || esLaMisma(vista.current, leida));
      // Si es la que ya se estaba viendo se queda la misma, para que ninguna pantalla vuelva a leer lo que acaba de pedir.
      setArranque((a) => ({
        tipo: 'listo', sinRed: false,
        sesion: a.tipo === 'listo' && JSON.stringify(a.sesion) === JSON.stringify(leida) ? a.sesion : leida,
      }));
      releer();
      return;
    }
    if (r.tipo === 'sin-sesion') { irAlLogin(); return; }
    if (enLaPuerta()) { conLoUltimo('error'); return; }
    if (r.tipo === 'doble-factor') { irAlSegundoPaso(false); return; }
    // Ya no lleva ningún estudio: lo que quedara guardado de él, fuera.
    if (r.tipo === 'sin-acceso') { vaciarCache(almacen()); resolverDuda(false); }
    // Un fallo del servidor no quita lo que ya se estaba viendo: queda por comprobar y se vuelve a probar.
    const fallo = r.tipo;
    setArranque((a) => (fallo === 'error' && a.tipo === 'listo' ? { ...a, porComprobar: true, haFallado: true } : { tipo: fallo }));
  }, []);
  /** Uno a la vez: sin red puede tardar más que lo que se espera entre dos intentos. */
  const abriendo = useRef(false);
  const arrancar = useCallback(async () => {
    if (abriendo.current) return;
    abriendo.current = true;
    try { await abrir(); } finally { abriendo.current = false; }
  }, [abrir]);
  // Sin red o con el servidor caído se vuelve a probar solo: en un kiosco no hay nadie que toque «Reintentar».
  const porComprobar = arranque.tipo === 'listo' && arranque.porComprobar === true;
  // Recién creado el estudio, se llega con el dibujo de la entrada puesto (lib/alta/entrada-panel.ts): fuera cuando hay algo debajo.
  const mirando = arranque.tipo === 'mirando';
  useEffect(() => { if (!mirando) soltarEntrada(); }, [mirando]);
  useReintentarSinConexion(arranque.tipo === 'sin-red' || arranque.tipo === 'error' || porComprobar, arrancar);

  useEffect(() => {
    void arrancar();
  }, [arrancar]);

  const sesion = arranque.tipo === 'listo' ? arranque.sesion : null;
  const deCopia = arranque.tipo === 'listo' && arranque.sinRed;
  useLayoutEffect(() => { vista.current = sesion; }, [sesion]);
  useEffect(() => { enMemoria = deCopia || porComprobar ? null : sesion; }, [sesion, deCopia, porComprobar]);

  const { cerrado, prueba } = useBloqueo(sesion);
  // En el dispositivo se queda la última sesión que el servidor ha dado por buena, con lo que se haya cambiado aquí. De un
  // estudio con el acceso cerrado, nada: tampoco se abre después sin red.
  useEffect(() => {
    if (cerrado) vaciarCache(almacen());
    else if (sesion && !deCopia && !porComprobar && !saliendo) guardarCache(almacen(), claveSesion(sesion.userId), sesion, Date.now());
  }, [cerrado, sesion, deCopia, porComprobar]);

  // Con el modo kiosco encendido no se pinta ninguna otra pantalla, se entre por donde se entre, hasta que se ponga el PIN.
  const kiosco = useKiosco(sesion?.userId ?? null);
  // Al salir de él se vuelve a preguntar todo: el segundo paso o un acceso que falte se habían quedado sin pedir.
  const enKiosco = kiosco !== null;
  // En el teléfono, las pantallas del panel (interruptor `panelMovil`). Solo el equipo, con la sesión confirmada y
  // sin kiosco; en cuanto algo de eso falla, vuelve a Manager.
  const shellNuevo = useInterruptorConEspera('shellNuevo', sesion?.studioId);
  const panelMovil = useInterruptorConEspera('panelMovil', sesion?.studioId);
  const conPanel = !!sesion && sesion.capacidades.equipo && shellNuevo === true && panelMovil === true;
  usePanelCompleto(!sesion || deCopia || porComprobar || shellNuevo === null || panelMovil === null ? null : conPanel && !enKiosco && !cerrado);
  const estaba = useRef(false);
  useEffect(() => {
    if (estaba.current && !enKiosco) void arrancar();
    estaba.current = enKiosco;
  }, [enKiosco, arrancar]);

  // En la app de iOS el aparato se vuelve a registrar al abrir: Apple puede haberle cambiado el token. Nunca pregunta, y
  // de kiosco en la puerta no recibe nada.
  const enApp = useAppManager();
  const avisarDe = enApp && sesion && !deCopia && !porComprobar && !enKiosco && !cerrado ? sesion.studioId : null;
  // Si no se ha podido cerrar la sesión (`sinCerrar`), al quitarse ese mensaje vuelve a recibirlos quien sigue dentro.
  const [sinCerrar, setSinCerrar] = useState(false);
  useEffect(() => { if (avisarDe && !sinCerrar) void reanudarAvisos(avisarDe); }, [avisarDe, sinCerrar]);

  // Que está cerrado se dice sobre blanco, también desde la portada.
  const ruta = useRutaDeManager();
  // Con el panel ya decidido y Manager todavía en una pantalla del panel: el navegador la traía de antes (precargada sin
  // la marca). Se pide otra vez, una sola; si no hay marca o ya se ha pedido, se pinta la de Manager en vez de esperar.
  const [sinPanel, setSinPanel] = useState<string | null>(null);
  useEffect(() => {
    if (!conPanel || deCopia || porComprobar || enKiosco || cerrado || !enTelefono()) return;
    const aqui = window.location.pathname;
    if (!esPantallaCompleta(aqui) || new URLSearchParams(window.location.search).has('telefono')) return;
    if (hayMarcaPanelCompleto() && primeraRecarga(aqui)) window.location.reload();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- depende de la cookie, que solo existe en el navegador
    else setSinPanel(aqui);
  }, [ruta, conPanel, deCopia, porComprobar, enKiosco, cerrado]);
  const enNegro = SOBRE_NEGRO.includes(ruta);
  const negro = kiosco !== null || (enNegro && !cerrado);
  useEffect(() => {
    void estiloBarraDeEstado(tintaBarraDeEstado({ fondoOscuro: negro }));
    return () => { void estiloBarraDeEstado('oscura'); };
  }, [negro]);

  // La sede manda el servidor (`sesion_activa`). Si cambió en otra pestaña u otro dispositivo, Manager no
  // sigue enseñando la de antes: todo lo que pidiera iría a la otra sede.
  useEffect(() => {
    if (!sesion) return;
    let vivo = true;
    const comprobar = async () => {
      // Por comprobar, ya lo vuelve a preguntar el arranque.
      if (document.visibilityState !== 'visible' || porComprobar) return;
      const r = await leerSesionGestion();
      if (!vivo) return;
      if (r.tipo === 'sin-sesion') { irAlLogin(); return; }
      // Le falta el segundo paso o ya no está en el equipo: lo atiende el arranque.
      if (r.tipo === 'doble-factor' || r.tipo === 'sin-acceso') { void arrancar(); return; }
      if (r.tipo === 'ok' && !esLaMisma(sesion, r.sesion)) {
        vaciarCache(almacen());
        window.location.assign(direccion(INICIO_MANAGER));
        return;
      }
      // Lo demás (un permiso, el control de acceso con QR) se pone al día sin sacar a nadie de donde está.
      if (r.tipo === 'ok' && (deCopia || JSON.stringify(r.sesion) !== JSON.stringify(sesion))) {
        setArranque({ tipo: 'listo', sesion: r.sesion, sinRed: false });
      }
    };
    const alCambiarSede = (e: StorageEvent) => { if (e.key === CLAVE_CAMBIO_GLOBAL) void comprobar(); };
    document.addEventListener('visibilitychange', comprobar);
    window.addEventListener('online', comprobar);
    window.addEventListener('storage', alCambiarSede);
    const { data: { subscription } } = supabase.auth.onAuthStateChange((evento) => {
      if (evento !== 'SIGNED_OUT' || saliendo) return;
      // Una pestaña dormida se entera tarde, con otra persona ya dentro: su sesión no se cierra, se empieza de nuevo con ella.
      if (usuarioDeLaSesion(almacen())) { window.location.reload(); return; }
      vaciarCache(almacen()); almacen()?.removeItem(CLAVE_KIOSCO); irAlLogin();
    });
    return () => {
      vivo = false;
      document.removeEventListener('visibilitychange', comprobar);
      window.removeEventListener('online', comprobar);
      window.removeEventListener('storage', alCambiarSede);
      subscription.unsubscribe();
    };
  }, [sesion, deCopia, porComprobar, arrancar]);

  useEffect(() => {
    if (!sinCerrar) return;
    // Lo que se estuviera preguntando se dejó a medias al salir: se pregunta otra vez.
    if (sesionEnDuda()) void arrancar();
    const id = setTimeout(() => setSinCerrar(false), SIN_CERRAR_MS);
    return () => clearTimeout(id);
  }, [sinCerrar, arrancar]);
  const salir = useCallback(async () => {
    saliendo = true;
    // Como el panel: este dispositivo deja de recibir los avisos de la cuenta antes de cerrar.
    await callarDispositivo();
    // ⚠️ Solo su aviso dice que la sesión ya no está en este dispositivo (lib/db/cerrar-aqui.ts la quita también sin red): si
    // se apagara el kiosco sin él, bastaría recargar para entrar en la app sin PIN ni contraseña.
    // Se borra con ese aviso, no al volver: `signOut` puede tardar, y quien cierre la app entretanto dejaría sus datos.
    let cerrada = false;
    const limpiar = () => { vaciarCache(almacen()); almacen()?.removeItem(CLAVE_KIOSCO); };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((evento) => { if (evento === 'SIGNED_OUT') { cerrada = true; limpiar(); } });
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    subscription.unsubscribe();
    if (!cerrada) { saliendo = false; setSinCerrar(true); return; }
    // Repaso por lo que una pantalla guardara mientras tanto; si ya ha entrado otra cuenta, lo de aquí es suyo.
    if (!usuarioDeLaSesion(almacen())) limpiar();
    window.location.replace(`/login?destino=${encodeURIComponent(INICIO_MANAGER)}`);
  }, []);

  const cambiarSesion = useCallback<ContextoManager['cambiarSesion']>((cambios) => {
    setArranque(a => (a.tipo === 'listo' ? { ...a, sesion: { ...a.sesion, ...cambios } } : a));
  }, []);

  const cifrasOcultas = useCifrasOcultas();

  const contexto = useMemo<ContextoManager | null>(
    () => (arranque.tipo === 'listo'
      ? { sesion: arranque.sesion, sinRed: arranque.sinRed, porComprobar: porComprobar && !arranque.sinRed, prueba: enApp ? null : prueba, cerrado: cerrado !== null, alCaducar, salir, cambiarSesion }
      : null),
    [arranque, porComprobar, enApp, prueba, cerrado, salir, cambiarSesion],
  );

  const hojaSinCerrar = (
    <HojaAcciones
      confirmar
      abierta={sinCerrar}
      titulo="No se ha cerrado la sesión"
      sub="No hay conexión. Vuelve a intentarlo cuando la haya."
      acciones={[{ texto: 'Reintentar', alElegir: () => { void salir(); } }]}
      alCerrar={() => setSinCerrar(false)}
    />
  );

  if (!contexto) {
    return (
      <div className="panel-app gm" data-shell-nuevo="" data-negro={(negro && arranque.tipo === 'mirando') || undefined}>
        <main className="gm-arranque" aria-busy={arranque.tipo === 'mirando' || undefined}>
          {arranque.tipo === 'mirando' ? null : (
            <div className="gm-vacio">
              <p className="gm-vacio-titulo">
                {arranque.tipo === 'sin-acceso' ? 'Esta cuenta no lleva ningún estudio'
                  : arranque.tipo === 'sin-red' ? 'Sin conexión' : 'No hemos podido abrir tu estudio'}
              </p>
              <p className="gm-vacio-texto">
                {arranque.tipo === 'sin-acceso' ? 'Entra con la cuenta con la que te invitó tu estudio.'
                  : arranque.tipo === 'sin-red' ? 'Conéctate a internet para entrar por primera vez en este dispositivo.'
                    : 'Vuelve a intentarlo en un momento.'}
              </p>
              {arranque.tipo === 'sin-acceso' ? (
                <>
                  <button type="button" className="gm-boton" onClick={() => void salir()}>Entrar con otra cuenta</button>
                  {/* Quien aún no tiene estudio y ha venido por la portada. En la app de iPhone no hay alta. */}
                  {!enApp && <a href="/crear-estudio" className="gm-enlace">Crear mi estudio</a>}
                </>
              ) : (
                <button type="button" className="gm-boton" onClick={() => { setArranque({ tipo: 'mirando' }); void arrancar(); }}>Reintentar</button>
              )}
              {arranque.tipo === 'error' && <button type="button" className="gm-enlace" onClick={() => void salir()}>Cerrar sesión</button>}
            </div>
          )}
        </main>
        {hojaSinCerrar}
      </div>
    );
  }

  // Esta pantalla de Manager la va a sustituir la del panel (o aún no se sabe): no se monta. Sin red o sin cookies, la de Manager.
  const esperaAlPanel = contexto.sesion.capacidades.equipo && !enKiosco && !cerrado && !contexto.sinRed && enTelefono() && navigator.cookieEnabled
    // Si la comprobación de la sesión ya ha fallado, se sigue con Manager y lo guardado.
    && !(arranque.tipo === 'listo' && arranque.haFallado) && sinPanel !== window.location.pathname
    && esPantallaCompleta(window.location.pathname) && !new URLSearchParams(window.location.search).has('telefono')
    && (shellNuevo === null || panelMovil === null || conPanel);
  if (esperaAlPanel) return <EsqueletoMovil />;

  return (
    <Contexto.Provider value={contexto}>
      <div className="panel-app gm" data-shell-nuevo="" data-rol={contexto.sesion.rol} data-negro={negro || undefined} data-cifras-ocultas={cifrasOcultas || undefined}>
        {/* El kiosco, lo primero: tampoco un estudio cerrado lo saca de la puerta (daría a elegir sede, o iría al panel). */}
        {kiosco ? <Kiosco marca={kiosco} cerrado={cerrado !== null} />
          : cerrado
            // En la app, borrar la cuenta tiene que poder pedirse también con el estudio cerrado: Ajustes no enseña nada de él.
            ? enApp && ruta === AJUSTES_MANAGER ? children : <EstudioCerrado destino={cerrado} />
            : (
              <>
                <Fragment key={`${contexto.sesion.studioId}:${contexto.sesion.rol}:${relectura}`}>{children}</Fragment>
                <BarraDelEquipo ruta={ruta} rol={contexto.sesion.rol} capacidades={contexto.sesion.capacidades} qrAcceso={contexto.sesion.qrAcceso} nueva={conPanel} />
              </>
            )}
        {hojaSinCerrar}
      </div>
    </Contexto.Provider>
  );
}
