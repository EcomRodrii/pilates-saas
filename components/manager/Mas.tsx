'use client';

// «Más» de Tentare Manager: el menú. Todas las secciones del panel que ve esta persona (con las que el estudio ha elegido
// en Módulos), el kiosco de la puerta, lo propio del instructor, la sede, la cuenta y salir.

import { useId, useState, type ElementType } from 'react';
import { CalendarOff, CalendarCheck, Check, ChevronDown, CircleHelp, Clock3, CreditCard, LogOut, Settings, Sparkles, TabletSmartphone } from 'lucide-react';
import Link from './enlace';
import { useManager } from './contexto';
import { ConfirmarSalida } from './ConfirmarSalida';
import { Iniciales, Pantalla } from './piezas';
import { MENU_MANAGER, pestanasDe } from './pestanas';
import { EMPUJE, FUNDIDO } from './recorrido';
import { useConAsistente, useMenuDelEquipo, useSinLeer } from './use-menu';
import { useSedes } from './use-sedes';
import { textoPrueba } from './use-bloqueo';
import { vistasDeLaBarra, type Destino } from '@/lib/gestion/menu-panel';
import { ETIQUETA_ROL } from '@/lib/permisos-reglas';

const TRABAJO = [
  { href: '/manager/fichar', texto: 'Fichar', Icono: Clock3 },
  { href: '/manager/disponibilidad', texto: 'Disponibilidad', Icono: CalendarCheck },
  { href: '/manager/ausencias', texto: 'Ausencias', Icono: CalendarOff },
];

/** Una sección. Con otras vistas, se abre debajo; sin ellas, lleva. */
function FilaSeccion({ href, texto, Icono, hijos = [], detalle, abierta, alAbrir }: Destino & {
  Icono: ElementType; hijos?: readonly Destino[]; detalle?: string; abierta: boolean; alAbrir: () => void;
}) {
  const id = useId();
  const dentro = <><Icono aria-hidden size={20} /><span className="gm-menu-texto">{texto}</span>{detalle && <span className="gm-menu-aviso">{detalle}</span>}</>;
  if (hijos.length === 0) return <li><Link href={href} transitionTypes={FUNDIDO} className="gm-menu-fila">{dentro}</Link></li>;
  return (
    <li>
      <button type="button" className="gm-menu-fila" aria-expanded={abierta} aria-controls={id} onClick={alAbrir}>
        {dentro}<ChevronDown aria-hidden size={18} className="gm-menu-flecha" />
      </button>
      <div id={id} className="gm-menu-vistas" data-abierta={abierta || undefined} inert={!abierta}>
        <ul>{hijos.map((h) => <li key={h.href}><Link href={h.href} transitionTypes={FUNDIDO} className="gm-menu-fila">{h.texto}</Link></li>)}</ul>
      </div>
    </li>
  );
}

export function Mas() {
  const { sesion, prueba, salir } = useManager();
  const { sedes, cambiando, error, elegir } = useSedes();
  const [saliendo, setSaliendo] = useState(false);
  const instructor = sesion.rol === 'INSTRUCTOR';
  const grupos = useMenuDelEquipo();
  const vistas = vistasDeLaBarra(sesion.rol);
  const sinLeer = useSinLeer();
  const conAsistente = useConAsistente();
  // Una sola abierta: el menú no crece sin fin.
  const [abierta, setAbierta] = useState<string | null>(null);
  const alAbrir = (cual: string) => () => setAbierta((a) => (a === cual ? null : cual));
  // Lo que no tiene grupo en el panel va con las secciones de siempre.
  const sueltas = grupos.filter((g) => !g.titulo).flatMap((g) => g.secciones);

  const yo = (
    <>
      <Iniciales nombre={sesion.nombre || sesion.estudio} cuadrada />
      <span className="gm-menu-texto">
        {sesion.nombre || 'Tu cuenta'}
        <span className="gm-menu-detalle">{[ETIQUETA_ROL[sesion.rol]?.label, sesion.estudio].filter(Boolean).join(' · ')}</span>
      </span>
    </>
  );

  return (
    <Pantalla clase="gm-menu">
      <h1 className="sr-only">Más</h1>
      <nav className="gm-seccion" aria-label="Secciones">
        <ul className="gm-menu-lista">
          {pestanasDe(sesion).filter((p) => p.href !== MENU_MANAGER).map(({ href, texto, Icono }) => (
            <FilaSeccion
              key={href} href={href} texto={texto} Icono={Icono} abierta={abierta === href} alAbrir={alAbrir(href)}
              hijos={vistas[href]?.length ? [{ href, texto }, ...vistas[href]] : []}
            />
          ))}
          {sueltas.map((s) => <FilaSeccion key={s.href} {...s} abierta={abierta === s.href} alAbrir={alAbrir(s.href)} />)}
          {conAsistente && <FilaSeccion href="/asistente" texto="Pregúntale a Tentare" Icono={Sparkles} abierta={false} alAbrir={() => {}} />}
        </ul>
      </nav>

      {grupos.filter((g) => g.titulo).map((g) => (
        <section key={g.titulo} className="gm-seccion" aria-label={g.titulo ?? undefined}>
          <h2 className="gm-menu-titulo">{g.titulo}</h2>
          <ul className="gm-menu-lista">
            {g.secciones.map((s) => (
              <FilaSeccion
                key={s.href} {...s} abierta={abierta === s.href} alAbrir={alAbrir(s.href)}
                detalle={s.href === '/mensajeria' && sinLeer > 0 ? `${sinLeer} sin leer` : undefined}
              />
            ))}
          </ul>
        </section>
      ))}

      {sesion.capacidades.equipo && sesion.qrAcceso && (
        <section className="gm-seccion" aria-label="Recepción">
          <h2 className="gm-menu-titulo">Recepción</h2>
          <ul className="gm-menu-lista">
            <li><Link href="/manager/kiosco" transitionTypes={EMPUJE} className="gm-menu-fila"><TabletSmartphone aria-hidden size={20} /><span className="gm-menu-texto">Modo kiosco</span></Link></li>
          </ul>
        </section>
      )}

      {instructor && (
        <section className="gm-seccion" aria-label="Tu trabajo">
          <h2 className="gm-menu-titulo">Tu trabajo</h2>
          <ul className="gm-menu-lista">
            {TRABAJO.map(({ href, texto, Icono }) => (
              <li key={href}><Link href={href} transitionTypes={EMPUJE} className="gm-menu-fila"><Icono aria-hidden size={20} /><span className="gm-menu-texto">{texto}</span></Link></li>
            ))}
          </ul>
        </section>
      )}

      {sedes.length > 1 && (
        <section className="gm-seccion" aria-label="Sede">
          <h2 className="gm-menu-titulo">Sede</h2>
          <ul className="gm-menu-lista">
            {sedes.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className="gm-menu-fila"
                  aria-pressed={s.id === sesion.studioId}
                  aria-busy={cambiando === s.id || undefined}
                  disabled={cambiando != null}
                  onClick={() => void elegir(s)}
                >
                  <Iniciales nombre={s.nombre} cuadrada />
                  <span className="gm-menu-texto">{s.nombre}</span>
                  {s.id === sesion.studioId && <Check aria-hidden size={18} />}
                </button>
              </li>
            ))}
          </ul>
          {error && <p role="alert" className="gm-nota" data-error>{error}</p>}
        </section>
      )}

      <section className="gm-seccion" aria-label="Tu cuenta">
        <h2 className="gm-menu-titulo">Tu cuenta</h2>
        <ul className="gm-menu-lista">
          <li>
            {instructor
              ? <Link href="/manager/perfil" transitionTypes={EMPUJE} className="gm-menu-fila">{yo}<span className="gm-menu-detalle">Editar perfil</span></Link>
              : <Link href="/mi-perfil" transitionTypes={EMPUJE} className="gm-menu-fila">{yo}</Link>}
          </li>
          {prueba && <li><Link href="/configuracion?tab=plan" transitionTypes={EMPUJE} className="gm-menu-fila"><CreditCard aria-hidden size={20} /><span className="gm-menu-texto">Elige tu plan</span><span className="gm-menu-aviso">{textoPrueba(prueba)}</span></Link></li>}
          <li><Link href="/manager/ajustes" transitionTypes={EMPUJE} className="gm-menu-fila"><Settings aria-hidden size={20} /><span className="gm-menu-texto">Ajustes</span></Link></li>
          <li><Link href="/ayuda" target="_blank" className="gm-menu-fila"><CircleHelp aria-hidden size={20} /><span className="gm-menu-texto">Ayuda</span></Link></li>
        </ul>
        <button type="button" className="gm-menu-fila" onClick={() => setSaliendo(true)}><LogOut aria-hidden size={20} /><span className="gm-menu-texto">Cerrar sesión</span></button>
      </section>
      <ConfirmarSalida abierta={saliendo} alCerrar={() => setSaliendo(false)} salir={salir} />
    </Pantalla>
  );
}
