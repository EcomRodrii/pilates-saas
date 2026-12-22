'use client';

// La ficha de un estudio: quién es y sus clases. Tocar una abre la clase en su app, que es quien
// decide: pide entrar o unirte si hace falta, y vuelve a esa misma clase.
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ChevronLeft, MapPin } from 'lucide-react';
import { AvatarEstudio } from '@/components/nativo/AvatarEstudio';
import { Marco } from '@/components/app-global/Marco';
import { fondo } from '@/components/app-global/foto';
import { Novedades } from '@/components/app-global/Novedades';
import { BotonCompartirEstudio, BotonSeguir } from '@/components/app-global/Seguir';
import { imagenDeClase } from '@/lib/imagenes-por-defecto';
import { monogramaDeEstudio } from '@/lib/monograma-estudio';
import { textoSeguidores, type ClaseFicha, type FichaEstudio } from '@/lib/descubrir/modelo';
import { useSeguir } from '@/lib/student/use-seguir';
import { AvisoAlSeguir } from '@/components/app-global/AceptarYGuardar';
import { etiquetaSeAbre } from '@/lib/reservar/apertura-texto';
import { diaEnEstudio } from '@/lib/calendario-hora-estudio';
import { horaEstudio, TZ_ESTUDIO } from '@/lib/utils';

const corto = new Intl.DateTimeFormat('es-ES', { weekday: 'short', timeZone: TZ_ESTUDIO });
const numero = new Intl.DateTimeFormat('es-ES', { day: 'numeric', timeZone: TZ_ESTUDIO });

function plazas(c: ClaseFicha): string {
  if (c.abreEl) return etiquetaSeAbre(c.abreEl);
  if (c.libres <= 0) return 'Completa';
  return c.libres === 1 ? '1 plaza' : `${c.libres} plazas`;
}

export default function FichaDeBuscar() {
  const r = useRouter();
  const slug = String(useParams()?.slug ?? '');
  const [datos, setDatos] = useState<FichaEstudio | 'error' | 'no' | null>(null);
  const [elegido, setElegido] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      const res = await fetch(`/api/public/app/descubrir/${encodeURIComponent(slug)}`);
      if (res.status === 404) { setDatos('no'); return; }
      const d = res.ok ? (await res.json()) as FichaEstudio : null;
      setDatos(d?.estudio && Array.isArray(d.clases) ? d : 'error');
    } catch {
      setDatos('error');
    }
  }, [slug]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- La carga es asíncrona.
  useEffect(() => { void cargar(); }, [cargar]);

  // Quien llega con un enlace directo no tiene a dónde «volver».
  const volver = () => (window.history.length > 1 ? r.back() : r.push('/app/buscar'));
  const ficha = datos && typeof datos === 'object' ? datos : null;
  const seguir = useSeguir(slug, ficha?.estudio.seguidores, { alta: true });
  const dias = new Map<string, ClaseFicha[]>();
  for (const c of ficha?.clases ?? []) dias.set(diaEnEstudio(c.inicio), [...(dias.get(diaEnEstudio(c.inicio)) ?? []), c]);
  const estado = datos === null ? 'cargando' : datos === 'error' ? 'error' : 'listo';
  const dia = elegido && dias.has(elegido) ? elegido : [...dias.keys()][0] ?? null;
  const e = ficha?.estudio;
  const direccion = [e?.direccion, e?.ciudad].filter(Boolean).join(' · ');

  return (
    <Marco activa="inicio" estado={estado} conFoto={Boolean(ficha)} reintentar={() => { setDatos(null); void cargar(); }}>
      {!ficha && <button type="button" className="gl-atras" onClick={volver}><ChevronLeft size={18} aria-hidden /> Atrás</button>}
      {datos === 'no' && <p className="gl-nota">Este estudio no está disponible en la app.</p>}
      {e && (
        <>
          <div className="gl-cubierta" style={e.foto ? fondo(e.foto) : { background: monogramaDeEstudio(e.nombre, e.color).fondo }}>
            <button type="button" aria-label="Atrás" onClick={volver}><ChevronLeft size={22} aria-hidden /></button>
          </div>
          <div className="gl-quien">
            <AvatarEstudio icono={e.icono ?? ''} nombre={e.nombre} color={e.color} lado={72} radio={36} />
            <h1>{e.nombre}</h1>
            {seguir.seguidores !== null && <small className="gl-seguidores">{textoSeguidores(seguir.seguidores)}</small>}
            {direccion && (
              <a href={`https://maps.apple.com/?q=${encodeURIComponent(`${e.nombre}, ${direccion}`)}`} target="_blank" rel="noreferrer">
                <MapPin size={14} aria-hidden /> {direccion}
              </a>
            )}
            {e.descripcion && <p>{e.descripcion}</p>}
            <div className="gl-acciones">
              <BotonSeguir s={seguir} className="gl-contorno" />
              <Link href={`/app?estudio=${encodeURIComponent(slug)}`} className="gl-contorno">Ya voy a este estudio</Link>
              <BotonCompartirEstudio slug={slug} nombre={e.nombre} className="gl-contorno" />
            </div>
            {seguir.estado === false && <AvisoAlSeguir estudio={{ slug, nombre: e.nombre }} />}
          </div>

          {!dia && (
            <p className="gl-nota">
              No ha publicado clases para las próximas dos semanas.
              <Link href={`/reservar/${encodeURIComponent(slug)}`} className="gl-enlace">Ver su página</Link>
            </p>
          )}
          {dia && (
            <>
              <div className="gl-dias" role="group" aria-label="Día">
                {[...dias.entries()].map(([d, clases]) => (
                  <button key={d} type="button" data-dia={d} aria-pressed={d === dia} onClick={() => setElegido(d)}>
                    <span>{d === diaEnEstudio(new Date()) ? 'Hoy' : corto.format(new Date(clases[0].inicio)).replace('.', '')}</span>
                    <b>{numero.format(new Date(clases[0].inicio))}</b>
                  </button>
                ))}
              </div>
              <ul>
                {dias.get(dia)!.map((c) => (
                  <li key={c.id}>
                    <Link href={`/portal/${encodeURIComponent(slug)}/reservar/${encodeURIComponent(c.id)}`} className="gl-fila gl-clase" data-clase={c.id}>
                      <i className="gl-mini" style={fondo(c.foto ?? imagenDeClase({ nombre: c.nombre }))} />
                      <span>
                        <b>{horaEstudio(c.inicio)} · {c.nombre}</b>
                        <small>{[c.instructora, plazas(c)].filter(Boolean).join(' · ')}</small>
                      </span>
                      {c.libres > 0 && !c.abreEl && <em className="gl-pildora">Reservar</em>}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
          <Novedades novedades={ficha?.novedades ?? []} enSuFicha />
        </>
      )}
    </Marco>
  );
}
