'use client';

import './app-entrada.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/student/ui/Input';
import { Icono, type NombreIcono } from '@/components/student/ui/Icono';
import { Foto } from '@/components/student/ui/Foto';
import { AvatarEstudio } from '@/components/nativo/AvatarEstudio';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { borrarCuentaTentare } from '@/lib/student/cuenta';
import { PALABRA_BORRAR_CUENTA, confirmaBorrarCuenta } from '@/lib/cuenta/borrar-cuenta';
import { CLAVE_ULTIMO_ESTUDIO, conElUltimoPrimero, rutaDeEntrada, type EstudioDeLaCuenta } from '@/lib/app-nativa/mis-estudios';
import {
  ciudadesDe, cuandoClase, filtrarExplorar, NOMBRE_DISCIPLINA, type ClaseProxima, type Disciplina,
} from '@/lib/app-nativa/explorar';
import { IMAGENES_CLASE } from '@/lib/imagenes-por-defecto';

export type Pestana = 'explorar' | 'estudios' | 'perfil';

export interface EstudioExplorar {
  slug: string; nombre: string; ciudad: string | null; descripcion: string | null; foto: string; icono: string;
  color: string | null; proximas: ClaseProxima[]; disciplinas: Disciplina[];
}
type Mio = EstudioDeLaCuenta & { icono: string; color?: string | null; foto?: string };
/** `null` = cargando; `'sin-sesion'` = no ha entrado (se llega aquí también desde «Buscar mi estudio»). */
type Cuenta = null | 'sin-sesion' | 'error' | { nombre: string | null; email: string; estudios: Mio[] };

const leerUltimo = () => { try { return localStorage.getItem(CLAVE_ULTIMO_ESTUDIO); } catch { return null; } };

export function AppInicio({ pestanaInicial }: { pestanaInicial: Pestana }) {
  const r = useRouter();
  const [pestana, setPestana] = useState<Pestana>(pestanaInicial);
  const [estudios, setEstudios] = useState<EstudioExplorar[] | null>(null);
  const [fallo, setFallo] = useState(false);
  const [cuenta, setCuenta] = useState<Cuenta>(null);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        const res = await fetch('/api/public/app/explorar', { cache: 'no-store' });
        const d = (await res.json().catch(() => null)) as { estudios?: EstudioExplorar[] } | null;
        if (!vivo) return;
        if (res.ok && Array.isArray(d?.estudios)) { setEstudios(d.estudios); setFallo(false); } else setFallo(true);
      } catch { if (vivo) setFallo(true); }
    })();
    return () => { vivo = false; };
  }, [intento]);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      const { data } = await supabasePortal.auth.getSession();
      if (!data.session) { if (vivo) setCuenta('sin-sesion'); return; }
      try {
        const res = await fetch('/api/app/mis-estudios', { headers: await portalAuthHeader(), cache: 'no-store' });
        const d = (await res.json().catch(() => null)) as { estudios?: Mio[]; nombre?: string | null } | null;
        if (!vivo) return;
        // Sin sesión válida o falta el segundo paso: lo resuelve la entrada.
        if (res.status === 401 || res.status === 403) { r.replace('/app'); return; }
        if (!res.ok || !Array.isArray(d?.estudios)) { setCuenta('error'); return; }
        const meta = data.session.user.user_metadata as { full_name?: string; name?: string } | undefined;
        setCuenta({
          nombre: d.nombre ?? (meta?.full_name ?? meta?.name)?.trim().split(/\s+/)[0] ?? null,
          email: data.session.user.email ?? '',
          estudios: conElUltimoPrimero(d.estudios, leerUltimo()),
        });
      } catch { if (vivo) setCuenta('error'); }
    })();
    return () => { vivo = false; };
  }, [intento, r]);

  const cambiar = (p: Pestana) => {
    setPestana(p);
    window.history.replaceState(null, '', p === 'explorar' ? '/app/explorar' : `/app/explorar?pestana=${p}`);
    window.scrollTo({ top: 0 });
  };

  const nombre = cuenta && typeof cuenta === 'object' ? cuenta.nombre : null;
  const barra: [Pestana, string, NombreIcono][] = [['explorar', 'Explorar', 'buscar'], ['estudios', 'Mis estudios', 'inicio'], ['perfil', 'Perfil', 'perfil']];

  return (
    <main className="ae">
      <div className="ae-col">
        <header className="ae-cab ae-px">
          <div>
            <p className="ae-saludo">{nombre ? `Hola, ${nombre}` : 'Tentare'}</p>
            <h1 className="ae-titulo">{pestana === 'explorar' ? '¿Dónde entrenas hoy?' : pestana === 'estudios' ? 'Tus estudios' : 'Tu perfil'}</h1>
          </div>
          {pestana !== 'perfil' && (
            <button type="button" className="ae-avatar tap" aria-label="Abrir tu perfil" onClick={() => cambiar('perfil')}>
              {nombre ? nombre.charAt(0).toUpperCase() : <Icono nombre="perfil" tamano={20} />}
            </button>
          )}
        </header>

        {pestana === 'explorar' && <Explorar estudios={estudios} fallo={fallo} reintentar={() => setIntento((n) => n + 1)} />}
        {pestana === 'estudios' && <MisEstudios cuenta={cuenta} explorar={() => cambiar('explorar')} reintentar={() => setIntento((n) => n + 1)} />}
        {pestana === 'perfil' && <Perfil cuenta={cuenta} />}
      </div>

      <nav className="ae-barra" aria-label="Principal">
        {barra.map(([id, texto, icono]) => (
          <button key={id} type="button" className="tap" aria-current={pestana === id ? 'page' : undefined} onClick={() => cambiar(id)}>
            <Icono nombre={icono} tamano={23} />{texto}
          </button>
        ))}
      </nav>
    </main>
  );
}

function Explorar({ estudios, fallo, reintentar }: { estudios: EstudioExplorar[] | null; fallo: boolean; reintentar: () => void }) {
  const [q, setQ] = useState('');
  const [ciudad, setCiudad] = useState<string | null>(null);
  const [disciplina, setDisciplina] = useState<Disciplina | null>(null);

  const ciudades = useMemo(() => ciudadesDe(estudios ?? []), [estudios]);
  const disciplinas = useMemo(() => (Object.keys(NOMBRE_DISCIPLINA) as Disciplina[]).filter((d) => estudios?.some((e) => e.disciplinas.includes(d))), [estudios]);
  const visibles = useMemo(
    () => filtrarExplorar(estudios ?? [], q, ciudad).filter((e) => !disciplina || e.disciplinas.includes(disciplina)),
    [estudios, q, ciudad, disciplina],
  );
  // Las clases que antes empiezan entre los estudios que se están viendo.
  const proximas = useMemo(
    () => visibles.flatMap((e) => e.proximas.filter((c) => !disciplina || c.disciplina === disciplina).map((c) => ({ ...c, estudio: e })))
      .sort((a, b) => a.inicio.localeCompare(b.inicio)).slice(0, 8),
    [visibles, disciplina],
  );

  return (
    <>
      <div className="ae-px">
        <label className="ae-buscar">
          <Icono nombre="buscar" tamano={20} />
          <input type="search" placeholder="Estudio o ciudad" aria-label="Estudio o ciudad" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>

      {disciplinas.length > 0 && (
        <div className="ae-carril" role="group" aria-label="Disciplina">
          {disciplinas.map((d) => (
            <button key={d} type="button" className="ae-disc tap" aria-pressed={disciplina === d} onClick={() => setDisciplina(disciplina === d ? null : d)}>
              <span className="img"><Foto src={IMAGENES_CLASE[d]} ancho={68} alto={68} /></span>
              {NOMBRE_DISCIPLINA[d]}
            </button>
          ))}
        </div>
      )}

      {ciudades.length > 1 && (
        <div className="ae-carril" role="group" aria-label="Ciudad">
          <button type="button" className="ae-chip" aria-pressed={ciudad === null} onClick={() => setCiudad(null)}><Icono nombre="ubicacion" tamano={14} />Todas</button>
          {ciudades.map((c) => <button key={c} type="button" className="ae-chip" aria-pressed={ciudad === c} onClick={() => setCiudad(c)}>{c}</button>)}
        </div>
      )}

      {fallo && (
        <div role="alert" className="ae-px"><div className="note note--danger">No hemos podido cargar los estudios. Revisa la conexión.
          <button type="button" className="ae-boton linea" style={{ marginTop: 10 }} onClick={reintentar}>Reintentar</button></div></div>
      )}
      {!fallo && estudios === null && <p className="t-meta ae-px" role="status">Cargando estudios…</p>}

      {proximas.length > 0 && (
        <section aria-label="Próximas clases">
          <h2 className="ae-h2 ae-px">Próximas clases</h2>
          <div className="ae-carril">
            {proximas.map((c, i) => (
              <Link key={`${c.estudio.slug}-${c.inicio}-${i}`} href={`/app/estudio/${encodeURIComponent(c.estudio.slug)}`} className="ae-clase tap ae-aparece" data-clase>
                <Foto src={c.foto} ancho={168} alto={212} />
                <span className="ae-velo" />
                <span className="ae-hora">{cuandoClase(c.inicio)}</span>
                <span className="ae-pie"><b>{c.nombre}</b><small>{c.estudio.nombre}</small></span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {!fallo && estudios !== null && (
        <section className="ae-px" aria-label="Estudios">
          <h2 className="ae-h2">{visibles.length === 1 ? '1 estudio' : `${visibles.length} estudios`}</h2>
          {visibles.length === 0 && (
            <div style={{ padding: 18, borderRadius: 20, background: 'var(--muted)' }}>
              <p style={{ fontWeight: 800, margin: 0 }}>{estudios.length === 0 ? 'Todavía no hay estudios en el buscador' : 'Ninguno coincide con tu búsqueda'}</p>
              <p className="t-meta" style={{ margin: '4px 0 0' }}>Si tu estudio usa Tentare, pídele el enlace de su app.</p>
            </div>
          )}
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 18 }}>
            {visibles.map((e) => (
              <li key={e.slug}>
                <Link href={`/app/estudio/${encodeURIComponent(e.slug)}`} className="ae-card tap ae-aparece" data-explorar={e.slug}>
                  <div className="ae-foto">
                    <Foto src={e.foto} ancho={440} alto={188} sizes="(min-width: 480px) 440px, 100vw" />
                    <span className="ae-velo" />
                    <span className="ae-nombre">
                      <AvatarEstudio icono={e.icono} nombre={e.nombre} color={e.color} lado={44} radio={13} />
                      <span><b>{e.nombre}</b>{e.ciudad && <small><Icono nombre="ubicacion" tamano={13} />{e.ciudad}</small>}</span>
                    </span>
                  </div>
                  <div className="ae-cuerpo">
                    {e.descripcion && <span className="t-meta">{e.descripcion}</span>}
                    {e.proximas.length > 0 ? (
                      <span className="ae-horas">
                        {e.proximas.slice(0, 3).map((c) => <span key={c.inicio} className="ae-hh">{cuandoClase(c.inicio)}<small>{c.nombre}</small></span>)}
                      </span>
                    ) : <span className="t-meta">Sin clases publicadas esta semana</span>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function MisEstudios({ cuenta, explorar, reintentar }: { cuenta: Cuenta; explorar: () => void; reintentar: () => void }) {
  const r = useRouter();
  const entrar = (e: Mio) => {
    try { localStorage.setItem(CLAVE_ULTIMO_ESTUDIO, e.slug); } catch { /* modo privado */ }
    r.push(rutaDeEntrada(e));
  };
  if (cuenta === null) return <p className="t-meta ae-px" role="status">Cargando…</p>;
  if (cuenta === 'error') return <div className="ae-px"><div role="alert" className="note note--danger">No hemos podido cargar tus estudios.<button type="button" className="ae-boton linea" style={{ marginTop: 10 }} onClick={reintentar}>Reintentar</button></div></div>;
  if (cuenta === 'sin-sesion') return <div className="ae-px"><SinSesion /></div>;

  const [primero, ...resto] = cuenta.estudios;
  return (
    <div className="ae-px" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {primero ? (
        <article className="ae-hero ae-aparece" data-estudio={primero.slug}>
          {primero.foto && <Foto src={primero.foto} ancho={440} alto={330} sizes="(min-width: 480px) 440px, 100vw" prioritaria style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
          <span className="ae-velo" />
          <div className="dentro">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <AvatarEstudio icono={primero.icono} nombre={primero.nombre} color={primero.color} lado={52} radio={15} />
              <div><h3>{primero.nombre}</h3><small style={{ opacity: .88 }}>{[primero.ciudad, primero.como === 'instructora' ? 'Instructora' : 'Cliente'].filter(Boolean).join(' · ')}</small></div>
            </div>
            <button type="button" className="ae-boton tap" onClick={() => entrar(primero)}>Entrar en mi estudio<Icono nombre="flecha-derecha" tamano={18} /></button>
          </div>
        </article>
      ) : (
        <div style={{ padding: 20, borderRadius: 22, background: 'var(--muted)' }}>
          <p style={{ fontWeight: 800, margin: 0, fontSize: 18 }}>Aún no tienes ningún estudio</p>
          <p className="t-meta" style={{ margin: '6px 0 0' }}>Explora los que hay, o abre en este móvil el enlace que te haya pasado el tuyo. ¿Te tienen con otro email? Cámbialo en Perfil.</p>
        </div>
      )}
      {resto.length > 0 && (
        <div className="ae-bloque">
          {resto.map((e) => (
            <button key={e.slug} type="button" className="ae-fila tap" data-estudio={e.slug} onClick={() => entrar(e)}>
              <AvatarEstudio icono={e.icono} nombre={e.nombre} color={e.color} lado={44} radio={12} />
              <span style={{ flex: 1 }}>{e.nombre}{e.ciudad && <span className="t-meta" style={{ display: 'block' }}>{e.ciudad}</span>}</span>
              <Icono nombre="chevron-derecha" tamano={18} />
            </button>
          ))}
        </div>
      )}
      <button type="button" className="ae-boton oscuro tap" onClick={explorar}><Icono nombre="buscar" tamano={18} />Buscar estudios</button>
    </div>
  );
}

function SinSesion() {
  return (
    <div style={{ padding: 20, borderRadius: 22, background: 'var(--muted)', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <p style={{ fontWeight: 800, margin: 0, fontSize: 18 }}>Entra para ver lo tuyo</p>
      <p className="t-meta" style={{ margin: 0 }}>Tus estudios y tus reservas aparecen al iniciar sesión.</p>
      <Link href="/app" className="ae-boton oscuro">Iniciar sesión o registrarse</Link>
    </div>
  );
}

function Perfil({ cuenta }: { cuenta: Cuenta }) {
  const [borrando, setBorrando] = useState(false);
  const [palabra, setPalabra] = useState('');
  const [error, setError] = useState('');
  const [enCurso, setEnCurso] = useState(false);

  const salir = useCallback(async () => {
    await supabasePortal.auth.signOut({ scope: 'local' });
    try { localStorage.removeItem(CLAVE_ULTIMO_ESTUDIO); } catch { /* modo privado */ }
    // Navegación completa: no queda nada en memoria de la cuenta anterior.
    window.location.replace('/app');
  }, []);

  const borrar = async () => {
    if (!confirmaBorrarCuenta(palabra) || enCurso) return;
    setEnCurso(true); setError('');
    const r = await borrarCuentaTentare(palabra);
    setEnCurso(false);
    if (!r.ok) { setError(r.error); return; }
    await salir();
  };

  const enlaces: [string, string][] = [['/soporte', 'Ayuda'], ['/privacidad', 'Política de privacidad'], ['/terminos', 'Condiciones']];

  return (
    <div className="ae-px" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {cuenta === 'sin-sesion' && <SinSesion />}
      {cuenta && typeof cuenta === 'object' && (
        <div className="ae-bloque">
          <div className="ae-fila">
            <span className="ae-avatar" aria-hidden style={{ display: 'grid', placeItems: 'center' }}>{(cuenta.nombre ?? cuenta.email).charAt(0).toUpperCase()}</span>
            <span style={{ minWidth: 0 }}>{cuenta.nombre ?? 'Tu cuenta'}<span className="t-meta" style={{ display: 'block', overflowWrap: 'anywhere' }}>{cuenta.email}</span></span>
          </div>
        </div>
      )}
      <div className="ae-bloque">
        {enlaces.map(([href, texto]) => (
          <Link key={href} href={href} target="_blank" className="ae-fila"><span style={{ flex: 1 }}>{texto}</span><Icono nombre="chevron-derecha" tamano={18} /></Link>
        ))}
      </div>
      {cuenta !== null && cuenta !== 'sin-sesion' && (
        <>
          <button type="button" className="ae-boton linea tap" onClick={() => void salir()}><Icono nombre="salir" tamano={18} />Cerrar sesión</button>
          {borrando ? (
            <div className="ae-bloque" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <p style={{ margin: 0, fontWeight: 800 }}>Borrar mi cuenta de Tentare</p>
              <p className="t-meta" style={{ margin: 0 }}>Se borra al momento y no se puede deshacer. Los estudios conservan tu ficha y lo que la ley les obliga a guardar.</p>
              <Input label={`Escribe ${PALABRA_BORRAR_CUENTA} para confirmar`} value={palabra} onChange={(e) => setPalabra(e.target.value)} />
              {error && <p role="alert" className="t-meta" style={{ margin: 0, color: 'var(--destructive)' }}>{error}</p>}
              <button type="button" className="ae-boton oscuro" disabled={!confirmaBorrarCuenta(palabra) || enCurso} onClick={() => void borrar()} style={{ opacity: confirmaBorrarCuenta(palabra) ? 1 : .45 }}>
                {enCurso ? 'Borrando…' : 'Borrar mi cuenta'}
              </button>
              <button type="button" className="ae-boton linea" onClick={() => { setBorrando(false); setPalabra(''); setError(''); }}>Cancelar</button>
            </div>
          ) : (
            <button type="button" onClick={() => setBorrando(true)} style={{ border: 'none', background: 'none', color: 'var(--muted-foreground)', fontWeight: 700, fontSize: 13, padding: 8 }}>Borrar mi cuenta</button>
          )}
        </>
      )}
    </div>
  );
}
