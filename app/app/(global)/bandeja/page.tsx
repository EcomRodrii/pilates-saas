'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { AvatarEstudio } from '@/components/nativo/AvatarEstudio';
import { Marco } from '@/components/app-global/Marco';
import { useCuentaGlobal } from '@/components/app-global/useCuentaGlobal';
import { CLAVE_ULTIMO_ESTUDIO } from '@/lib/app-nativa/mis-estudios';

/** Una conversación por estudio: el hilo es el de la app del estudio, con su sesión y sus permisos. */
export default function BandejaGlobal() {
  const { cuenta, reintentar } = useCuentaGlobal();
  const estado = cuenta === null ? 'cargando' : cuenta === 'error' ? 'error' : 'listo';
  return (
    <Marco titulo="Bandeja de entrada" activa="bandeja" estado={estado} reintentar={reintentar}>
      {cuenta && cuenta !== 'error' && (cuenta.estudios.length > 0 ? (
        <ul>
          {cuenta.estudios.map((e) => (
            <li key={e.slug}>
              <Link
                href={`/portal/${encodeURIComponent(e.slug)}/mensajes`} className="gl-fila" data-conversacion={e.slug}
                onClick={() => { try { localStorage.setItem(CLAVE_ULTIMO_ESTUDIO, e.slug); } catch { /* modo privado */ } }}
              >
                <AvatarEstudio icono={e.icono} nombre={e.nombre} color={e.color} lado={48} radio={24} />
                <span><b>{e.nombre}</b><small>Escribe a tu estudio</small></span>
                <ChevronRight size={18} aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="gl-vacio">
          <p><b>Aún no hay mensajes</b></p>
          <p className="gl-suave">Cuando estés en un estudio podrás escribirle desde aquí.</p>
          <Link href="/app/buscar" className="gl-boton">Buscar estudios</Link>
        </div>
      ))}
    </Marco>
  );
}
