'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, ChevronLeft, Compass, Heart, UserRound } from 'lucide-react';
import { esAppNativa, estiloBarraDeEstado } from '@/lib/nativo/puente';
import { tintaBarraDeEstado } from '@/lib/nativo/barra-de-estado';
import { guardarPreferencias, leerPreferencias, SIN_PREFERENCIAS, type Preferencias } from '@/lib/descubrir/preferencias';
import { diaEnEstudio } from '@/lib/calendario-hora-estudio';
import { horaEstudio, TZ_ESTUDIO } from '@/lib/utils';

/** La línea de horario de la marca: lo hecho en degradado, el «ahora» en magenta, lo que falta punteado. */
export function Linea({ pct }: { pct: number }) {
  return (
    <span className="dsc-linea" aria-hidden>
      <i className="dsc-hecho" style={{ width: `${pct}%` }} />
      <i className="dsc-pendiente" style={{ left: `${pct}%` }} />
      <b style={{ left: `${pct}%` }} />
    </span>
  );
}

export function Atras({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="dsc-ib" onClick={onClick} aria-label="Volver">
      <ChevronLeft size={18} strokeWidth={1.75} />
    </button>
  );
}

export function Flecha() {
  return <ArrowRight size={18} strokeWidth={1.75} aria-hidden />;
}

export function Barra({ activa }: { activa: 'descubrir' | 'favoritos' }) {
  const items = [
    { id: 'descubrir', href: '/app/descubrir', nombre: 'Descubrir', Icono: Compass },
    { id: 'favoritos', href: '/app/descubrir?v=favoritos', nombre: 'Favoritos', Icono: Heart },
    { id: 'estudio', href: '/app', nombre: 'Mi estudio', Icono: UserRound },
  ];
  return (
    <nav className="dsc-barra" aria-label="Principal">
      {items.map(({ id, href, nombre, Icono }) => (
        <Link key={id} href={href} aria-current={id === activa ? 'page' : undefined}
          onClick={id === 'estudio' ? () => { guardarPreferencias({ modo: 'estudio' }); } : undefined}>
          <Icono size={20} strokeWidth={1.75} aria-hidden />
          <span>{nombre}</span>
        </Link>
      ))}
    </nav>
  );
}

/** Las preferencias del móvil; `null` hasta leerlas (en el servidor no las hay). */
export function usePreferencias(): [Preferencias | null, (cambios: Partial<Preferencias>) => void] {
  const [prefs, setPrefs] = useState<Preferencias | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage solo existe en el navegador.
    setPrefs(typeof window === 'undefined' ? SIN_PREFERENCIAS : leerPreferencias());
  }, []);
  return [prefs, (cambios) => setPrefs(guardarPreferencias(cambios))];
}

/** Letras claras en la barra de estado del iPhone mientras arriba hay una foto. */
export function useBarraSobreFoto(sobreFoto: boolean) {
  useEffect(() => {
    if (!sobreFoto || !esAppNativa()) return;
    void estiloBarraDeEstado(tintaBarraDeEstado({ fondoOscuro: false, sobreFoto: true }));
    return () => { void estiloBarraDeEstado(tintaBarraDeEstado({ fondoOscuro: false })); };
  }, [sobreFoto]);
}

const diaCorto = new Intl.DateTimeFormat('es-ES', { weekday: 'short', timeZone: TZ_ESTUDIO });

/** «18:00» si es hoy; «mié 18:00» si no. */
export function cuando(iso: string, ahora: Date = new Date()): string {
  const hora = horaEstudio(iso);
  return diaEnEstudio(iso) === diaEnEstudio(ahora) ? hora : `${diaCorto.format(new Date(iso)).replace('.', '')} ${hora}`;
}
