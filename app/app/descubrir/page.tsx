'use client';

// «Descubrir»: para quien instala la app Tentare sin tener estudio. Bienvenida, tres
// preguntas que se pueden saltar y la lista de estudios con sus horas libres.
// La reserva no se hace aquí: se hace en la página de reservas del estudio.
import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Check, ChevronDown, Heart, Map as IconoMapa, MapPin, Search } from 'lucide-react';
import { Atras, Barra, Flecha, Linea, cuando, useBarraSobreFoto, usePreferencias } from '@/components/app-descubrir/piezas';
import { Mapa } from '@/components/app-descubrir/Mapa';
import { LogoTentare } from '@/components/marca/logo-tentare';
import {
  DISCIPLINAS, ciudadesDe, estaEnLugar, filtrar,
  type Disciplina, type EstudioDescubrir, type Filtros, type Resultado,
} from '@/lib/descubrir/modelo';
import { conFavorito } from '@/lib/descubrir/preferencias';
import { diaEnEstudio } from '@/lib/calendario-hora-estudio';
import { horaEstudio, masDias } from '@/lib/utils';

type Vista = 'bienvenida' | 'donde' | 'que' | 'cerca' | 'lista' | 'mapa' | 'favoritos';
type Estudios = EstudioDescubrir[] | 'error' | null;

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

function useEstudios(): [Estudios, () => void] {
  const [estudios, setEstudios] = useState<Estudios>(null);
  const cargar = useCallback(async () => {
    try {
      const r = await fetch('/api/public/app/descubrir');
      const d = r.ok ? (await r.json()) as { estudios?: EstudioDescubrir[] } : null;
      setEstudios(Array.isArray(d?.estudios) ? d.estudios : 'error');
    } catch {
      setEstudios('error');
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- La carga es asíncrona: no hay estado antes de pedirlo.
  useEffect(() => { void cargar(); }, [cargar]);
  return [estudios, () => { setEstudios(null); void cargar(); }];
}

function Cabecera({ paso, onAtras, onSaltar }: { paso: 1 | 2 | 3; onAtras: () => void; onSaltar: () => void }) {
  return (
    <>
      <div className="dsc-otop">
        <Atras onClick={onAtras} />
        <LogoTentare alto={24} />
        <button type="button" className="dsc-saltar" onClick={onSaltar}>Saltar</button>
      </div>
      <div className="dsc-paso" role="img" aria-label={`Paso ${paso} de 3`}>
        <span>0{paso}</span><Linea pct={[14, 50, 86][paso - 1]} /><span>03</span>
      </div>
    </>
  );
}

function Foto({ estudio, className }: { estudio: EstudioDescubrir; className: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- Foto del estudio en Storage, ya servida por URL.
  if (estudio.foto) return <img className={className} src={estudio.foto} alt="" loading="lazy" />;
  return (
    <span className={`${className} dsc-lisa`} style={estudio.color ? { background: estudio.color } : undefined} aria-hidden>
      {estudio.nombre.trim().charAt(0).toUpperCase()}
    </span>
  );
}

function Tarjeta({ r, favorito, onFavorito }: { r: Resultado; favorito: boolean; onFavorito: () => void }) {
  const { estudio, clases } = r;
  return (
    <li className="dsc-tarjeta" data-estudio={estudio.slug}>
      <Link href={`/app/descubrir/${estudio.slug}`}>
        <Foto estudio={estudio} className="dsc-img" />
        <b>{estudio.nombre}</b>
        <span>{estudio.ciudad ?? 'España'}</span>
        <span className="dsc-horas">
          {clases.length
            ? clases.slice(0, 2).map((c) => <em key={c.id} className={c.libres <= 2 ? 'dsc-ultimas' : undefined}>{cuando(c.inicio)}</em>)
            : <span className="dsc-sinhorario">Sin horario esta semana</span>}
        </span>
      </Link>
      <button type="button" className="dsc-fav" onClick={onFavorito} aria-pressed={favorito}
        aria-label={favorito ? `Quitar ${estudio.nombre} de favoritos` : `Guardar ${estudio.nombre} en favoritos`}>
        <Heart size={16} strokeWidth={1.75} fill={favorito ? 'currentColor' : 'none'} />
      </button>
    </li>
  );
}

function Pantalla() {
  const r = useRouter();
  const v = useSearchParams().get('v');
  const [prefs, guardar] = usePreferencias();
  const [estudios, recargar] = useEstudios();
  const [texto, setTexto] = useState('');
  const [filtros, setFiltros] = useState<{ cuando: Filtros['cuando']; tarde: boolean }>({ cuando: null, tarde: false });

  const vista: Vista | null = !prefs ? null
    : (['donde', 'que', 'cerca', 'mapa', 'favoritos', 'lista'] as const).find((x) => x === v)
      ?? (prefs.hecho ? 'lista' : 'bienvenida');
  useBarraSobreFoto(vista === 'bienvenida');

  if (!prefs || !vista) return null;

  const ir = (a: Vista) => r.push(`/app/descubrir?v=${a}`);
  const terminar = () => { guardar({ hecho: true, modo: 'explorar' }); r.push('/app/descubrir?v=lista'); };
  const todos = Array.isArray(estudios) ? estudios : [];
  const cargando = estudios === null;
  const fallo = estudios === 'error' && (
    <div className="dsc-aviso" role="alert">
      <p>No hemos podido cargar los estudios.</p>
      <button type="button" className="dsc-btn" onClick={recargar}>Reintentar</button>
    </div>
  );

  if (vista === 'bienvenida') {
    return (
      <main className="dsc-bienvenida">
        {/* eslint-disable-next-line @next/next/no-img-element -- Foto propia del repo, ya optimizada. */}
        <img src="/landing/fotos/sala-pilates-espejos-arco-anoche-movil-1170.webp" alt="" />
        <span className="dsc-marca"><LogoTentare alto={30} tinta="blanco" /></span>
        <div>
          <h1>Tu próxima <br />clase, cerca <br />de ti.</h1>
          <p>Mira estudios, horarios y plazas libres. Sin crear cuenta.</p>
          <button type="button" className="dsc-btn dsc-claro" onClick={() => ir('donde')}>Ver estudios <Flecha /></button>
          <button type="button" className="dsc-btn dsc-cristal" onClick={() => { guardar({ modo: 'estudio' }); r.push('/app'); }}>
            Ya voy a un estudio
          </button>
        </div>
      </main>
    );
  }

  if (vista === 'donde') {
    const ciudades = ciudadesDe(todos, texto);
    return (
      <main className="dsc-hoja">
        <Cabecera paso={1} onAtras={() => r.back()} onSaltar={() => { setTexto(''); guardar({ lugar: null }); ir('que'); }} />
        <h1 className="dsc-q">¿Por dónde te mueves?</h1>
        <label className="dsc-campo">
          <Search size={18} strokeWidth={1.75} aria-hidden />
          <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Tu ciudad" aria-label="Tu ciudad" />
        </label>
        {fallo}
        {cargando && <p className="dsc-sub" role="status">Cargando…</p>}
        <ul className="dsc-lugares">
          {ciudades.slice(0, 8).map((c) => (
            <li key={c.nombre}>
              <button type="button" onClick={() => { setTexto(''); guardar({ lugar: { nombre: c.nombre, provincia: c.provincia } }); ir('que'); }}>
                <MapPin size={18} strokeWidth={1.75} aria-hidden />
                <span>{c.nombre}</span>
                <small>{plural(c.estudios, 'estudio', 'estudios')}</small>
              </button>
            </li>
          ))}
        </ul>
        {!cargando && Array.isArray(estudios) && !ciudades.length && (
          <p className="dsc-sub">Todavía no hay estudios ahí. Pulsa «Saltar» para ver todos.</p>
        )}
      </main>
    );
  }

  if (vista === 'que') {
    const alternar = (d: Disciplina) => guardar({
      disciplinas: prefs.disciplinas.includes(d) ? prefs.disciplinas.filter((x) => x !== d) : [...prefs.disciplinas, d],
    });
    const cuantos = (d: Disciplina) => todos.filter((e) => e.disciplinas.includes(d)).length;
    return (
      <main className="dsc-hoja">
        <Cabecera paso={2} onAtras={() => r.back()} onSaltar={() => { guardar({ disciplinas: [] }); ir('cerca'); }} />
        <h1 className="dsc-q">¿Qué quieres probar?</h1>
        <p className="dsc-sub">Puedes elegir varias.</p>
        <div className="dsc-mosaico">
          {DISCIPLINAS.filter((d) => !Array.isArray(estudios) || cuantos(d.id) > 0).map((d) => (
            <button key={d.id} type="button" aria-pressed={prefs.disciplinas.includes(d.id)} onClick={() => alternar(d.id)}>
              <span className="dsc-img" style={{ backgroundImage: `url(${d.foto})` }}>
                {prefs.disciplinas.includes(d.id) && <i><Check size={15} strokeWidth={2} aria-hidden /></i>}
              </span>
              <b>{d.nombre}</b>
              {Array.isArray(estudios) && <small>{plural(cuantos(d.id), 'estudio', 'estudios')}</small>}
            </button>
          ))}
        </div>
        <div className="dsc-pie"><button type="button" className="dsc-btn" onClick={() => ir('cerca')}>Seguir <Flecha /></button></div>
      </main>
    );
  }

  if (vista === 'cerca') {
    const cerca = filtrar(todos, { lugar: prefs.lugar, disciplinas: prefs.disciplinas });
    const clases = cerca.reduce((n, x) => n + x.clases.length, 0);
    const manana = masDias(diaEnEstudio(new Date()), 1);
    const primera = cerca.flatMap((x) => x.clases).filter((c) => diaEnEstudio(c.inicio) === manana)
      .map((c) => c.inicio).sort()[0];
    return (
      <main className="dsc-hoja">
        <Cabecera paso={3} onAtras={() => r.back()} onSaltar={terminar} />
        <h1 className="dsc-q">
          {cargando ? 'Buscando…' : !cerca.length ? 'Nada con eso todavía'
            : `${plural(cerca.length, 'estudio', 'estudios')} ${prefs.lugar ? 'cerca de ti' : 'para ti'}`}
        </h1>
        <p className="dsc-sub">{prefs.lugar ? 'Y más en toda España.' : 'En toda España.'}</p>
        {fallo}
        <Mapa estudios={todos} elegida={prefs.lugar?.provincia ?? null} />
        {clases > 0 && (
          <div className="dsc-cifras">
            <div><b>{clases}</b><span>clases con plaza estos 7 días</span></div>
            {primera && <div><b>{horaEstudio(primera)}</b><span>la primera de mañana</span></div>}
          </div>
        )}
        <div className="dsc-pie">
          <button type="button" className="dsc-btn" onClick={() => {
            // Si con sus respuestas no sale ninguno, la lista no puede nacer vacía.
            if (Array.isArray(estudios) && !cerca.length) guardar({ lugar: null, disciplinas: [] });
            terminar();
          }}>Ver estudios <Flecha /></button>
        </div>
      </main>
    );
  }

  const favorito = (slug: string) => () => guardar({ favoritos: conFavorito(prefs.favoritos, slug) });

  if (vista === 'mapa') {
    const enZona = filtrar(todos, { lugar: prefs.lugar });
    return (
      <main className="dsc-hoja dsc-conbarra">
        <div className="dsc-otop">
          <Atras onClick={() => r.back()} />
          <h1 className="dsc-titulo-mapa">{prefs.lugar?.nombre ?? 'Toda España'}</h1>
          {prefs.lugar
            ? <button type="button" className="dsc-saltar" onClick={() => guardar({ lugar: null })}>Todas</button>
            : <span className="dsc-saltar" />}
        </div>
        {fallo}
        <Mapa estudios={todos} elegida={prefs.lugar?.provincia ?? null}
          onElegir={(provincia) => guardar({ lugar: ciudadDeProvincia(todos, provincia) })} />
        <ul className="dsc-filas">
          {enZona.map(({ estudio, clases }) => (
            <li key={estudio.slug}>
              <Link href={`/app/descubrir/${estudio.slug}`}>
                <Foto estudio={estudio} className="dsc-mini" />
                <p>
                  <b>{estudio.nombre}</b>
                  <span>{estudio.ciudad ?? 'España'}</span>
                  <small>{clases.length ? plural(clases.length, 'clase con plaza', 'clases con plaza') : 'Sin horario esta semana'}</small>
                </p>
                {clases[0] && <em>{cuando(clases[0].inicio)}</em>}
              </Link>
            </li>
          ))}
        </ul>
        <Barra activa="descubrir" />
      </main>
    );
  }

  const favoritos = vista === 'favoritos';
  const resultados = favoritos
    ? filtrar(todos, {}).filter((x) => prefs.favoritos.includes(x.estudio.slug))
    : filtrar(todos, { lugar: prefs.lugar, disciplinas: prefs.disciplinas, texto, ...filtros });
  const hayFiltro = Boolean(texto || filtros.cuando || filtros.tarde || prefs.disciplinas.length || prefs.lugar);
  const enMiZona = todos.filter((e) => estaEnLugar(e, prefs.lugar)).length;
  const chips = [
    { nombre: 'Hoy', on: filtros.cuando === 'hoy', pulsar: () => setFiltros((f) => ({ ...f, cuando: f.cuando === 'hoy' ? null : 'hoy' })) },
    { nombre: 'Mañana', on: filtros.cuando === 'manana', pulsar: () => setFiltros((f) => ({ ...f, cuando: f.cuando === 'manana' ? null : 'manana' })) },
    { nombre: 'Por la tarde', on: filtros.tarde, pulsar: () => setFiltros((f) => ({ ...f, tarde: !f.tarde })) },
    ...DISCIPLINAS.filter((d) => todos.some((e) => e.disciplinas.includes(d.id))).map((d) => ({
      nombre: d.nombre,
      on: prefs.disciplinas.includes(d.id),
      pulsar: () => guardar({ disciplinas: prefs.disciplinas.includes(d.id) ? prefs.disciplinas.filter((x) => x !== d.id) : [...prefs.disciplinas, d.id] }),
    })),
  ];

  return (
    <main className="dsc-hoja dsc-conbarra">
      <div className="dsc-cab">
        <LogoTentare alto={24} />
        {!favoritos && (
          <button type="button" className="dsc-ciudad" onClick={() => ir('donde')}>
            <MapPin size={15} strokeWidth={1.75} aria-hidden />
            {prefs.lugar?.nombre ?? 'Toda España'}
            <ChevronDown size={14} strokeWidth={1.75} aria-hidden />
          </button>
        )}
      </div>
      <h1 className="dsc-t">{favoritos ? 'Tus favoritos' : prefs.lugar ? 'Cerca de ti' : 'Estudios y clases'}</h1>
      {!favoritos && (
        <>
          <div className="dsc-busca">
            <label className="dsc-campo">
              <Search size={18} strokeWidth={1.75} aria-hidden />
              <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Estudio, clase o ciudad" aria-label="Estudio, clase o ciudad" />
            </label>
            <button type="button" className="dsc-ib" aria-label="Ver el mapa" onClick={() => ir('mapa')}><IconoMapa size={18} strokeWidth={1.75} /></button>
          </div>
          <div className="dsc-chips">
            {chips.map((c) => <button key={c.nombre} type="button" aria-pressed={c.on} onClick={c.pulsar}>{c.nombre}</button>)}
          </div>
        </>
      )}
      {fallo}
      {cargando && <p className="dsc-sub" role="status">Cargando estudios…</p>}
      <ul className="dsc-rejilla">
        {resultados.map((x) => (
          <Tarjeta key={x.estudio.slug} r={x} favorito={prefs.favoritos.includes(x.estudio.slug)} onFavorito={favorito(x.estudio.slug)} />
        ))}
      </ul>
      {Array.isArray(estudios) && !resultados.length && (
        <div className="dsc-aviso">
          <p>{favoritos ? 'Toca el corazón de un estudio para tenerlo aquí.' : enMiZona ? 'Ningún estudio con esos filtros.' : 'Todavía no hay estudios en esa zona.'}</p>
          {!favoritos && hayFiltro && (
            <button type="button" className="dsc-btn" onClick={() => { setTexto(''); setFiltros({ cuando: null, tarde: false }); guardar({ lugar: null, disciplinas: [] }); }}>
              Ver todos
            </button>
          )}
        </div>
      )}
      <Barra activa={favoritos ? 'favoritos' : 'descubrir'} />
    </main>
  );
}

/** Al tocar un pin, «cerca de ti» pasa a ser esa provincia, con el nombre de su ciudad con más estudios. */
function ciudadDeProvincia(estudios: readonly EstudioDescubrir[], provincia: string) {
  const [primera] = ciudadesDe(estudios.filter((e) => e.provincia === provincia));
  return { nombre: primera?.nombre ?? 'Tu zona', provincia };
}

export default function DescubrirPage() {
  return <Suspense fallback={null}><Pantalla /></Suspense>;
}
