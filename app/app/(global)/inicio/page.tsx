'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Award, Calendar, CalendarDays, ChevronRight } from 'lucide-react';
import { AvatarEstudio } from '@/components/nativo/AvatarEstudio';
import { Marco } from '@/components/app-global/Marco';
import { TirarParaActualizar } from '@/components/student/ui/TirarParaActualizar';
import { HojaEstudios } from '@/components/app-global/HojaEstudios';
import { useCuentaGlobal, type CuentaGlobal } from '@/components/app-global/useCuentaGlobal';
import { CLAVE_ULTIMO_ESTUDIO, rutaDeEntrada } from '@/lib/app-nativa/mis-estudios';
import { diaEnEstudio } from '@/lib/calendario-hora-estudio';
import { horaEstudio, TZ_ESTUDIO } from '@/lib/utils';
import { imagenDeClase } from '@/lib/imagenes-por-defecto';
import { fondo } from '@/components/app-global/foto';
import { saludoDe } from '@/lib/student/saludo';
import { useAhoraMs } from '@/lib/student/use-ahora';
import { useGuardados } from '@/components/app-global/useGuardados';
import { usePedirAvisos } from '@/components/app-global/usePedirAvisos';
import { useValorarTrasClase } from '@/components/app-global/useValorarTrasClase';

const dia = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', timeZone: TZ_ESTUDIO });
const cuandoEs = (iso: string) => {
  const texto = diaEnEstudio(iso) === diaEnEstudio(new Date()) ? 'Hoy' : dia.format(new Date(iso)).replace(',', '');
  return texto.charAt(0).toUpperCase() + texto.slice(1);
};
const recordar = (slug: string) => { try { localStorage.setItem(CLAVE_ULTIMO_ESTUDIO, slug); } catch { /* modo privado */ } };

export default function InicioGlobal() {
  const { cuenta, reintentar, refrescar } = useCuentaGlobal();
  const ahoraMs = useAhoraMs();
  usePedirAvisos();
  useValorarTrasClase(!!cuenta && cuenta !== 'error' && cuenta.completadas > 0);
  const estado = cuenta === null ? 'cargando' : cuenta === 'error' ? 'error' : 'listo';
  const nombre = cuenta && cuenta !== 'error' ? cuenta.nombre : null;
  return (
    <Marco titulo={nombre ? saludoDe(ahoraMs === null ? null : new Date(ahoraMs).getHours(), nombre) : 'Inicio'} activa="inicio" ocultarTitulo estado={estado} reintentar={reintentar}>
      {estado === 'listo' && <TirarParaActualizar onRefrescar={refrescar} />}
      {estado === 'listo' && <Contenido cuenta={cuenta as CuentaGlobal} />}
    </Marco>
  );
}

function Contenido({ cuenta }: { cuenta: CuentaGlobal }) {
  const { estudios, propias, proximas, completadas } = cuenta;
  const porSlug = new Map(estudios.map((e) => [e.slug, e]));
  const guardados = useGuardados().filter((g) => !porSlug.has(g.slug) && !propias.some((p) => p.slug === g.slug));
  const [verEstudios, setVerEstudios] = useState(false);
  const reservas = (slug: string) => `/portal/${encodeURIComponent(slug)}/mis-reservas`;
  const detalle = (c: CuentaGlobal['proximas'][number]) => [porSlug.get(c.slug)?.nombre, c.instructora].filter(Boolean).join(' · ');
  return (
    <>
      <HojaEstudios abierta={verEstudios} onCerrar={() => setVerEstudios(false)}
        estudios={[...estudios.map((e) => ({ slug: e.slug, nombre: e.nombre, icono: e.icono, color: e.color, ruta: rutaDeEntrada(e) })), ...guardados.map((g) => ({ slug: g.slug, nombre: g.nombre, icono: g.icono ?? '', color: g.color, ruta: `/portal/${encodeURIComponent(g.slug)}` }))]} />
      {estudios.length + guardados.length > 0 && (
        <section className="gl-anfitriones">
          <div className="gl-cabeza"><h2>Tus estudios</h2><button type="button" onClick={() => setVerEstudios(true)}>Ver todo</button></div>
          <div className="gl-logos">
            {estudios.map((e) => (
              <Link key={e.slug} href={rutaDeEntrada(e)} data-estudio={e.slug} onClick={() => recordar(e.slug)}>
                <AvatarEstudio icono={e.icono} nombre={e.nombre} color={e.color} lado={64} radio={32} />
                <span>{e.nombre}</span>
              </Link>
            ))}
            {guardados.map((g) => (
              <Link key={g.slug} href={`/portal/${encodeURIComponent(g.slug)}`} data-guardado={g.slug} onClick={() => recordar(g.slug)}>
                <AvatarEstudio icono={g.icono ?? ''} nombre={g.nombre} color={g.color} lado={64} radio={32} />
                <span>{g.nombre}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {estudios.length > 0 && (
        <>
          <h2>Próximamente para ti</h2>
          {proximas.length > 0 ? (
            <ul>
              {proximas.map((c) => (
                <li key={`${c.slug}-${c.inicio}`} className="gl-caja">
                  <Link href={reservas(c.slug)} className="gl-fila" data-proxima onClick={() => recordar(c.slug)}>
                    <i className="gl-mini" style={fondo(imagenDeClase({ nombre: c.clase }))} />
                    <span><b>{c.clase}</b><small>{cuandoEs(c.inicio)} · {horaEstudio(c.inicio)} · {detalle(c)}</small></span>
                    <ChevronRight size={18} aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="gl-caja gl-sinreservas">
              <i aria-hidden><Calendar size={22} strokeWidth={1.8} /></i>
              <p>Por ahora no hay próximas reservas</p>
              <Link href={rutaDeEntrada(estudios[0])} className="gl-boton" onClick={() => recordar(estudios[0].slug)}>Reservar ahora →</Link>
            </div>
          )}
        </>
      )}

      {estudios.length > 0 && (
        <>
          <h2>Reservas anteriores</h2>
          <div className="gl-completadas"><Award size={20} aria-hidden /><span>Reservas completadas</span><b>{completadas}</b></div>
          {completadas === 0 ? (
            <div className="gl-caja gl-sinreservas">
              <i aria-hidden><CalendarDays size={22} strokeWidth={1.8} /></i>
              <p>Todavía no hay reservas anteriores</p>
              <small>Tus reservas anteriores aparecerán aquí.</small>
            </div>
          ) : (
            <Link href={rutaDeEntrada(estudios[0])} className="gl-boton">Reservar ahora →</Link>
          )}
        </>
      )}

      {estudios.length + guardados.length === 0 && (
        <div className="gl-tarjeta">
          <span className="gl-portada" style={fondo('/landing/fotos/reformers-madera-tapizado-negro-plazas-movil-828.webp')} />
          <p className="gl-nota">Tu próximo espacio de bienestar está por descubrir. Busca tu estudio o abre en este móvil el enlace que te haya enviado.</p>
          <Link href="/app/buscar" className="gl-boton">Buscar estudios</Link>
        </div>
      )}

      {propias.length > 0 && (
        <>
          <h2>{propias.length > 1 ? 'Estudios que administras' : 'Tu estudio'}</h2>
          <ul>
            {propias.map((p) => (
              <li key={p.slug}>
                <Link href="/app/gestion" className="gl-fila" data-propio={p.slug}>
                  <AvatarEstudio icono={p.icono} nombre={p.nombre} color={p.color} lado={44} radio={12} />
                  <span><b>{p.nombre}</b><small>Editar cómo se ve y sus clases</small></span>
                  <ChevronRight size={18} aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
