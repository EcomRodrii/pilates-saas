'use client';

// Los estudios cerca: el mapa de Apple, un campo y la lista, con foto quien la tiene. Sin preguntas
// previas ni filtros (fundador, 8-dic-2026). La posición solo se pide al tocar «Cerca de mí».
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, LocateFixed, Search } from 'lucide-react';
import { AvatarEstudio } from '@/components/nativo/AvatarEstudio';
import { Marco } from '@/components/app-global/Marco';
import { fondo } from '@/components/app-global/foto';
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

/** Con foto suya, tarjeta con sus próximas horas a un toque; sin ella, una fila. */
function Estudio({ r: { estudio: e, clases }, km }: { r: Resultado; km: number | null }) {
  const donde = [e.ciudad, km === null ? null : textoDistancia(km)].filter(Boolean).join(' · ');
  const avatar = <AvatarEstudio icono={e.icono ?? ''} nombre={e.nombre} color={e.color} lado={44} radio={22} />;
  if (!e.foto) {
    return (
      <Link href={ficha(e.slug)} className="gl-fila" data-resultado={e.slug}>
        {avatar}
        <span><b>{e.nombre}</b><small>{[donde, clases[0] && cuando(clases[0].inicio)].filter(Boolean).join(' · ')}</small></span>
        <ChevronRight size={18} aria-hidden />
      </Link>
    );
  }
  return (
    <div className="gl-tarjeta">
      <Link href={ficha(e.slug)} data-resultado={e.slug}>
        <span className="gl-portada" style={fondo(e.foto)} />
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
  const salen = Array.isArray(estudios) ? filtrar(estudios, { texto }) : [];
  const ordenados = yo ? porCercania(salen, (r) => r.estudio.slug, sitios, yo) : salen.map((item) => ({ item, km: null }));
  const enElMapa = ordenados.find((o) => o.item.estudio.slug === elegido);
  // La misma lista mientras no cambien los datos: el mapa se monta una vez.
  const mapa = useMemo(() => (Array.isArray(estudios) ? estudios : []), [estudios]);
  return (
    <Marco titulo="Buscar" activa="buscar" estado={estado} reintentar={() => { setEstudios(null); void cargar(); }}>
      <label className="gl-campo">
        <Search size={18} strokeWidth={1.8} aria-hidden />
        <input type="search" value={texto} onChange={(e) => escribir(e.target.value)} placeholder="Estudio o ciudad" aria-label="Estudio o ciudad" />
      </label>
      {TOKEN_MAPA && mapa.length > 0 && (
        <>
          <div className="gl-mapa-caja">
            <MapaEstudios estudios={mapa} visibles={salen.map((r) => r.estudio.slug)} yo={yo} alElegir={setElegido} alSituar={setSitios} />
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
        {ordenados.map(({ item, km }) => <li key={item.estudio.slug}><Estudio r={item} km={km} /></li>)}
      </ul>
    </Marco>
  );
}
