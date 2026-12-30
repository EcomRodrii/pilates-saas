'use client';

// El Inicio en el teléfono, calcado de la portada de la app de Shopify (diseño aprobado el 30-dic-2026): sobre negro, tu cuenta,
// el estudio y los avisos con las cifras en tira; debajo, la hoja blanca con lo que toca decidir, las clases del día y, después,
// todo lo que tiene el Inicio del ordenador. No calcula ni decide nada nuevo: recibe lo mismo que `ResumenNuevo`.

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Bell, CalendarPlus, Check, ChevronDown, CircleHelp, CreditCard, ExternalLink, Eye, EyeOff, Headset, LayoutGrid, LogOut, MessageCircle, Moon, Package,
  Palette, QrCode, Settings, SlidersHorizontal, Sun, UserPlus, UserRound, type LucideIcon,
} from 'lucide-react';
import { Cifra, Cifras, Fila, FilaConBoton, Hoja, HojaAcciones, Mosaico, Renglon, Seccion, Sello, Tarjeta } from '@/components/movil/piezas';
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
import { useMensajesSinLeerStaff } from '@/lib/mensajeria/use-sin-leer-staff';
import { rutaApp } from '@/lib/enlaces-estudio';
import { enlaceWhatsApp } from '@/lib/decision/mensajes-socia';
import { SOPORTE_WHATSAPP } from '@/lib/soporte';
import { ETIQUETA_ROL } from '@/lib/permisos-reglas';

export interface InicioMovilProps extends ResumenNuevoProps {
  slug: string | null;
  hoy: string;
  ocupacionHoy: Ocupacion;
  ocupacionSemana: Ocupacion;
  ingresosMes: number;
  cobradoHoy: number;
  /** Primeros pasos, la recomendación, «Tu plan»… lo que esté encendido para este estudio. */
  guia: ReactNode;
  graficaIngresos: ReactNode;
  graficaAltas: ReactNode;
  graficaReservas: ReactNode;
}

export function InicioMovil(p: InicioMovilProps) {
  const { visible, verFinanzas, puedeIr } = p;
  const porciento = (o: Ocupacion) => (o.pct === null ? '—' : `${o.pct} %`);
  const router = useRouter();
  const abre = (href: string) => (puedeIr(href.split('?')[0]) ? () => router.push(href) : undefined);
  const [nombre] = p.titulo.split('.');

  return (
    <div className="mv mv-portada" data-tour="resumen-vista" data-testid="resumen-nuevo">
      <Cima />
      <Cifras data-tour="resumen-cifras">
        <Cifra que="Clases" cuanto={p.ocupacionHoy.clases} alPulsar={abre('/calendario')} />
        <Cifra que="Reservas" cuanto={p.ocupacionHoy.ocupadas} alPulsar={abre('/calendario')} />
        <Cifra que="Ocupación hoy" cuanto={porciento(p.ocupacionHoy)} alPulsar={abre('/calendario')} />
        {verFinanzas && <Cifra que="Cobrado hoy" cuanto={<CifraPrivada inline>{formatoEuros(p.cobradoHoy)}</CifraPrivada>} alPulsar={abre('/cobros?tab=cobrado')} />}
        {verFinanzas && <Cifra que="Este mes" cuanto={<CifraPrivada inline>{formatoEuros(p.ingresosMes)}</CifraPrivada>} alPulsar={abre('/informes')} />}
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
        {visible('accion') && p.centroDeControl}
        <Atajos {...p} />
        {verFinanzas && visible('principal') && (p.pendientesTotal > 0 ? p.pagosPendientes : (
          <><Seccion titulo="Te deben" /><Tarjeta><Renglon Icono={Check} texto="Nadie te debe nada ahora mismo" href={puedeIr('/cobros') ? '/cobros' : undefined} /></Tarjeta></>
        ))}
        {verFinanzas && visible('principal') && p.renovaciones.length > 0 && <Renovaciones {...p} />}
        {verFinanzas && visible('ingresos') && p.ventasRecientes}
        <div className="mv-graficas">
          {verFinanzas && visible('ingresos') && p.graficaIngresos}
          {visible('kpis') && p.graficaReservas}
          {visible('kpis') && p.graficaAltas}
          {visible('crecimiento') && p.crecimiento}
          {visible('graficos') && p.graficos}
        </div>
        {visible('principal') && <LoUltimo {...p} />}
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
  const titular = <><i aria-hidden>{estudio.slice(0, 1).toUpperCase()}</i><span>{estudio}</span></>;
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
      <HojaAcciones
        abierta={hoja === 'cuenta'}
        titulo={nombre || estudio}
        sub={[rol && ETIQUETA_ROL[rol]?.label, user?.email].filter(Boolean).join(' · ')}
        alCerrar={cerrar}
        acciones={[
          { texto: 'Mi perfil', icono: UserRound, href: '/mi-perfil' },
          { texto: ocultas ? 'Mostrar cifras' : 'Ocultar cifras', icono: ocultas ? Eye : EyeOff, alElegir: () => cambiarCifrasOcultas(!ocultas) },
          { texto: dark ? 'Modo claro' : 'Modo oscuro', icono: dark ? Sun : Moon, alElegir: () => setDark(!dark) },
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

// ─── Atajos, renovaciones y lo último ────────────────────────────────────────────────────────────────────────────

function Atajos(p: InicioMovilProps) {
  const mensajes = useMensajesSinLeerStaff(p.puedeIr('/mensajeria'));
  const atajos: { href: string; texto: string; Icono: LucideIcon; externo?: boolean; n?: number }[] = [
    ...(p.gestionaClientas ? [{ href: '/clientas?nuevo=1', texto: 'Nuevo cliente', Icono: UserPlus }] : []),
    ...(p.gestionaCalendario ? [{ href: '/calendario?nueva=1', texto: 'Crear clase', Icono: CalendarPlus }] : []),
    ...(p.mueveDinero ? [{ href: '/cobros?nuevo=cobro', texto: 'Cobrar', Icono: CreditCard }] : []),
    ...(p.gestionaCalendario ? [{ href: '/calendario/pase', texto: 'Escanear QR', Icono: QrCode }] : []),
    ...(p.puedeIr('/mensajeria') ? [{ href: '/mensajeria', texto: 'Mensajes', Icono: MessageCircle, n: mensajes }] : []),
    ...(p.puedeIr('/productos') ? [{ href: '/productos', texto: 'Membresías', Icono: Package }] : []),
    ...(p.slug ? [{ href: rutaApp(p.slug), texto: 'Tu app', Icono: ExternalLink, externo: true }] : []),
  ];
  if (atajos.length === 0) return null;
  return (
    <>
      <Seccion titulo="Atajos" />
      <nav className="mv-atajos" aria-label="Atajos">
        {atajos.map(({ href, texto, Icono, externo, n }) => {
          const dentro = <><Icono size={22} aria-hidden /><span>{texto}</span></>;
          return externo
            ? <a key={href} href={href} target="_blank" rel="noreferrer" aria-label={`${texto} (se abre en otra pestaña)`}>{dentro}</a>
            : <Link key={href} href={href} data-n={n || undefined} aria-label={n ? `${texto}, ${n} sin leer` : undefined}>{dentro}</Link>;
        })}
      </nav>
    </>
  );
}

function Renovaciones({ renovaciones, hoy }: InicioMovilProps) {
  return (
    <>
      <Seccion titulo="Cuotas que renuevan" n={renovaciones.length} />
      {renovaciones.map((r) => {
        const dias = Math.round((Date.parse(r.fechaFin) - Date.parse(hoy)) / 86_400_000);
        return (
          <Fila key={r.id} href={`/clientas/${r.socioId}`} mosaico={<Mosaico nombre={r.nombre} />} titulo={r.nombre}
            datos={[r.plan, <Sello key="cuando" tono={dias <= 5 ? 'amarillo' : undefined}>{dias <= 0 ? 'Hoy' : dias === 1 ? 'Mañana' : `En ${dias} días`}</Sello>]}
            derecha={<span className="mv-importe"><CifraPrivada inline>{formatoEuros(r.precio)}</CifraPrivada></span>} />
        );
      })}
    </>
  );
}

function LoUltimo({ actividad, puedeIr }: InicioMovilProps) {
  return (
    <>
      <Seccion titulo="Lo último">{puedeIr('/notificaciones') && <Link href="/notificaciones">Ver todo</Link>}</Seccion>
      {actividad.length === 0 ? <p className="mv-nota">Aquí verás cada reserva, alta y cobro en cuanto pasen.</p> : (
        <Tarjeta rayas>
          {actividad.map((a) => <Renglon key={a.id} texto={a.texto} nota={`${a.etiqueta} · ${a.hace === 'ahora' ? 'ahora' : `hace ${a.hace}`}`} href={a.enlace ?? undefined} />)}
        </Tarjeta>
      )}
    </>
  );
}

/** «Te deben», con su botón de cobrar en cada fila. */
export function DeudasMovil({ filas, total, todas, verTodas }: {
  filas: ReadonlyArray<{ id: string; socioId: string; nombre: string; concepto: string; importe: ReactNode; cobrar: ReactNode }>; total: number; todas?: ReactNode; verTodas: boolean;
}) {
  return (
    <>
      <Seccion titulo="Te deben" n={total}>{verTodas && <Link href="/cobros?tab=pendientes">Ver todo</Link>}</Seccion>
      {filas.map((f) => (
        <FilaConBoton key={f.id} href={`/clientas/${f.socioId}`} mosaico={<Mosaico nombre={f.nombre} />} titulo={f.nombre} datos={[f.concepto, <CifraPrivada key="i" inline>{f.importe}</CifraPrivada>]} derecha={<span className="mv-encima">{f.cobrar}</span>} />
      ))}
      {todas && <div className="mv-encima mv-suelto">{todas}</div>}
    </>
  );
}
