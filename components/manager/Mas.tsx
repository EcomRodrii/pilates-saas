'use client';

// «Más» de Tentare Manager: el menú. Las secciones, lo de quien lleva el estudio, el kiosco de la puerta, lo propio del instructor, cambiar de sede, ir al panel
// completo (lo estructural y avanzado se queda allí) y cerrar sesión.

import { useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, CalendarOff, CalendarCheck, Check, Clock3, LogOut, Settings, TabletSmartphone } from 'lucide-react';
import { useManager } from './contexto';
import { ConfirmarSalida } from './ConfirmarSalida';
import { Iniciales, Pantalla } from './piezas';
import { MENU_MANAGER, pestanasDe, seccionesDelEstudio } from './pestanas';
import { EMPUJE, FUNDIDO } from './recorrido';
import { useSedes } from './use-sedes';
import { ETIQUETA_ROL } from '@/lib/permisos-reglas';

const TRABAJO = [
  { href: '/manager/fichar', texto: 'Fichar', Icono: Clock3 },
  { href: '/manager/disponibilidad', texto: 'Disponibilidad', Icono: CalendarCheck },
  { href: '/manager/ausencias', texto: 'Ausencias', Icono: CalendarOff },
];

export function Mas() {
  const { sesion, salir } = useManager();
  const { sedes, cambiando, error, elegir } = useSedes();
  const [saliendo, setSaliendo] = useState(false);
  const instructor = sesion.rol === 'INSTRUCTOR';
  const estudio = seccionesDelEstudio(sesion);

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
            <li key={href}><Link href={href} transitionTypes={FUNDIDO} className="gm-menu-fila"><Icono aria-hidden size={20} /><span className="gm-menu-texto">{texto}</span></Link></li>
          ))}
        </ul>
      </nav>

      {estudio.length > 0 && (
        <section className="gm-seccion" aria-label="Tu estudio">
          <h2 className="gm-menu-titulo">Tu estudio</h2>
          <ul className="gm-menu-lista">
            {estudio.map(({ href, texto, Icono }) => (
              <li key={href}><Link href={href} transitionTypes={FUNDIDO} className="gm-menu-fila"><Icono aria-hidden size={20} /><span className="gm-menu-texto">{texto}</span></Link></li>
            ))}
          </ul>
        </section>
      )}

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
              : <div className="gm-menu-fila">{yo}</div>}
          </li>
          <li><Link href="/manager/ajustes" transitionTypes={EMPUJE} className="gm-menu-fila"><Settings aria-hidden size={20} /><span className="gm-menu-texto">Ajustes</span></Link></li>
          {/* En la app de iOS no se salta al panel: allí hay pantallas de compra que Apple no deja enseñar. */}
          {sesion.capacidades.abrirPanel && (
            <li data-fuera-manager><a href="/dashboard" className="gm-menu-fila"><ArrowUpRight aria-hidden size={20} /><span className="gm-menu-texto">Abrir el panel completo</span></a></li>
          )}
        </ul>
        <button type="button" className="gm-menu-fila" onClick={() => setSaliendo(true)}><LogOut aria-hidden size={20} /><span className="gm-menu-texto">Cerrar sesión</span></button>
      </section>
      <ConfirmarSalida abierta={saliendo} alCerrar={() => setSaliendo(false)} salir={salir} />
    </Pantalla>
  );
}
