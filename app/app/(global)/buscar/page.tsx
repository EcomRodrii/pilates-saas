'use client';

// Los estudios cerca: el mapa de Apple, un campo y la lista, con foto quien la tiene. Sin preguntas
// previas ni filtros (fundador, 8-dic-2026). La posición solo se pide al tocar «Cerca de mí».
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Bookmark, ChevronLeft, ChevronRight, LocateFixed, Search } from 'lucide-react';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { AvatarEstudio } from '@/components/nativo/AvatarEstudio';
import { Marco } from '@/components/app-global/Marco';
import { PinEstrella } from '@/components/app-global/PinEstrella';
import { ContinuarYUnirse } from '@/components/app-global/AceptarYGuardar';
import { usePedirAvisos } from '@/components/app-global/usePedirAvisos';
import { FotoDiferida } from '@/components/app-global/FotoDiferida';
import { MapaEstudios, TOKEN_MAPA } from '@/components/app-global/MapaEstudios';
import { porCercania, textoDistancia, type Punto } from '@/lib/app-nativa/cerca';
import { filtrar, type EstudioDescubrir, type Resultado } from '@/lib/descubrir/modelo';
import { diaEnEstudio } from '@/lib/calendario-hora-estudio';
import { horaEstudio, masDias, TZ_ESTUDIO } from '@/lib/utils';

const semana = new Intl.DateTimeFormat('es-ES', { weekday: 'long', timeZone: TZ_ESTUDIO });

function cuando(iso: string): string {
  const hoy = diaEnEstudio(new Date());
  const dia = diaEnEstudio(iso);
  const t = dia === hoy ? 'Hoy' : dia === masDias(hoy, 1) ? 'Mañana' : semana.format(new Date(iso));
  return `${t.charAt(0).toUpperCase()}${t.slice(1)} ${horaEstudio(iso)}`;
}

const ficha = (slug: string) => `/app/buscar/${encodeURIComponent(slug)}`;

/** Distintivo de los estudios que pagan Tentare. */
function Recomendado() {
  return <span className="gl-recomendado" data-recomendado>Recomendado</span>;
}

/** Con foto suya, tarjeta con sus próximas horas a un toque; sin ella, una fila. */
function Estudio({ r: { estudio: e, clases }, km, eligiendo = false, primera = false }: { r: Resultado; km: number | null; eligiendo?: boolean; primera?: boolean }) {
  const distancia = km === null ? null : textoDistancia(km);
  const donde = [e.ciudad, distancia].filter(Boolean).join(' · ');
  const avatar = <AvatarEstudio icono={e.icono ?? ''} nombre={e.nombre} color={e.color} lado={44} radio={22} />;
  if (eligiendo) {
    // El paso de elegir (como la referencia): nombre, dirección y distancia en tres líneas.
    return (
      <span className="gl-fila" data-resultado={e.slug}>
        {avatar}
        <span><b>{e.nombre}</b><small>{[e.direccion, e.ciudad].filter(Boolean).join(', ')}</small>{distancia && <small>A {distancia} de distancia</small>}</span>
      </span>
    );
  }
  if (!e.foto) {
    return (
      <Link href={ficha(e.slug)} className="gl-fila" data-resultado={e.slug}>
        {avatar}
        <span>{e.recomendado && <Recomendado />}<b>{e.nombre}</b><small>{[donde, clases[0] && cuando(clases[0].inicio)].filter(Boolean).join(' · ')}</small></span>
        <ChevronRight size={18} aria-hidden />
      </Link>
    );
  }
  return (
    <div className="gl-tarjeta">
      <Link href={ficha(e.slug)} data-resultado={e.slug}>
        <FotoDiferida src={e.foto} className="gl-portada" alto={primera}>{e.recomendado && <Recomendado />}</FotoDiferida>
        <span className="gl-pie">{avatar}<span><b>{e.nombre}</b><small>{donde}</small></span></span>
      </Link>
      {clases.length > 0 && (
        <div className="gl-horas">
          {clases.slice(0, 3).map((c) => (
            <Link key={c.id} href={`/portal/${encodeURIComponent(e.slug)}/reservar/${encodeURIComponent(c.id)}`} data-hora={c.id}>{cuando(c.inicio)}</Link>
          ))}
        </div>
      )}
    </div>
  );
}

/** Los que sigue, para marcarlos desde la lista. Optimista: si falla, vuelve a como estaba. */
function useSeguidos(activo: boolean) {
  const [seguidos, setSeguidos] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!activo) return;
    void (async () => {
      const r = await fetch('/api/app/seguir', { headers: await portalAuthHeader() }).catch(() => null);
      const d = r?.ok ? (await r.json()) as { slugs?: string[] } : null;
      if (d?.slugs) setSeguidos(new Set(d.slugs));
    })();
  }, [activo]);
  const alternar = async (slug: string) => {
    const lo = seguidos.has(slug);
    const poner = (si: boolean) => setSeguidos((v) => { const n = new Set(v); if (si) n.add(slug); else n.delete(slug); return n; });
    poner(!lo);
    const r = await fetch('/api/app/seguir', {
      method: lo ? 'DELETE' : 'PUT', headers: { ...await portalAuthHeader(), 'Content-Type': 'application/json' }, body: JSON.stringify({ slug }),
    }).catch(() => null);
    if (!r?.ok) poner(lo);
  };
  return { seguidos, alternar };
}

export default function Buscar() {
  const [estudios, setEstudios] = useState<EstudioDescubrir[] | 'error' | null>(null);
  // Lo escrito se guarda en la dirección: al volver de una ficha sigue ahí.
  const [texto, setTexto] = useState(() => (typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('q') ?? ''));

  const cargar = useCallback(async () => {
    try {
      const r = await fetch('/api/public/app/descubrir');
      const d = r.ok ? (await r.json()) as { estudios?: EstudioDescubrir[] } : null;
      setEstudios(Array.isArray(d?.estudios) ? d.estudios : 'error');
    } catch {
      setEstudios('error');
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- La carga es asíncrona.
  useEffect(() => { void cargar(); }, [cargar]);

  // `?elegir=1`: la primera vez, para seguir estudios. Se puede pasar sin ubicación y sin elegir ninguno.
  // En un efecto: al llegar navegando, la dirección aún no está puesta en el primer render.
  const [eligiendo, setEligiendo] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- La dirección solo existe en el navegador.
  useEffect(() => { setEligiendo(new URLSearchParams(window.location.search).has('elegir')); }, []);
  const [preguntado, setPreguntado] = useState(false);
  const { seguidos, alternar } = useSeguidos(eligiendo);
  usePedirAvisos();

  const [sitios, setSitios] = useState<Record<string, Punto>>({});
  const [yo, setYo] = useState<Punto | null>(null);
  const [sinPosicion, setSinPosicion] = useState(false);
  const [elegido, setElegido] = useState<string | null>(null);
  const cercaDeMi = () => {
    setSinPosicion(false);
    if (!navigator.geolocation) { setSinPosicion(true); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => setYo({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setSinPosicion(true),
      { timeout: 10_000, maximumAge: 300_000 },
    );
  };

  const escribir = (v: string) => {
    setTexto(v);
    window.history.replaceState(window.history.state, '', v ? `?q=${encodeURIComponent(v)}` : window.location.pathname);
  };

  const estado = estudios === null ? 'cargando' : estudios === 'error' ? 'error' : 'listo';
  // Filtrar y ordenar solo cuando cambia algo de lo que dependen, no en cada render (el mapa, la posición, un marcado).
  const salen = useMemo(() => (Array.isArray(estudios) ? filtrar(estudios, { texto }) : []), [estudios, texto]);
  const ordenados = useMemo(
    () => (yo ? porCercania(salen, (r) => r.estudio.slug, sitios, yo) : salen.map((item) => ({ item, km: null }))),
    [salen, sitios, yo],
  );
  const visibles = useMemo(() => salen.map((r) => r.estudio.slug), [salen]);
  const enElMapa = ordenados.find((o) => o.item.estudio.slug === elegido);
  // La misma lista mientras no cambien los datos: el mapa se monta una vez.
  const mapa = useMemo(() => (Array.isArray(estudios) ? estudios : []), [estudios]);
  return (
    <Marco titulo={eligiendo ? 'Estudios cerca de ti' : 'Buscar'} activa="buscar" estado={estado} reintentar={() => { setEstudios(null); void cargar(); }}>
      {eligiendo && !preguntado && (
        <div className="gl-ubicacion" role="group" aria-label="Estudios cerca de ti">
          <div className="gl-ubicacion__mapa" aria-hidden>
            <PinEstrella lado={76} />
          </div>
          <h2>¡Encuentra estudios cerca de ti!</h2>
          <p className="gl-suave">Con tu ubicación los ordenamos por distancia. Puedes cambiar los permisos cuando quieras en los ajustes del teléfono. No se guarda.</p>
          <button type="button" className="gl-boton" onClick={() => { setPreguntado(true); cercaDeMi(); }}>Permitir</button>
          <button type="button" className="gl-boton gl-claro" onClick={() => setPreguntado(true)}>Más tarde</button>
        </div>
      )}
      {eligiendo && (
        <button type="button" className="gl-atras-redondo" aria-label="Volver" onClick={() => window.history.back()}><ChevronLeft size={24} aria-hidden /></button>
      )}
      <label className="gl-campo">
        <Search size={18} strokeWidth={1.8} aria-hidden />
        <input type="search" value={texto} onChange={(e) => escribir(e.target.value)} placeholder={eligiendo ? 'Buscar estudios por nombre…' : 'Estudio o ciudad'} aria-label="Estudio o ciudad" />
      </label>
      {TOKEN_MAPA && !eligiendo && mapa.length > 0 && (
        <>
          <div className="gl-mapa-caja">
            <MapaEstudios estudios={mapa} visibles={visibles} yo={yo} alElegir={setElegido} alSituar={setSitios} />
            <button type="button" className="gl-cerca" onClick={cercaDeMi} aria-pressed={Boolean(yo)}>
              <LocateFixed size={16} aria-hidden /> Cerca de mí
            </button>
          </div>
          {sinPosicion && <p role="alert" className="gl-nota">No podemos saber dónde estás. Permítelo en los ajustes o busca por ciudad.</p>}
          {enElMapa && (
            <Link href={ficha(enElMapa.item.estudio.slug)} className="gl-fila" data-elegido={enElMapa.item.estudio.slug}>
              <AvatarEstudio icono={enElMapa.item.estudio.icono ?? ''} nombre={enElMapa.item.estudio.nombre} color={enElMapa.item.estudio.color} lado={44} radio={22} />
              <span><b>{enElMapa.item.estudio.nombre}</b><small>{enElMapa.item.estudio.direccion ?? enElMapa.item.estudio.ciudad}</small></span>
              <ChevronRight size={18} aria-hidden />
            </Link>
          )}
        </>
      )}
      {salen.length === 0 && <p className="gl-nota">No sale ningún estudio. Puede que el tuyo aún no use Tentare.</p>}
      <ul>
        {ordenados.map(({ item, km }, i) => (
          <li key={item.estudio.slug} className={eligiendo ? 'gl-elegible' : undefined} data-guardado={eligiendo && seguidos.has(item.estudio.slug) ? '' : undefined}>
            <Estudio r={item} km={km} eligiendo={eligiendo} primera={i === 0} />
            {eligiendo && (
              <button type="button" className="gl-marcar" aria-pressed={seguidos.has(item.estudio.slug)} aria-label={`Seguir ${item.estudio.nombre}`} onClick={() => void alternar(item.estudio.slug)}>
                <Bookmark size={22} strokeWidth={1.8} aria-hidden fill={seguidos.has(item.estudio.slug) ? 'currentColor' : 'none'} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {eligiendo && <ContinuarYUnirse estudios={(Array.isArray(estudios) ? estudios : []).filter((e) => seguidos.has(e.slug))} />}
    </Marco>
  );
}
