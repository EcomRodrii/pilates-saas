'use client';

// «Configuración», como la referencia: secciones con su explicación y filas sueltas. Solo lo que Tentare tiene: los
// avisos y la privacidad son de cada estudio, y no hay selector de idioma ni ranking de entrenamientos que enseñar.
import { useCallback, useState } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { HojaEstudios } from '@/components/app-global/HojaEstudios';
import { AjustesDelIPhone } from '@/components/app-global/AjustesDelIPhone';
import { Marco } from '@/components/app-global/Marco';
import { useCuentaGlobal } from '@/components/app-global/useCuentaGlobal';

export default function Configuracion() {
  const { cuenta, reintentar } = useCuentaGlobal();
  const estado = cuenta === null ? 'cargando' : cuenta === 'error' ? 'error' : 'listo';
  const estudios = cuenta && cuenta !== 'error' ? cuenta.estudios : [];
  const flecha = <ChevronRight size={20} aria-hidden />;
  // Una sola fila por apartado, como la referencia. Con varios estudios se elige en la hoja cuál.
  const [elegir, setElegir] = useState<{ ruta: string } | null>(null);
  const cerrar = useCallback(() => setElegir(null), []);
  const destino = (slug: string, ruta: string) => `/portal/${encodeURIComponent(slug)}/${ruta}`;
  const ajuste = (texto: string, ruta: string) => estudios.length === 1
    ? <Link href={destino(estudios[0].slug, ruta)} className="gl-ajuste"><span>{texto}</span>{flecha}</Link>
    : <button type="button" className="gl-ajuste" onClick={() => setElegir({ ruta })}><span>{texto}</span>{flecha}</button>;
  return (
    <Marco titulo="Configuración" volver="/app/cuenta" activa="cuenta" estado={estado} reintentar={reintentar}>
      {estudios.length > 0 && (
        <>
          <section className="gl-ajustes">
            <h2>Notificaciones</h2>
            <p>Elige qué notificaciones push y emails recibes de tus estudios.</p>
            {ajuste('Gestionar notificaciones', 'perfil/preferencias')}
          </section>
          <section className="gl-ajustes">
            <h2>Privacidad</h2>
            <p>Tus datos y tus permisos en cada estudio.</p>
            {ajuste('Privacidad y datos', 'perfil/privacidad')}
          </section>
          <section className="gl-ajustes">
            <h2>Tu perfil</h2>
            <p>El resto de tus ajustes en cada estudio.</p>
            {ajuste('Abrir mi perfil', 'perfil')}
          </section>
        </>
      )}
      <section className="gl-ajustes">
        <h2>Tus estudios</h2>
        <Link href="/app/buscar" className="gl-ajuste"><span>Añadir un estudio</span>{flecha}</Link>
      </section>
      <AjustesDelIPhone />
      <HojaEstudios abierta={elegir !== null} onCerrar={cerrar}
        estudios={estudios.map((e) => ({ slug: e.slug, nombre: e.nombre, icono: e.icono, color: e.color, ruta: destino(e.slug, elegir?.ruta ?? '') }))} />
    </Marco>
  );
}
