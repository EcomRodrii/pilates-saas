'use client';

import Link from 'next/link';
import { ChevronRight, Plus } from 'lucide-react';
import { AvatarEstudio } from '@/components/nativo/AvatarEstudio';
import { Marco } from '@/components/app-global/Marco';
import { useCuentaGlobal, type CuentaGlobal } from '@/components/app-global/useCuentaGlobal';
import { CLAVE_ULTIMO_ESTUDIO, rutaDeEntrada } from '@/lib/app-nativa/mis-estudios';
import { diaEnEstudio } from '@/lib/calendario-hora-estudio';
import { horaEstudio, TZ_ESTUDIO } from '@/lib/utils';
import { imagenDeClase } from '@/lib/imagenes-por-defecto';
import { fondo } from '@/components/app-global/foto';
import { Novedades } from '@/components/app-global/Novedades';
import { saludoDe } from '@/lib/student/saludo';
import { useAhoraMs } from '@/lib/student/use-ahora';

const dia = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', timeZone: TZ_ESTUDIO });
const cuandoEs = (iso: string) => {
  const texto = diaEnEstudio(iso) === diaEnEstudio(new Date()) ? 'Hoy' : dia.format(new Date(iso)).replace(',', '');
  return texto.charAt(0).toUpperCase() + texto.slice(1);
};
const recordar = (slug: string) => { try { localStorage.setItem(CLAVE_ULTIMO_ESTUDIO, slug); } catch { /* modo privado */ } };

export default function InicioGlobal() {
  const { cuenta, reintentar } = useCuentaGlobal();
  const ahoraMs = useAhoraMs();
  const estado = cuenta === null ? 'cargando' : cuenta === 'error' ? 'error' : 'listo';
  const nombre = cuenta && cuenta !== 'error' ? cuenta.nombre : null;
  return (
    <Marco titulo={nombre ? saludoDe(ahoraMs === null ? null : new Date(ahoraMs).getHours(), nombre) : 'Inicio'} activa="inicio" estado={estado} reintentar={reintentar}>
      {estado === 'listo' && <Contenido cuenta={cuenta as CuentaGlobal} />}
    </Marco>
  );
}

function Contenido({ cuenta }: { cuenta: CuentaGlobal }) {
  const { estudios, propias, proximas } = cuenta;
  const porSlug = new Map(estudios.map((e) => [e.slug, e]));
  const [primera, ...resto] = proximas;
  const reservas = (slug: string) => `/portal/${encodeURIComponent(slug)}/mis-reservas`;
  const detalle = (c: CuentaGlobal['proximas'][number]) => [porSlug.get(c.slug)?.nombre, c.instructora].filter(Boolean).join(' · ');
  return (
    <>
      {estudios.length > 0 && (
        <div className="gl-circulos">
          {estudios.map((e) => (
            <Link key={e.slug} href={rutaDeEntrada(e)} className="gl-circulo" data-estudio={e.slug} onClick={() => recordar(e.slug)}>
              <AvatarEstudio icono={e.icono} nombre={e.nombre} color={e.color} lado={60} radio={30} />
              <span>{e.nombre}</span>
            </Link>
          ))}
          <Link href="/app/buscar" className="gl-circulo">
            <span className="gl-mas"><Plus size={20} strokeWidth={1.6} aria-hidden /></span>
            <span>Buscar</span>
          </Link>
        </div>
      )}

      {primera && (
        <>
          <h2>Tu próximo Me Time</h2>
          <Link href={reservas(primera.slug)} className="gl-tarjeta" data-proxima onClick={() => recordar(primera.slug)}>
            <span className="gl-portada" style={fondo(imagenDeClase({ nombre: primera.clase }))}>
              <em>{cuandoEs(primera.inicio)} · {horaEstudio(primera.inicio)}</em>
            </span>
            <span className="gl-pie">
              <span><b>{primera.clase}</b><small>{detalle(primera)}</small></span>
              <ChevronRight size={18} aria-hidden />
            </span>
          </Link>
        </>
      )}
      {resto.length > 0 && (
        <>
          <h2>Más momentos para ti</h2>
          <ul>
            {resto.map((c) => (
              <li key={`${c.slug}-${c.inicio}`}>
                <Link href={reservas(c.slug)} className="gl-fila" data-proxima onClick={() => recordar(c.slug)}>
                  <i className="gl-mini" style={fondo(imagenDeClase({ nombre: c.clase }))} />
                  <span><b>{c.clase}</b><small>{cuandoEs(c.inicio)} · {horaEstudio(c.inicio)} · {detalle(c)}</small></span>
                  <ChevronRight size={18} aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      {estudios.length > 0 && !primera && (
        <>
          <h2>Hazte un hueco</h2>
          {estudios.map((e) => (
            <Link key={e.slug} href={rutaDeEntrada(e)} className="gl-tarjeta" onClick={() => recordar(e.slug)}>
              {e.foto && <span className="gl-portada" style={fondo(e.foto)} />}
              <span className="gl-pie"><span><b>{e.nombre}</b><small>{e.ciudad}</small></span><span className="gl-pildora">Reservar</span></span>
            </Link>
          ))}
        </>
      )}

      {estudios.length === 0 && (
        <div className="gl-tarjeta">
          <span className="gl-portada" style={fondo('/landing/fotos/reformers-madera-tapizado-negro-plazas-movil-828.webp')} />
          <p className="gl-nota">Tu próximo espacio de bienestar está por descubrir. Busca tu estudio o abre en este móvil el enlace que te haya enviado.</p>
          <Link href="/app/buscar" className="gl-boton">Buscar estudios</Link>
        </div>
      )}

      <Novedades novedades={cuenta.novedades} />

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
