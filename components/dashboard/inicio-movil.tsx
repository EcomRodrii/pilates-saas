'use client';

// El Inicio en el teléfono, calcado de la portada de la app de Shopify (diseño aprobado el 30-dic-2026): sobre negro, tu cuenta,
// el estudio y los avisos con las cifras en tira; debajo, la hoja blanca con lo que toca decidir y las clases del día. Nada más
// (Marcos, 30-dic-2026): lo demás del Inicio del ordenador está en su sección. Las deudas y las ventas, en Cobros; las gráficas,
// en Informes; lo último, en los avisos. No calcula ni decide nada nuevo: recibe lo mismo que `ResumenNuevo`.

import { TirarParaActualizar } from '@/components/movil/tirar';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Bell, Check, ChevronDown, CircleHelp, ExternalLink, Eye, EyeOff, Headset, LayoutGrid, LogOut, Moon, Palette, Settings, SlidersHorizontal, Sun, UserRound,
} from 'lucide-react';
import { Cifra, Cifras, Hoja, HojaAcciones } from '@/components/movil/piezas';
import { useAuth } from '@/lib/auth-context';
import { useCore } from '@/lib/core-context';
import { usePermisos } from '@/lib/permisos';
import { usePanelTheme } from '@/lib/panel-theme';
import { cambiarCifrasOcultas, useCifrasOcultas } from '@/lib/cifras-ocultas';
import { fetchMisEstudios, type SedeSeleccionable } from '@/lib/supabase-data';
import { irASede } from '@/components/layout/sede-activa';
import { leerAvisos } from '@/lib/gestion/avisos';
import { CifraPrivada } from '@/components/ui/cifra-privada';
import { HoyEnElEstudio } from '@/components/dashboard/hoy-en-el-estudio';
import { ProximasClases } from '@/components/dashboard/proximas-clases';
import { CompositorInicio } from '@/components/asistente/compositor-inicio';
import { formatoEuros } from '@/components/dashboard/ingresos-nuevo';
import type { Ocupacion } from '@/lib/inicio/cifras';
import type { ResumenNuevoProps } from '@/components/dashboard/resumen-nuevo';
import { rutaApp } from '@/lib/enlaces-estudio';
import { enlaceWhatsApp } from '@/lib/decision/mensajes-socia';
import { SOPORTE_WHATSAPP } from '@/lib/soporte';
import { ETIQUETA_ROL } from '@/lib/permisos-reglas';

export interface InicioMovilProps extends ResumenNuevoProps {
  ocupacionHoy: Ocupacion;
  ocupacionSemana: Ocupacion;
  ingresosMes: number;
  cobradoHoy: number;
  /** Primeros pasos, la recomendación, «Tu plan»… lo que esté encendido para este estudio. */
  guia: ReactNode;
}

export function InicioMovil(p: InicioMovilProps) {
  const { visible, verFinanzas, puedeIr } = p;
  const porciento = (o: Ocupacion) => (o.pct === null ? '—' : `${o.pct} %`);
  const router = useRouter();
  const abre = (href: string) => (puedeIr(href.split('?')[0]) ? () => router.push(href) : undefined);
  const [nombre] = p.titulo.split('.');
  const negocio = verFinanzas && puedeIr('/informes');

  return (
    <div className="mv mv-portada" data-tour="resumen-vista" data-testid="resumen-nuevo">
      <Cima />
      <Cifras data-tour="resumen-cifras">
        <Cifra que="Clases" cuanto={p.ocupacionHoy.clases} alPulsar={abre('/calendario')} />
        <Cifra que="Reservas" cuanto={p.ocupacionHoy.ocupadas} alPulsar={abre('/calendario')} />
        <Cifra que="Ocupación hoy" cuanto={porciento(p.ocupacionHoy)} alPulsar={abre('/calendario')} />
        {negocio && <Cifra que="Cobrado hoy" cuanto={<CifraPrivada inline>{formatoEuros(p.cobradoHoy)}</CifraPrivada>} alPulsar={abre('/cobros?tab=cobrado')} />}
        {negocio && <Cifra que="Este mes" cuanto={<CifraPrivada inline>{formatoEuros(p.ingresosMes)}</CifraPrivada>} alPulsar={abre('/informes')} />}
        {verFinanzas && <Cifra que="Recibos sin cobrar" cuanto={p.pendientesTotal} alPulsar={abre('/cobros?tab=pendientes')} />}
        <Cifra que="Ocupación semana" cuanto={porciento(p.ocupacionSemana)} alPulsar={abre('/calendario')} />
        {p.sociasActivas !== null && <Cifra que="Clientes activos" cuanto={p.sociasActivas} alPulsar={abre('/clientas')} />}
        {!!p.sinVenir30d && <Cifra que="Sin venir en 30 días" cuanto={p.sinVenir30d} alPulsar={abre('/clientas?mas=sin_venir_30d')} />}
      </Cifras>

      <div className="mv-lamina">
        <h1>{nombre}. ¿Qué sigue?</h1>
        {!visible('hoy') && <p className="mv-fecha">{p.fecha}</p>}
        <div className="mv-suelto"><CompositorInicio /></div>
        <div className="mv-suelto">{p.avisos}</div>
        {p.bandeja}
        {visible('hoy') && <HoyEnElEstudio nueva />}
        {visible('proximas') && <ProximasClases nueva />}
        <div className="mv-suelto">{p.guia}</div>
      </div>
    </div>
  );
}

/** Mientras la puesta en marcha no esté terminada: la misma portada con sus pasos, como en el ordenador. */
export function PuestaEnMarchaMovil({ children }: { children: ReactNode }) {
  return (
    <div className="mv mv-portada" data-tour="resumen-vista" data-testid="resumen-nuevo" data-inicio-configuracion>
      <Cima />
      <div className="mv-lamina mv-pasos">{children}</div>
    </div>
  );
}

// ─── Arriba, sobre negro ─────────────────────────────────────────────────────────────────────────────────────────

function Cima() {
  const { user, signOut } = useAuth();
  const { studio, instructores } = useCore();
  const { rol } = usePermisos();
  const { dark, setDark } = usePanelTheme();
  const ocultas = useCifrasOcultas();
  const router = useRouter();
  const [hoja, setHoja] = useState<'cuenta' | 'sede' | 'salir' | null>(null);
  const [sedes, setSedes] = useState<SedeSeleccionable[]>([]);
  const [cambiando, setCambiando] = useState(false);
  const [sinLeer, setSinLeer] = useState(0);
  const cerrar = () => setHoja(null);
  const soporte = enlaceWhatsApp(SOPORTE_WHATSAPP, `Hola, soy de ${studio?.nombre ?? 'mi estudio'} y tengo una duda con Tentare:`);

  useEffect(() => {
    let vivo = true;
    if (user) void fetchMisEstudios().then((r) => { if (vivo) setSedes(r); });
    void leerAvisos().then((a) => { if (vivo) setSinLeer(a.filter((x) => !x.readAt).length); }).catch(() => undefined);
    return () => { vivo = false; };
  }, [user]);

  const yo = instructores.find((i) => i.authUserId === user?.id);
  const nombre = yo?.nombre ?? (user?.user_metadata?.nombre as string | undefined) ?? '';
  const estudio = studio?.nombre?.trim() || 'Mi estudio';
  // Su logo; sin él, la inicial.
  const titular = <>
    {studio?.logoUrl
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={studio.logoUrl} alt="" />
      : <i aria-hidden>{estudio.slice(0, 1).toUpperCase()}</i>}
    <span>{estudio}</span>
  </>;
  const elegir = (s: SedeSeleccionable) => {
    cerrar();
    if (!user || s.id === studio?.id || cambiando) return;
    setCambiando(true);
    void irASede(user.id, s.id, s.nombre).then((ok) => { if (!ok) setCambiando(false); });
  };

  return (
    <>
      <header className="mv-cima">
        <button type="button" className="mv-cima-boton" aria-label="Tu cuenta" aria-haspopup="dialog" onClick={() => setHoja('cuenta')}>
          <span className="mv-yo" aria-hidden>{(nombre || user?.email || estudio).slice(0, 2).toUpperCase()}</span>
        </button>
        {sedes.length > 1
          ? <button type="button" className="mv-cima-estudio" aria-label={`Cambiar de sede. Estás en ${estudio}`} aria-haspopup="dialog" aria-busy={cambiando || undefined} onClick={() => setHoja('sede')}>{titular}<ChevronDown size={18} aria-hidden /></button>
          : <p className="mv-cima-estudio">{titular}</p>}
        <Link href="/notificaciones" className="mv-cima-boton" aria-label={sinLeer ? `Avisos, ${sinLeer} sin leer` : 'Avisos'} data-n={sinLeer > 0 ? Math.min(sinLeer, 99) : undefined}><Bell size={24} strokeWidth={2} aria-hidden /></Link>
      </header>
      <TirarParaActualizar />
      <HojaAcciones
        abierta={hoja === 'cuenta'}
        titulo={nombre || estudio}
        sub={[rol && ETIQUETA_ROL[rol]?.label, user?.email].filter(Boolean).join(' · ')}
        alCerrar={cerrar}
        acciones={[
          { texto: 'Mi perfil', icono: UserRound, href: '/mi-perfil' },
          { texto: ocultas ? 'Mostrar cifras' : 'Ocultar cifras', icono: ocultas ? Eye : EyeOff, alElegir: () => cambiarCifrasOcultas(!ocultas) },
          { texto: dark ? 'Modo claro' : 'Modo oscuro', icono: dark ? Sun : Moon, alElegir: () => setDark(!dark) },
          ...(studio?.slug ? [{ texto: 'Ver tu app', icono: ExternalLink, href: rutaApp(studio.slug), externo: true }] : []),
          ...(rol === 'PROPIETARIO' ? [
            { texto: 'Apariencia de tu app', icono: Palette, href: '/configuracion/apariencia' },
            { texto: 'Personalizar tu panel', icono: SlidersHorizontal, href: '/configuracion?tab=panel' },
          ] : []),
          { texto: 'Configuración', icono: Settings, href: '/configuracion' },
          { texto: 'Módulos', icono: LayoutGrid, href: '/explorar-funciones' },
          { texto: 'Centro de ayuda', icono: CircleHelp, href: '/ayuda', externo: true },
          ...(soporte ? [{ texto: 'Hablar con una persona', icono: Headset, href: soporte, externo: true }] : []),
          { texto: 'Cerrar sesión', icono: LogOut, peligro: true, alElegir: () => setHoja('salir') },
        ]}
      />
      <Hoja abierta={hoja === 'sede'} titulo="Cambiar de sede" alCerrar={cerrar}>
        <div role="radiogroup" aria-label="Sedes">
          {sedes.map((s) => (
            <button key={s.id} type="button" role="radio" aria-checked={s.id === studio?.id} className="mv-accion" onClick={() => elegir(s)}>
              <span>{s.nombre}</span>{s.id === studio?.id && <Check size={20} strokeWidth={2.4} aria-hidden />}
            </button>
          ))}
        </div>
      </Hoja>
      <HojaAcciones abierta={hoja === 'salir'} titulo="¿Cerrar sesión?" sub="Para volver a entrar en este dispositivo necesitarás tu contraseña." alCerrar={cerrar}
        acciones={[
          { texto: 'Cerrar sesión', icono: LogOut, peligro: true, alElegir: () => { void signOut().then(() => router.replace('/login')); } },
          { texto: 'Cancelar' },
        ]} />
    </>
  );
}
