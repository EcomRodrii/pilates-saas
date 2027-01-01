'use client';

// «Más» de Tentare Manager: el menú. Las secciones de esta persona y nada más; para el equipo, también el modo kiosco. El
// instructor tiene además lo de su trabajo, su sede y su cuenta (el equipo, la sede y la cuenta las tiene en «Hoy»).

import { useInterruptor } from '@/lib/estudio/interruptores-cliente';
import { useState } from 'react';
import { CalendarOff, CalendarCheck, Check, CircleHelp, Clock3, Eye, EyeOff, LayoutGrid, LogOut, Settings, type LucideIcon } from 'lucide-react';
import Link from './enlace';
import { useManager } from './contexto';
import { ConfirmarSalida } from './ConfirmarSalida';
import { HojaAcciones } from './hojas';
import { Iniciales, Pantalla } from './piezas';
import { MenuDelPanel } from './DelPanel';
import { useMenuDelEstudio } from './use-menu-del-estudio';
import { useAppManager } from '@/components/app-manager/RaizAppManager';
import { MenuCompleto } from './MenuCompleto';
import { gruposDelPanel } from '@/lib/gestion/menu-panel';
import { AJUSTES_MANAGER, hayKiosco, KIOSCO, seccionesDe } from './pestanas';
import { EMPUJE, FUNDIDO, seccionDeAntes } from './recorrido';
import { useSedes } from './use-sedes';
import { cambiarCifrasOcultas, useCifrasOcultas } from '@/lib/cifras-ocultas';
import { CONFIGURACION_DEL_TELEFONO } from '@/lib/gestion/direcciones';
import { ETIQUETA_ROL, puedeVer } from '@/lib/permisos-reglas';
import { enlaceWhatsApp } from '@/lib/decision/mensajes-socia';
import { SOPORTE_WHATSAPP } from '@/lib/soporte';

const TRABAJO = [
  { href: '/manager/fichar', texto: 'Fichar', Icono: Clock3 },
  { href: '/manager/disponibilidad', texto: 'Disponibilidad', Icono: CalendarCheck },
  { href: '/manager/ausencias', texto: 'Ausencias', Icono: CalendarOff },
];

function Fila({ href, texto, Icono, empuja, actual }: { href: string; texto: string; Icono: LucideIcon; empuja?: boolean; actual?: boolean }) {
  return (
    <li>
      <Link href={href} transitionTypes={empuja ? EMPUJE : FUNDIDO} className="gm-menu-fila" aria-current={actual ? 'true' : undefined}>
        <Icono aria-hidden size={20} /><span className="gm-menu-texto">{texto}</span>
      </Link>
    </li>
  );
}

export function Mas() {
  const { sesion } = useManager();
  const panelMovil = useInterruptor('panelMovil', sesion.studioId);
  const secciones = seccionesDe(sesion);
  const enApp = useAppManager();
  const ocultas = useCifrasOcultas();
  const { menu, cambiarModo } = useMenuDelEstudio(sesion.studioId);
  // De dónde se viene: al abrir el menú, marcada.
  const [estaba] = useState(() => seccionDeAntes(secciones.map((s) => s.href)));

  // El piloto lleva el menú del ordenador entero, con sus iconos: sus pantallas en el teléfono son ya las del panel.
  const entero = menu && sesion.capacidades.equipo && panelMovil;
  if (entero) return (
    <Pantalla clase="gm-menu mv-negro">
      <h1 className="sr-only">Más</h1>
      <MenuCompleto menu={menu} estaba={estaba}>
        {/* Con Configuración en el menú sobra: su pantalla ya lleva a «Este teléfono» (sesión, avisos, borrar la cuenta). */}
        {!puedeVer(sesion.rol, '/configuracion') && <Fila href={CONFIGURACION_DEL_TELEFONO} texto="Este teléfono y tu cuenta" Icono={Settings} empuja />}
        {hayKiosco(sesion) && <Fila {...KIOSCO} empuja />}
        <li>
          <button type="button" className="gm-menu-fila" onClick={() => cambiarCifrasOcultas(!ocultas)}>
            {ocultas ? <Eye aria-hidden size={20} /> : <EyeOff aria-hidden size={20} />}<span className="gm-menu-texto">{ocultas ? 'Mostrar cifras' : 'Ocultar cifras'}</span>
          </button>
        </li>
        {!menu.panelNuevo && (
          <li>
            <button type="button" className="gm-menu-fila" aria-pressed={menu.modo === 'avanzado'} onClick={() => cambiarModo(menu.modo === 'avanzado' ? 'esencial' : 'avanzado')}>
              <LayoutGrid aria-hidden size={20} /><span className="gm-menu-texto">{menu.modo === 'avanzado' ? 'Solo lo esencial' : 'Ver el menú entero'}</span>
            </button>
          </li>
        )}
      </MenuCompleto>
      <Ayuda />
    </Pantalla>
  );

  return (
    <Pantalla clase="gm-menu">
      <h1 className="sr-only">Más</h1>
      <nav className="gm-seccion" aria-label="Secciones">
        <ul className="gm-menu-lista">
          {secciones.map(({ href, texto, Icono }) => <Fila key={href} href={href} texto={texto} Icono={Icono} actual={href === estaba} />)}
          {hayKiosco(sesion) && <Fila {...KIOSCO} empuja />}
        </ul>
      </nav>
      {menu && <MenuDelPanel grupos={gruposDelPanel(sesion, menu, enApp)} />}
      {/* El ojo del panel en el ordenador: aquí, porque ni el teléfono ni la tableta de pie tienen su menú. Si ya están ocultas, siempre. */}
      {sesion.capacidades.equipo && (ocultas || panelMovil) && (
        <button type="button" className="gm-menu-fila" onClick={() => cambiarCifrasOcultas(!ocultas)}>
          {ocultas ? <Eye aria-hidden size={20} /> : <EyeOff aria-hidden size={20} />}<span className="gm-menu-texto">{ocultas ? 'Mostrar cifras' : 'Ocultar cifras'}</span>
        </button>
      )}
      {/* El mismo «Esencial / Todo» del menú del panel (con el panel nuevo manda Módulos y no existe). */}
      {menu && !menu.panelNuevo && sesion.rol !== 'INSTRUCTOR' && (
        <button type="button" className="gm-menu-fila" aria-pressed={menu.modo === 'avanzado'} onClick={() => cambiarModo(menu.modo === 'avanzado' ? 'esencial' : 'avanzado')}>
          <LayoutGrid aria-hidden size={20} /><span className="gm-menu-texto">{menu.modo === 'avanzado' ? 'Solo lo esencial' : 'Ver el menú entero'}</span>
        </button>
      )}
      {sesion.rol === 'INSTRUCTOR' ? <DelInstructor /> : <Ayuda />}
    </Pantalla>
  );
}

/** La misma ayuda que tiene el panel en el ordenador: una persona por WhatsApp, las guías y las novedades. Para quien lleva el estudio. */
function Ayuda() {
  const { sesion } = useManager();
  const [abierta, setAbierta] = useState(false);
  const whatsapp = enlaceWhatsApp(SOPORTE_WHATSAPP, `Hola, soy de ${sesion.estudio || 'mi estudio'} y tengo una duda con Tentare:`);
  const abrir = (href: string) => { window.open(href, '_blank', 'noopener,noreferrer'); };
  return (
    <section className="gm-seccion" aria-label="Ayuda">
      <button type="button" className="gm-menu-fila" aria-haspopup="dialog" onClick={() => setAbierta(true)}>
        <CircleHelp aria-hidden size={20} /><span className="gm-menu-texto">Ayuda</span>
      </button>
      <HojaAcciones
        abierta={abierta}
        titulo="¿Te echamos una mano?"
        sub="Por WhatsApp te responde una persona del equipo."
        alCerrar={() => setAbierta(false)}
        textoCerrar="Cerrar"
        acciones={[
          ...(whatsapp ? [{ texto: 'Escríbenos por WhatsApp', alElegir: () => abrir(whatsapp) }] : []),
          { texto: 'Centro de ayuda', alElegir: () => abrir('/ayuda') },
          { texto: 'Novedades', alElegir: () => abrir('/ayuda/novedades') },
        ]}
      />
    </section>
  );
}

function DelInstructor() {
  const { sesion, salir } = useManager();
  const { sedes, cambiando, error, elegir } = useSedes();
  const [saliendo, setSaliendo] = useState(false);
  return (
    <>
      <section className="gm-seccion" aria-label="Tu trabajo">
        <h2 className="gm-menu-titulo">Tu trabajo</h2>
        <ul className="gm-menu-lista">{TRABAJO.map((t) => <Fila key={t.href} {...t} empuja />)}</ul>
      </section>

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
            <Link href="/manager/perfil" transitionTypes={EMPUJE} className="gm-menu-fila">
              <Iniciales nombre={sesion.nombre || sesion.estudio} cuadrada />
              <span className="gm-menu-texto">
                {sesion.nombre || 'Tu cuenta'}
                <span className="gm-menu-detalle">{[ETIQUETA_ROL[sesion.rol]?.label, sesion.estudio].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="gm-menu-detalle">Editar perfil</span>
            </Link>
          </li>
          <Fila href={AJUSTES_MANAGER} texto="Ajustes" Icono={Settings} empuja />
        </ul>
        <button type="button" className="gm-menu-fila" onClick={() => setSaliendo(true)}><LogOut aria-hidden size={20} /><span className="gm-menu-texto">Cerrar sesión</span></button>
      </section>
      <ConfirmarSalida abierta={saliendo} alCerrar={() => setSaliendo(false)} salir={salir} />
    </>
  );
}
