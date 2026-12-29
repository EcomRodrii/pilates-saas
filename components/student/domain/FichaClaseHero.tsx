'use client';

import { useEffect, type ReactNode } from 'react';
import { useEstudio } from '@/components/student/contexto';
import { useVolver } from '@/components/student/shell/volver';
import { estiloBarraDeEstado } from '@/lib/nativo/puente';
import { vigilarTintaSobreFoto } from '@/lib/nativo/barra-de-estado';
import { estiloPorId } from '@/lib/student/apariencia';
import type { Clase } from '@/lib/student/tipos';
import { Foto } from '@/components/student/ui/Foto';
import { Icono } from '@/components/student/ui/Icono';

/**
 * Los controles de la ficha: botones de cristal sobre un velo oscuro que no se mueve. Al bajar, la foto, el mapa y el texto
 * pasan por debajo; no sale ninguna barra. El velo es lo que deja leer la hora y la batería sobre cualquier cosa.
 */
function BarraDeLaFicha({ derecha }: { derecha?: ReactNode }) {
  const volver = useVolver();
  return (
    <div className="ficha-barra va-detras">
      <button type="button" onClick={volver} aria-label="Volver" className="tap tap--icono ficha-barra__boton">
        <Icono nombre="chevron-izquierda" tamano={26} grosor={2.4} />
      </button>
      {derecha && <div className="ficha-barra__derecha">{derecha}</div>}
    </div>
  );
}

/**
 * La cabecera con foto de la ficha de una clase (`/reservar/[claseId]`; `/clases-fijas/[sesionId]` ya solo redirige
 * aquí). P10 (5-oct-2026): SOLO la foto, entera, con volver y lo de la derecha (favorita y compartir) encima. El título,
 * el nivel y el logo van debajo, en la página: sobre la foto tapaban justo lo que la foto enseña, y su legibilidad
 * dependía de la foto que subiera cada estudio.
 *
 * Va con `StudentShell headerTransparente sinCabecera`: la foto sube hasta arriba y SIN la barra del estudio encima
 * (decisión del fundador, 6-oct-2026): una sola fila de controles sobre la foto, no dos. Por eso la tinta de la barra
 * de estado de iOS la pone esta pieza, que es la que ahora está debajo de la hora y la batería.
 */
export function FichaClaseHero({ clase, derecha, tapada = false }: {
  clase: Pick<Clase, 'fotoUrl'> & Partial<Pick<Clase, 'tipo' | 'nombre'>>;
  derecha?: ReactNode;
  /** Hay una pantalla completa encima (la «Reserva»): lo que hay bajo la hora ya no es la foto. */
  tapada?: boolean;
}) {
  // La píldora del tipo sobre la foto (maqueta de oct-2026: «Reformer» sobre «Pilates Reformer»). Solo si dice algo que
  // el título no dice: hoy el nombre de la clase ES el de su tipo, y repetirlo encima no aporta nada.
  const pildora = clase.tipo && clase.nombre && clase.tipo.trim().toLowerCase() !== clase.nombre.trim().toLowerCase() ? clase.tipo : null;
  const { estudio } = useEstudio();
  const fondoOscuro = estiloPorId(estudio.apariencia.estilo).oscuro === true;
  // Letras claras siempre: el velo oscuro de arriba no se va al bajar. Con la «Reserva» encima, las del fondo. Solo hace
  // algo dentro de la app.
  useEffect(() => vigilarTintaSobreFoto({
    fondoOscuro,
    sobreFoto: () => !tapada,
    aplicar: (tinta) => { void estiloBarraDeEstado(tinta); },
    ventana: window,
  }), [fondoOscuro, tapada]);
  return (
    <>
      {/* ⚠️ Fondo oscuro (`.ficha-heroe`): `clase.fotoUrl` puede no cargar, y sin tinta detrás el hueco quedaba crema. */}
      <section data-testid="ficha-heroe" className="ficha-heroe va-detras">
        <Foto
          src={clase.fotoUrl}
          ancho={640}
          alto={290}
          sizes="(min-width:1024px) 1040px, (min-width:768px) 640px, 100vw"
          prioritaria
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
        />
        {pildora && <span className="pildora-foto" style={{ position: 'absolute', left: 16, bottom: 12, fontSize: 'var(--t-small)', fontWeight: 700 }}>{pildora}</span>}
      </section>
      {/* Fuera de la foto: dentro se irían con ella al bajar. */}
      <BarraDeLaFicha derecha={derecha} />
    </>
  );
}

/** La ficha mientras se lee la clase: «Volver» ya funciona, y cada bloque está donde estará lo suyo. */
export function FichaCargando() {
  return (
    <>
      <span aria-hidden className="ficha-heroe ficha-heroe--espera"><i className="skel" /></span>
      <BarraDeLaFicha />
      <div className="ficha ficha--espera" aria-busy>
        <p role="status" className="sr-only">Cargando la clase…</p>
        <i className="skel" style={{ width: 110, height: 10 }} />
        <i className="skel" style={{ width: '62%', height: 24, marginBottom: 6 }} />
        {['58%', '40%', '74%', '46%'].map((ancho) => (
          <span key={ancho} aria-hidden><i className="skel" /><i className="skel" style={{ width: ancho }} /></span>
        ))}
        <i className="skel" style={{ height: 185, borderRadius: 16, marginTop: 6 }} />
        <i className="skel" style={{ width: '34%', height: 20, marginTop: 12 }} />
        <i className="skel" style={{ height: 52 }} />
        <i className="skel" style={{ width: '28%', height: 20, marginTop: 12 }} />
        <i className="skel" style={{ height: 52 }} />
      </div>
    </>
  );
}
