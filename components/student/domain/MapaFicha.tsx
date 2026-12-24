'use client';

import { useMemo, useState } from 'react';
import { MapaEstudios, TOKEN_MAPA } from '@/components/app-global/MapaEstudios';
import { Icono } from '@/components/student/ui/Icono';
import { estudioParaMapa } from '@/lib/student/mapa-ficha';

// El mapa de la ficha de la clase: el de Apple con el pin del estudio. Es una vista, no se arrastra: tocarlo
// abre Mapas. Sin token, sin poder cargar MapKit o sin situar la dirección, queda el recuadro con el pin.
export function MapaFicha({ estudio, alTocar }: {
  estudio: { slug: string; nombre: string; direccion: string; ciudad: string };
  alTocar: () => void;
}) {
  const { slug, nombre, direccion, ciudad } = estudio;
  // Memorizado: MapaEstudios rehace el mapa cuando cambia la lista.
  const lista = useMemo(() => estudioParaMapa(TOKEN_MAPA, { slug, nombre, direccion, ciudad }), [slug, nombre, direccion, ciudad]);
  const [sinMapa, setSinMapa] = useState(false);
  const vivo = lista.length > 0 && !sinMapa;
  return (
    <div className={vivo ? 'ficha__mapa ficha__mapa--vivo' : 'ficha__mapa'} aria-hidden onClick={alTocar}>
      {vivo ? (
        // `inert`: es una vista. Sin él, el enlace legal de Apple recibía el foco dentro de algo oculto a lectores.
        <div inert>
          <MapaEstudios
            clase="ficha__mapa-lienzo" estudios={lista} visibles={[slug]} yo={null}
            alElegir={() => {}} alFallar={() => setSinMapa(true)}
            alSituar={(sitios) => { if (!sitios[slug]) setSinMapa(true); }}
          />
        </div>
      ) : (
        <span className="ficha__pin"><Icono nombre="ubicacion" tamano={20} /></span>
      )}
    </div>
  );
}
