'use client';

// El marco de Tentare Manager: decide si se puede entrar, con qué sede y qué rol, y pinta la barra de abajo.
//
// Entrar no tiene pantalla propia: es el login del panel (`/login?destino=/manager/...`) y su segundo paso
// (`/verificar-acceso?volver=...`), con dispositivos recordados incluidos. Manager vive en admin.tentare.app,
// donde vive esa sesión (`lib/auth/admin-host.ts`).
//
// Sin red al abrir: si esta persona ya entró en este dispositivo, se abre con su última sesión guardada y
// cada pantalla enseña lo último que leyó, diciendo que puede no estar al día. Marcar necesita red.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { supabase } from '@/lib/db/supabase';
import { pasoDobleFactorDelPanel } from '@/lib/auth/doble-factor-cliente';
import { useReintentarSinConexion } from '@/lib/auth/usar-reintento-sin-conexion';
import { useAppManager } from '@/components/app-manager/RaizAppManager';
import { callarSinSesion } from '@/lib/app-manager/avisos';
import { callarDispositivo, reanudarAvisos } from '@/lib/gestion/avisos-dispositivo';
import { leerSesionGestion, leerSesionGuardada, type SesionGestion } from '@/lib/gestion/cliente';
import { claveCache, usuarioDeLaSesion, guardarCache, leerCache, vaciarCache } from '@/lib/gestion/cache-lectura';
import { pantallaEnMovil } from '@/lib/gestion/direcciones';
import { useRutaDeManager } from '@/lib/gestion/ruta-pintada';
import { esRutaDeManager, INICIO_MANAGER } from '@/lib/gestion/rutas';
import { PUESTA_EN_MARCHA } from '@/lib/gestion/alta-en-panel';
import { esAppManager } from '@/lib/app-manager/reglas';
import { CLAVE_KIOSCO, leerMarca } from '@/lib/gestion/kiosco-reglas';
import { CLAVE_CAMBIO_GLOBAL } from '@/lib/cambio-de-sede';
import { estiloBarraDeEstado } from '@/lib/nativo/puente';
import { tintaBarraDeEstado } from '@/lib/nativo/barra-de-estado';
import { useEscalaTexto } from '@/components/nativo/use-escala-texto';
import { BarraDelEquipo } from './BarraDelEquipo';
import { direccion } from './enlace';
import { AJUSTES_MANAGER, MENU_MANAGER } from './pestanas';
import { Contexto, type ContextoManager } from './contexto';
import { EstudioCerrado } from './EstudioCerrado';
import { HojaAcciones } from './hojas';
import { Kiosco } from './Kiosco';
import { useBloqueo } from './use-bloqueo';
import { useKiosco } from './use-kiosco';

type Arranque =
  | { tipo: 'mirando' }
  | { tipo: 'listo'; sesion: SesionGestion; sinRed: boolean }
  | { tipo: 'sin-acceso' }
  | { tipo: 'sin-red' }
  | { tipo: 'error' };

function almacen(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}
/** La sesión de Manager (rol, sede, nombres) de esta persona, para abrir sin red. Sin datos de clientas. */
const claveSesion = (userId: string) => claveCache(userId, '-', 'sesion');
function ultimaSesion(): SesionGestion | null {
  const userId = usuarioDeLaSesion(almacen());
  return userId ? leerCache<SesionGestion>(almacen(), claveSesion(userId), Date.now())?.datos ?? null : null;
}
/** La de este documento: al volver de una pantalla del panel, Manager sigue donde estaba y se comprueba por detrás. */
let enMemoria: SesionGestion | null = null;
/** Lo que se queda en pantalla que no se ha podido cerrar la sesión: en el kiosco puede no haber nadie que lo quite. */
const SIN_CERRAR_MS = 20_000;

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
  // La sesión que ya no vale se quita de este dispositivo: con una cuenta borrada, auth la deja guardada y el login, al
  // verla, devolvía aquí una y otra vez.
  const quitarla = Promise.allSettled([callarSinSesion(), supabase.auth.signOut({ scope: 'local' })]);
  void Promise.race([quitarla, new Promise((ok) => setTimeout(ok, 3_000))]).then(() => window.location.replace(login));
}
function irAlSegundoPaso(activar: boolean) {
  window.location.replace(`/verificar-acceso?${activar ? 'activar=1&' : ''}volver=${encodeURIComponent(aqui())}`);
}

/** La portada del día y el menú van sobre negro: el lienzo, el arranque y la barra de estado del iPhone también. */
const SOBRE_NEGRO: readonly string[] = [INICIO_MANAGER, MENU_MANAGER];

export function ShellManager({ children }: { children: ReactNode }) {
  useEscalaTexto();
  const [arranque, setArranque] = useState<Arranque>(() =>
    (enMemoria && enMemoria.userId === usuarioDeLaSesion(almacen()) ? { tipo: 'listo', sesion: enMemoria, sinRed: false } : { tipo: 'mirando' }));

  const abrir = useCallback(async () => {
    const conLoUltimo = (respaldo: 'sin-red' | 'error') => {
      const copia = ultimaSesion();
      setArranque(copia ? { tipo: 'listo', sesion: copia, sinRed: true } : { tipo: respaldo });
    };
    // El dispositivo ya sabe que no hay red: con la copia se abre sin esperar a que auth se canse de reintentar (~30 s).
    if (!navigator.onLine && ultimaSesion()) { conLoUltimo('sin-red'); return; }
    let session;
    try { session = await leerSesionGuardada(); } catch { conLoUltimo('sin-red'); return; }
    if (!session) { irAlLogin(); return; }
    // En la puerta no hay nadie que pueda pasar el segundo paso ni arreglar un acceso: sigue el kiosco, y se pide al salir de él.
    const enLaPuerta = leerMarca(almacen()?.getItem(CLAVE_KIOSCO) ?? null)?.userId === session.user.id;
    // Sin red devuelve 'ok' y deja que lo diga el servidor: es una guardia de comodidad, no la cerradura.
    const paso = await pasoDobleFactorDelPanel(session.access_token);
    if (paso === 'recargar') { window.location.reload(); return; }
    if (paso === 'verificar' || paso === 'activar') {
      if (enLaPuerta) conLoUltimo('error'); else irAlSegundoPaso(paso === 'activar');
      return;
    }

    const r = await leerSesionGestion();
    if (r.tipo === 'ok') {
      // La bienvenida va primero, como en el panel. En la app de iPhone no hay panel, y en la puerta no hay nadie.
      if (r.sesion.alta === 'bienvenida' && !enLaPuerta && !esAppManager(navigator.userAgent)) {
        window.location.replace(PUESTA_EN_MARCHA);
        return;
      }
      guardarCache(almacen(), claveSesion(r.sesion.userId), r.sesion, Date.now());
      setArranque({ tipo: 'listo', sesion: r.sesion, sinRed: false });
      return;
    }
    if (r.tipo === 'sin-sesion') { irAlLogin(); return; }
    if (r.tipo === 'sin-red') { conLoUltimo('sin-red'); return; }
    if (enLaPuerta) { conLoUltimo('error'); return; }
    if (r.tipo === 'doble-factor') { irAlSegundoPaso(false); return; }
    // Volviendo del panel, un fallo del servidor no quita lo que ya se estaba viendo.
    const fallo = r.tipo;
    setArranque((a) => (fallo === 'error' && a.tipo === 'listo' ? a : { tipo: fallo }));
  }, []);
  /** Uno a la vez: sin red puede tardar más que lo que se espera entre dos intentos. */
  const abriendo = useRef(false);
  const arrancar = useCallback(async () => {
    if (abriendo.current) return;
    abriendo.current = true;
    try { await abrir(); } finally { abriendo.current = false; }
  }, [abrir]);
  // Sin red o con el servidor caído se vuelve a probar solo: en un kiosco no hay nadie que toque «Reintentar».
  useReintentarSinConexion(arranque.tipo === 'sin-red' || arranque.tipo === 'error', arrancar);

  useEffect(() => {
    void arrancar();
  }, [arrancar]);

  const sesion = arranque.tipo === 'listo' ? arranque.sesion : null;
  const deCopia = arranque.tipo === 'listo' && arranque.sinRed;
  useEffect(() => { enMemoria = deCopia ? null : sesion; }, [sesion, deCopia]);

  const { cerrado, prueba } = useBloqueo(sesion);
  // Sin lo guardado: un estudio con el acceso cerrado tampoco se abre después sin red.
  useEffect(() => { if (cerrado) vaciarCache(almacen()); }, [cerrado]);

  // Con el modo kiosco encendido no se pinta ninguna otra pantalla, se entre por donde se entre, hasta que se ponga el PIN.
  const kiosco = useKiosco(sesion?.userId ?? null);
  // Al salir de él se vuelve a preguntar todo: el segundo paso o un acceso que falte se habían quedado sin pedir.
  const enKiosco = kiosco !== null;
  const estaba = useRef(false);
  useEffect(() => {
    if (estaba.current && !enKiosco) void arrancar();
    estaba.current = enKiosco;
  }, [enKiosco, arrancar]);

  // En la app de iOS el aparato se vuelve a registrar al abrir: Apple puede haberle cambiado el token. Nunca pregunta, y
  // de kiosco en la puerta no recibe nada.
  const enApp = useAppManager();
  const avisarDe = enApp && sesion && !deCopia && !enKiosco && !cerrado ? sesion.studioId : null;
  // Si no se ha podido cerrar la sesión (`sinCerrar`), al quitarse ese mensaje vuelve a recibirlos quien sigue dentro.
  const [sinCerrar, setSinCerrar] = useState(false);
  useEffect(() => { if (avisarDe && !sinCerrar) void reanudarAvisos(avisarDe); }, [avisarDe, sinCerrar]);

  // Que está cerrado se dice sobre blanco, también desde la portada.
  const ruta = useRutaDeManager();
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
      if (document.visibilityState !== 'visible') return;
      const r = await leerSesionGestion();
      if (!vivo) return;
      if (r.tipo === 'sin-sesion') { irAlLogin(); return; }
      const otra = r.tipo === 'ok'
        && (r.sesion.userId !== sesion.userId || r.sesion.studioId !== sesion.studioId || r.sesion.rol !== sesion.rol);
      if (otra) {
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
  }, [sesion, deCopia]);

  useEffect(() => {
    if (!sinCerrar) return;
    const id = setTimeout(() => setSinCerrar(false), SIN_CERRAR_MS);
    return () => clearTimeout(id);
  }, [sinCerrar]);
  const salir = useCallback(async () => {
    saliendo = true;
    // Como el panel: este dispositivo deja de recibir los avisos de la cuenta antes de cerrar.
    await callarDispositivo();
    // ⚠️ Solo su aviso dice que la sesión ya no está en este dispositivo (lib/db/cerrar-aqui.ts la quita también sin red): si
    // se apagara el kiosco sin él, bastaría recargar para entrar en la app sin PIN ni contraseña.
    let cerrada = false;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((evento) => { if (evento === 'SIGNED_OUT') cerrada = true; });
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    subscription.unsubscribe();
    if (!cerrada) { saliendo = false; setSinCerrar(true); return; }
    vaciarCache(almacen());
    almacen()?.removeItem(CLAVE_KIOSCO);
    window.location.replace(`/login?destino=${encodeURIComponent(INICIO_MANAGER)}`);
  }, []);

  const cambiarSesion = useCallback<ContextoManager['cambiarSesion']>((cambios) => {
    setArranque(a => (a.tipo === 'listo' ? { ...a, sesion: { ...a.sesion, ...cambios } } : a));
  }, []);

  const contexto = useMemo<ContextoManager | null>(
    () => (arranque.tipo === 'listo'
      ? { sesion: arranque.sesion, sinRed: arranque.sinRed, prueba: enApp ? null : prueba, cerrado: cerrado !== null, alCaducar: irAlLogin, salir, cambiarSesion }
      : null),
    [arranque, enApp, prueba, cerrado, salir, cambiarSesion],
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

  return (
    <Contexto.Provider value={contexto}>
      <div className="panel-app gm" data-shell-nuevo="" data-rol={contexto.sesion.rol} data-negro={negro || undefined}>
        {/* El kiosco, lo primero: tampoco un estudio cerrado lo saca de la puerta (daría a elegir sede, o iría al panel). */}
        {kiosco ? <Kiosco marca={kiosco} cerrado={cerrado !== null} />
          : cerrado
            // En la app, borrar la cuenta tiene que poder pedirse también con el estudio cerrado: Ajustes no enseña nada de él.
            ? enApp && ruta === AJUSTES_MANAGER ? <div className="gm-contenido">{children}</div> : <EstudioCerrado destino={cerrado} />
            : (
              <>
                <div className="gm-contenido">{children}</div>
                <BarraDelEquipo ruta={ruta} rol={contexto.sesion.rol} capacidades={contexto.sesion.capacidades} qrAcceso={contexto.sesion.qrAcceso} />
              </>
            )}
        {hojaSinCerrar}
      </div>
    </Contexto.Provider>
  );
}
