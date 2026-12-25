'use client';

// El marco de Tentare Manager: decide si se puede entrar, con qué sede y qué rol, y pinta la barra de abajo.
//
// Entrar no tiene pantalla propia: es el login del panel (`/login?destino=/manager/...`) y su segundo paso
// (`/verificar-acceso?volver=...`), con dispositivos recordados incluidos. Manager vive en admin.tentare.app,
// donde vive esa sesión (`lib/auth/admin-host.ts`).
//
// Sin red al abrir: si esta persona ya entró en este dispositivo, se abre con su última sesión guardada y
// cada pantalla enseña lo último que leyó, diciendo que puede no estar al día. Marcar necesita red.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { QrCode, Search, X } from 'lucide-react';
import { supabase } from '@/lib/db/supabase';
import { pasoDobleFactorDelPanel } from '@/lib/auth/doble-factor-cliente';
import { leerSesionGestion, type SesionGestion } from '@/lib/gestion/cliente';
import { claveCache, guardarCache, leerCache, vaciarCache } from '@/lib/gestion/cache-lectura';
import { esRutaDeManager, INICIO_MANAGER } from '@/lib/gestion/rutas';
import { CLAVE_CAMBIO_GLOBAL } from '@/lib/cambio-de-sede';
import { estiloBarraDeEstado } from '@/lib/nativo/puente';
import { tintaBarraDeEstado } from '@/lib/nativo/barra-de-estado';
import { useEscalaTexto } from '@/components/nativo/use-escala-texto';
import { MENU_MANAGER, pestanasDe } from './pestanas';
import { anotarPantalla, pestanaDe, volver } from './recorrido';
import { Contexto, type ContextoManager } from './contexto';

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

function aqui(): string {
  return esRutaDeManager(window.location.pathname) ? window.location.pathname : INICIO_MANAGER;
}
/** Cerrando sesión desde aquí: el aviso de `SIGNED_OUT` no manda a otro sitio a la vez. */
let saliendo = false;

function irAlLogin() {
  window.location.replace(`/login?destino=${encodeURIComponent(aqui())}`);
}
function irAlSegundoPaso(activar: boolean) {
  window.location.replace(`/verificar-acceso?${activar ? 'activar=1&' : ''}volver=${encodeURIComponent(aqui())}`);
}

/** La portada del día y el menú van sobre negro: el lienzo, el arranque y la barra de estado del iPhone también. */
const SOBRE_NEGRO: readonly string[] = [INICIO_MANAGER, MENU_MANAGER];

export function ShellManager({ children }: { children: ReactNode }) {
  const negro = SOBRE_NEGRO.includes(usePathname());
  useEscalaTexto();
  useEffect(() => {
    void estiloBarraDeEstado(tintaBarraDeEstado({ fondoOscuro: negro }));
    return () => { void estiloBarraDeEstado('oscura'); };
  }, [negro]);
  const [arranque, setArranque] = useState<Arranque>({ tipo: 'mirando' });

  const arrancar = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { irAlLogin(); return; }
    // Sin red devuelve 'ok' y deja que lo diga el servidor: es una guardia de comodidad, no la cerradura.
    const paso = await pasoDobleFactorDelPanel(session.access_token);
    if (paso === 'recargar') { window.location.reload(); return; }
    if (paso === 'verificar' || paso === 'activar') { irAlSegundoPaso(paso === 'activar'); return; }

    const r = await leerSesionGestion();
    if (r.tipo === 'ok') {
      guardarCache(almacen(), claveSesion(r.sesion.userId), r.sesion, Date.now());
      setArranque({ tipo: 'listo', sesion: r.sesion, sinRed: false });
      return;
    }
    if (r.tipo === 'sin-sesion') { irAlLogin(); return; }
    if (r.tipo === 'doble-factor') { irAlSegundoPaso(false); return; }
    if (r.tipo === 'sin-red') {
      const copia = leerCache<SesionGestion>(almacen(), claveSesion(session.user.id), Date.now());
      setArranque(copia ? { tipo: 'listo', sesion: copia.datos, sinRed: true } : { tipo: 'sin-red' });
      return;
    }
    setArranque({ tipo: r.tipo });
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Arranque contra la sesión y el servidor: el estado llega después de cada `await`.
    void arrancar();
  }, [arrancar]);

  const sesion = arranque.tipo === 'listo' ? arranque.sesion : null;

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
        window.location.assign(INICIO_MANAGER);
      }
    };
    const alCambiarSede = (e: StorageEvent) => { if (e.key === CLAVE_CAMBIO_GLOBAL) void comprobar(); };
    document.addEventListener('visibilitychange', comprobar);
    window.addEventListener('storage', alCambiarSede);
    const { data: { subscription } } = supabase.auth.onAuthStateChange((evento) => {
      if (evento === 'SIGNED_OUT' && !saliendo) { vaciarCache(almacen()); irAlLogin(); }
    });
    return () => {
      vivo = false;
      document.removeEventListener('visibilitychange', comprobar);
      window.removeEventListener('storage', alCambiarSede);
      subscription.unsubscribe();
    };
  }, [sesion]);

  const salir = useCallback(async () => {
    saliendo = true;
    vaciarCache(almacen());
    // Como el panel: este dispositivo deja de recibir los avisos de la cuenta antes de cerrar.
    try {
      const { soltarDispositivoEnServidor } = await import('@/lib/notifications/push-client');
      await soltarDispositivoEnServidor(async (): Promise<Record<string, string>> => {
        const { data: { session } } = await supabase.auth.getSession();
        return session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {};
      });
    } catch { /* cerrar sesión no puede depender de esto */ }
    await supabase.auth.signOut({ scope: 'local' });
    window.location.replace(`/login?destino=${encodeURIComponent(INICIO_MANAGER)}`);
  }, []);

  const cambiarNombre = useCallback((nombre: string) => {
    setArranque(a => (a.tipo === 'listo' ? { ...a, sesion: { ...a.sesion, nombre } } : a));
  }, []);

  const contexto = useMemo<ContextoManager | null>(
    () => (arranque.tipo === 'listo'
      ? { sesion: arranque.sesion, sinRed: arranque.sinRed, alCaducar: irAlLogin, salir, cambiarNombre }
      : null),
    [arranque, salir, cambiarNombre],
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
                <button type="button" className="gm-boton" onClick={() => void salir()}>Entrar con otra cuenta</button>
              ) : (
                <button type="button" className="gm-boton" onClick={() => { setArranque({ tipo: 'mirando' }); void arrancar(); }}>Reintentar</button>
              )}
            </div>
          )}
        </main>
      </div>
    );
  }

  return (
    <Contexto.Provider value={contexto}>
      <div className="panel-app gm" data-shell-nuevo="" data-rol={contexto.sesion.rol} data-negro={negro || undefined}>
        <div className="gm-contenido">{children}</div>
        <BarraManager sesion={contexto.sesion} />
      </div>
    </Contexto.Provider>
  );
}

/** Tres piezas flotando: buscar, las secciones y escanear. En el menú, escanear y la ✕ que lo cierra. */
function BarraManager({ sesion }: { sesion: SesionGestion }) {
  const ruta = usePathname();
  const router = useRouter();
  useEffect(() => { anotarPantalla(ruta); }, [ruta]);
  const actual = pestanaDe(ruta);
  // Escanear es una tarea a pantalla completa, como la cámara: sin barra debajo de la hoja del resultado.
  if (ruta.startsWith('/manager/escanear')) return null;
  const buscando = actual === '/manager/buscar';
  const buscar = (
    <Link href="/manager/buscar" className="gm-barra-circulo" aria-label="Buscar" aria-current={buscando ? 'page' : undefined} data-activa={buscando || undefined}>
      <Search aria-hidden size={22} strokeWidth={buscando ? 2.4 : 2} />
    </Link>
  );
  if (ruta === MENU_MANAGER) {
    return (
      <div className="gm-barra-fija" data-negro="">
        {buscar}
        {sesion.qrAcceso && <Link href="/manager/escanear" className="gm-barra-texto"><QrCode aria-hidden size={20} />Escanear QR</Link>}
        <button type="button" className="gm-barra-circulo" aria-label="Cerrar el menú" onClick={() => volver(router)}><X aria-hidden size={22} /></button>
      </div>
    );
  }
  return (
    <div className="gm-barra-fija">
      {buscar}
      <nav className="gm-barra" aria-label="Secciones">
        {pestanasDe(sesion).map(({ href, texto, Icono }) => {
          const activa = actual === href;
          return (
            <Link key={href} href={href} className="gm-pestana" aria-current={activa ? 'page' : undefined} data-activa={activa || undefined}>
              <Icono aria-hidden size={22} strokeWidth={2} />
              <span className="sr-only">{texto}</span>
            </Link>
          );
        })}
      </nav>
      {sesion.qrAcceso && (
        <Link href="/manager/escanear" className="gm-barra-circulo" aria-label="Escanear QR"><QrCode aria-hidden size={22} /></Link>
      )}
    </div>
  );
}
