'use client';

// «Configuración», como la referencia: secciones con su explicación y filas sueltas. Solo lo que Tentare tiene: los
// avisos y la privacidad son de cada estudio, y no hay selector de idioma ni ranking de entrenamientos que enseñar.
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Marco } from '@/components/app-global/Marco';
import { useCuentaGlobal } from '@/components/app-global/useCuentaGlobal';

export default function Configuracion() {
  const { cuenta, reintentar } = useCuentaGlobal();
  const estado = cuenta === null ? 'cargando' : cuenta === 'error' ? 'error' : 'listo';
  const estudios = cuenta && cuenta !== 'error' ? cuenta.estudios : [];
  const flecha = <ChevronRight size={20} aria-hidden />;
  // Con varios estudios hay que decir de cuál es cada ajuste; con uno, sobra.
  const porEstudio = (texto: string, ruta: string) => estudios.map((e) => (
    <Link key={e.slug} href={`/portal/${encodeURIComponent(e.slug)}/${ruta}`} className="gl-ajuste">
      <span>{texto}</span>
      {estudios.length > 1 && <em>{e.nombre}</em>}
      {flecha}
    </Link>
  ));
  return (
    <Marco titulo="Configuración" volver="/app/cuenta" activa="cuenta" estado={estado} reintentar={reintentar}>
      {estudios.length > 0 && (
        <>
          <section className="gl-ajustes">
            <h2>Notificaciones</h2>
            <p>Elige qué avisos y correos recibes de tus estudios.</p>
            {porEstudio('Gestionar notificaciones', 'perfil/preferencias')}
          </section>
          <section className="gl-ajustes">
            <h2>Privacidad</h2>
            <p>Tus datos y tus permisos en cada estudio.</p>
            {porEstudio('Privacidad y datos', 'perfil/privacidad')}
          </section>
          <section className="gl-ajustes">
            <h2>Tu perfil</h2>
            <p>El resto de tus ajustes en cada estudio.</p>
            {porEstudio('Abrir mi perfil', 'perfil')}
          </section>
        </>
      )}
      <section className="gl-ajustes">
        <h2>Tus estudios</h2>
        <Link href="/app/buscar" className="gl-ajuste"><span>Añadir un estudio</span>{flecha}</Link>
      </section>
    </Marco>
  );
}
