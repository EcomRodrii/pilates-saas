'use client';

// «Clientes» del instructor: solo los de sus clases (lo decide el servidor). Ficha mínima: sus clases
// con él y, con consentimiento, sus avisos de salud y las notas propias. Nada de contacto, bonos ni cobros.
// ⚠️ Nada de esto se guarda en el dispositivo.

import { useCallback, useState } from 'react';
import Link from './enlace';
import { useManager } from './contexto';
import { Buscador, Cabecera, Esqueleto, Iniciales, Pantalla, Seccion, Vacio } from './piezas';
import { adelantar, EMPUJE, loSabido } from './recorrido';
import { Fallo, useRecordado, useServidor } from './use-servidor';
import { useEnLinea } from './usos';
import { ErrorGestion } from '@/lib/gestion/cliente';
import { CODIGO_SEGUNDO_PASO } from '@/lib/auth/doble-factor-reglas';
import { guardarNota, leerMiCliente, leerMisClientes, leerSaludDeCliente, type NotaDeSalud } from '@/lib/gestion/cliente-instructor';
import { textoEstadoClaseAlumna, type ClaseConAlumna } from '@/lib/student/alumnas-instructora';
import { TEXTO_SEVERIDAD, TEXTO_ZONA, type SaludAlumna } from '@/lib/datos-salud/salud-para-instructora';
import { MAX_CAMPO_NOTA, MAX_TEXTO_NOTA } from '@/lib/portal-instructora/nota-sesion';
import { SEMAFORO_META } from '@/lib/ficha-clinica';
import { fechaCorta, fechaLarga } from '@/lib/student/formato';
import { fechaEnZona } from '@/lib/student/agenda-instructora';

const cuando = (c: ClaseConAlumna) => `${fechaLarga(c.fecha)} · ${c.hora}`;

export function MisClientes() {
  const { sesion } = useManager();
  const [texto, setTexto] = useRecordado('mis-clientes', '');
  const cargar = useCallback(() => leerMisClientes(sesion), [sesion]);
  const { datos, error, reintentar } = useServidor(cargar, 'mis-clientes');
  const q = texto.trim().toLocaleLowerCase('es');
  const vistas = (datos ?? []).filter((a) => !q || a.nombre.toLocaleLowerCase('es').includes(q));

  return (
    <Pantalla>
      <Cabecera titulo="Clientes" sub="Los de tus clases" />
      <Buscador valor={texto} alCambiar={setTexto} etiqueta="Buscar clientes" />
      {error ? <Fallo error={error} reintentar={reintentar} />
        : !datos ? <Esqueleto />
          : vistas.length === 0 ? <Vacio titulo={q ? 'Nadie con ese nombre' : 'Todavía no hay clientes en tus clases'} />
            : (
              <Seccion etiqueta="Clientes" plana>
                {vistas.map((a) => (
                  <li key={a.socioId}>
                    <Link href={`/manager/clientes/${a.socioId}`} transitionTypes={EMPUJE} onClick={() => adelantar(a.socioId, { titulo: a.nombre })} className="gm-fila gm-fila-boton" data-testid="mi-cliente">
                      <Iniciales nombre={a.nombre} />
                      <span className="gm-fila-centro">
                        <span className="gm-fila-titulo">{a.nombre}</span>
                        <span className="gm-fila-detalle">{a.proxima ? `${a.proxima.tipo} · ${fechaCorta(a.proxima.fecha)} · ${a.proxima.hora}` : 'Sin próxima clase contigo'}</span>
                      </span>
                      {a.primeraClase && <span className="gm-etiqueta" data-tono="info">Primera vez</span>}
                    </Link>
                  </li>
                ))}
              </Seccion>
            )}
    </Pantalla>
  );
}

export function MiCliente({ socioId }: { socioId: string }) {
  const { sesion } = useManager();
  const cargar = useCallback(() => leerMiCliente(sesion, socioId), [sesion, socioId]);
  const { datos, error, reintentar } = useServidor(cargar, `mi-cliente:${socioId}`);

  const filaClase = (c: ClaseConAlumna, enlace: boolean) => {
    const contenido = (
      <>
        <span className="gm-fila-centro">
          <span className="gm-fila-titulo">{c.tipo}</span>
          <span className="gm-fila-detalle">{cuando(c)}</span>
        </span>
        <span className="gm-fila-dato">{textoEstadoClaseAlumna(c.estado)}</span>
      </>
    );
    return (
      <li key={c.sesionId}>
        {enlace
          ? <Link href={`/manager/clase/${c.sesionId}`} transitionTypes={EMPUJE} className="gm-fila gm-fila-boton">{contenido}</Link>
          : <div className="gm-fila">{contenido}</div>}
      </li>
    );
  };

  return (
    <Pantalla>
      <Cabecera atras titulo={datos?.nombre ?? loSabido(socioId)?.titulo ?? 'Cliente'} sub={datos?.primeraClase ? 'Aún no ha venido a ninguna clase del estudio' : null} />
      {error ? <Fallo error={error} reintentar={reintentar} />
        : datos === undefined ? <Esqueleto />
          : datos === null ? <Vacio titulo="No encontramos a este cliente" texto="Solo puedes ver a los clientes de tus clases de los últimos 30 días o de los próximos 30." />
            : (
              <>
                {datos.proximas.length > 0 && <Seccion titulo="Próximas clases contigo">{datos.proximas.map((c) => filaClase(c, true))}</Seccion>}
                <Salud socioId={datos.socioId} clases={datos.pasadas.filter((c) => c.estado === 'asistio' || c.estado === 'no-vino' || c.estado === 'sin-marcar')} />
                {datos.pasadas.length > 0 && <Seccion titulo="Clases anteriores">{datos.pasadas.map((c) => filaClase(c, false))}</Seccion>}
              </>
            )}
    </Pantalla>
  );
}

/** Se abre a propósito: cada apertura queda registrada en el estudio. */
function Salud({ socioId, clases }: { socioId: string; clases: ClaseConAlumna[] }) {
  const { sesion, alCaducar } = useManager();
  const enLinea = useEnLinea();
  const [salud, setSalud] = useState<SaludAlumna | null>(null);
  const [abriendo, setAbriendo] = useState(false);
  const [fallo, setFallo] = useState(false);
  // El estudio exige la verificación en dos pasos y esta cuenta no la tiene: se ofrece activarla.
  const [pideVerificacion, setPideVerificacion] = useState(false);

  const abrir = async () => {
    setAbriendo(true);
    setFallo(false);
    try {
      setSalud(await leerSaludDeCliente(sesion, socioId));
    } catch (e) {
      if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
      if (e instanceof ErrorGestion && e.message === CODIGO_SEGUNDO_PASO) setPideVerificacion(true);
      else setFallo(true);
    }
    setAbriendo(false);
  };

  const anadir = (nota: NotaDeSalud) => setSalud((s) => (s?.consentimiento === 'VIGENTE' ? { ...s, notas: [nota, ...s.notas] } : s));

  if (!salud) {
    return (
      <section className="gm-seccion" aria-label="Salud" data-testid="salud-cliente">
        <h2 className="gm-seccion-titulo">Salud</h2>
        <p className="gm-nota">Sus avisos para adaptar la clase y tus notas. El estudio apunta que los has consultado.</p>
        {fallo && <p role="alert" className="gm-nota" data-error>No hemos podido abrir sus avisos de salud. Vuelve a intentarlo.</p>}
        {pideVerificacion && <p role="alert" className="gm-nota">Tu estudio pide la verificación en dos pasos para ver datos de salud.</p>}
        <div className="gm-formulario-pie">
          {pideVerificacion ? (
            <Link className="gm-boton-secundario" href={`/verificar-acceso?activar=1&volver=/manager/clientes/${encodeURIComponent(socioId)}`}>Activar la verificación</Link>
          ) : (
            <button type="button" className="gm-boton-secundario" disabled={!enLinea || abriendo} onClick={() => void abrir()}>
              {abriendo ? 'Abriendo…' : 'Ver sus avisos de salud'}
            </button>
          )}
        </div>
      </section>
    );
  }
  if (salud.consentimiento !== 'VIGENTE') {
    return <p className="gm-nota" data-testid="salud-cliente">No ha dado su consentimiento para compartir datos de salud con el estudio.</p>;
  }
  return (
    <div data-testid="salud-cliente">
      <Seccion titulo={`Salud · ${SEMAFORO_META[salud.semaforo].label}`}>
        {salud.avisos.length === 0
          ? <li className="gm-fila"><span className="gm-fila-centro"><span className="gm-fila-detalle">Sin avisos de salud activos</span></span></li>
          : salud.avisos.map((a, i) => (
            <li key={i} className="gm-fila" data-testid="aviso-salud">
              <span className="gm-fila-centro">
                <span className="gm-fila-titulo">{a.etiqueta}</span>
                <span className="gm-fila-detalle gm-fila-texto">
                  {[a.zona ? TEXTO_ZONA[a.zona] : null, `Gravedad ${TEXTO_SEVERIDAD[a.severidad].toLowerCase()}`, ...a.restricciones].filter(Boolean).join(' · ')}
                </span>
              </span>
            </li>
          ))}
      </Seccion>
      {salud.notas.length > 0 && (
        <Seccion titulo="Tus notas">
          {salud.notas.map((n) => (
            <li key={n.id} className="gm-fila">
              <span className="gm-fila-centro">
                <span className="gm-fila-detalle">{fechaLarga(fechaEnZona(n.creadaEn))}</span>
                <span className="gm-fila-texto">
                  {[n.textoLibre, n.progreso && `Progreso: ${n.progreso}`, n.alertas && `A tener en cuenta: ${n.alertas}`, n.planProximaSesion && `Próxima sesión: ${n.planProximaSesion}`].filter(Boolean).join('\n')}
                </span>
              </span>
            </li>
          ))}
        </Seccion>
      )}
      <NotaNueva socioId={socioId} clases={clases} onGuardada={anadir} />
    </div>
  );
}

function NotaNueva({ socioId, clases, onGuardada }: { socioId: string; clases: ClaseConAlumna[]; onGuardada: (n: NotaDeSalud) => void }) {
  const { sesion, alCaducar } = useManager();
  const enLinea = useEnLinea();
  const [sesionId, setSesionId] = useState(clases[0]?.sesionId ?? '');
  const [campos, setCampos] = useState({ textoLibre: '', progreso: '', alertas: '', planProximaSesion: '' });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guardada, setGuardada] = useState(false);
  const escribir = (campo: keyof typeof campos, valor: string) => { setCampos((c) => ({ ...c, [campo]: valor })); setGuardada(false); };

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (guardando) return;
    if (!campos.textoLibre.trim()) { setError('Cuenta qué tal ha ido la clase.'); return; }
    setGuardando(true);
    setError(null);
    try {
      onGuardada(await guardarNota(sesion, socioId, { ...campos, sesionId: sesionId || null }));
      setCampos({ textoLibre: '', progreso: '', alertas: '', planProximaSesion: '' });
      setGuardada(true);
    } catch (e) {
      if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
      setError(e instanceof ErrorGestion ? e.message : 'No hemos podido guardar la nota. Vuelve a intentarlo.');
    }
    setGuardando(false);
  };

  return (
    <form className="gm-formulario gm-seccion" onSubmit={guardar} aria-label="Nueva nota">
      <h2 className="gm-seccion-titulo">Nueva nota</h2>
      <p className="gm-nota">La ves tú y la dirección del estudio. Escribe solo lo que sirve para sus clases.</p>
      <div className="gm-campos">
        {clases.length > 0 && (
          <label className="gm-campo">Clase
            <select value={sesionId} onChange={(e) => setSesionId(e.target.value)}>
              {clases.map((c) => <option key={c.sesionId} value={c.sesionId}>{c.tipo} · {cuando(c)}</option>)}
              <option value="">Sin una clase concreta</option>
            </select>
          </label>
        )}
        <label className="gm-campo">¿Qué tal ha ido?
          <textarea rows={4} maxLength={MAX_TEXTO_NOTA} value={campos.textoLibre} onChange={(e) => escribir('textoLibre', e.target.value)} />
        </label>
        <label className="gm-campo">Progreso (opcional)
          <input maxLength={MAX_CAMPO_NOTA} value={campos.progreso} onChange={(e) => escribir('progreso', e.target.value)} />
        </label>
        <label className="gm-campo">A tener en cuenta (opcional)
          <input maxLength={MAX_CAMPO_NOTA} value={campos.alertas} onChange={(e) => escribir('alertas', e.target.value)} />
        </label>
        <label className="gm-campo">Para la próxima sesión (opcional)
          <input maxLength={MAX_CAMPO_NOTA} value={campos.planProximaSesion} onChange={(e) => escribir('planProximaSesion', e.target.value)} />
        </label>
      </div>
      {error && <p role="alert" className="gm-nota" data-error>{error}</p>}
      {guardada && <p role="status" className="gm-nota">Nota guardada</p>}
      <div className="gm-formulario-pie">
        <button type="submit" className="gm-boton" disabled={!enLinea || guardando} data-testid="guardar-nota">
          {guardando ? 'Guardando…' : 'Guardar nota'}
        </button>
      </div>
    </form>
  );
}

