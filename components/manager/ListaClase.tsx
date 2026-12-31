'use client';

// Pasar lista en Tentare Manager. La lógica es la de la app de la instructora (`useListaEnVivo`: nada
// optimista, en vivo, respaldo cada 30 s); aquí cambian la pantalla y lo que puede hacer cada quien:
//
// - Un toque en la fila: «Ha venido» o quitarlo. Es lo que se hace en la puerta, y no pide nada más.
// - Equipo, además (como en el panel): corregir «No vino» y «Sin comprobar» con un toque en la fila, y
//   marcar «No ha venido» con «⋯» cuando la clase ya ha terminado. Antes de que termine no sale: nadie
//   marca una falta de una clase que está empezando.
// - Equipo, mientras la clase no ha empezado: quitar a alguien, aprobar, la lista de espera y quién la da. Con las
//   rutas y la política de cancelación del panel; lo que se dice después es lo que contesta el servidor.
// - Instructora: solo «Ha venido» y quitarlo, dentro de su ventana; lo demás lo corrige el estudio.
// - «Escanear QR» (si el estudio usa el control de acceso): la cámara encima de la lista, contra esta clase.
//   Mientras la clase es «de ahora» (la ventana de la lista de la instructora), también para el equipo.

import { useCallback, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { Check, Ellipsis, Minus, Pencil, QrCode, X } from 'lucide-react';
import { useRouter } from './enlace';
import { useManager } from './contexto';
import { useAhora, useEnLinea } from './usos';
import { HojaAcciones, type AccionHoja } from './hojas';
import { Abriendo, Cabecera, cuandoEs, EtiquetaEstado, Pantalla, Vacio } from './piezas';
import { estadoClase } from '@/lib/gestion/agenda-reglas';
import { EscanerDeClase } from './Escaner';
import { HojaClase } from './HojaClase';
import { HojaAforo } from './HojaAforo';
import { AnadirPersona } from './AnadirPersona';
import { QuienLaDa } from './QuienLaDa';
import { SinPlaza } from './SinPlaza';
import { ReabrirClase } from '@/components/calendario/reabrir-clase';
import { adelantar, EMPUJE } from './recorrido';
import { useListaEnVivo } from '@/lib/asistencia/use-lista-en-vivo';
import { cancelarClaseGestionCliente, ErrorGestion, leerLista, marcarEnLista } from '@/lib/gestion/cliente';
import { textoConfirmarCorreccion, textoTrasCancelar } from '@/lib/gestion/clase-reglas';
import { accionPermitida, equipoPuedeTocarClase, type AccionLista } from '@/lib/gestion/actor-reglas';
import { quitarDeClase, type Hecho } from '@/lib/gestion/cliente-clase';
import { pedirBaja } from '@/lib/gestion/cliente-instructor';
import { avisoQuitarExterna } from '@/lib/plataformas/fila-reserva';
import { avisoQuitarReserva, marcaReserva } from '@/lib/plazas-fijas-cancelacion';
import { CATEGORIAS_BAJA, type CategoriaBaja } from '@/lib/student/baja-instructora';
import { DETALLE_SIN_COMPROBAR } from '@/lib/asistencia/sin-comprobar';
import {
  DETALLE_AUTOMATICO, ETIQUETA_FILA, instructoraPuedeTocar, textoVinieron, textosExtra, vino,
  type EstadoFila,
} from '@/lib/asistencia/lista-clase';
import { horaEnZona, puedePasarLista, ventanaLista, type AlumnaEnLista, type ListaDeClase } from '@/lib/student/agenda-instructora';
import { fechaCorta } from '@/lib/student/formato';

const TEXTO_ACCION: Record<AccionLista, string> = {
  asistio: 'Ha venido',
  deshacer: 'Quitar asistencia',
  'no-vino': 'No ha venido',
  'quitar-no-vino': 'Dejar por marcar',
};

export function ListaClase() {
  const { id: sesionId } = useParams<{ id: string }>();
  const { sesion, alCaducar } = useManager();
  const router = useRouter();
  // Cada 5 s: el estado de la clase cambia de tramo sin refrescar.
  const ahora = useAhora(5_000);
  const enLinea = useEnLinea();
  const equipo = sesion.capacidades.equipo;
  const actor = equipo ? 'equipo' as const : 'instructora' as const;
  const [hoja, setHoja] = useState<{ alumna: AlumnaEnLista; fila: EstadoFila; acciones: AccionLista[] } | null>(null);
  const [quitar, setQuitar] = useState<AlumnaEnLista | null>(null);
  const [escaner, setEscaner] = useState(false);
  const [mover, setMover] = useState(false);
  const [aforo, setAforo] = useState(false);
  const [editar, setEditar] = useState(false);
  const [tipoNoSeCambia, setTipoNoSeCambia] = useState(false);
  const quienLaDa = useRef<{ abrir: () => void }>(null);
  const [hecho, setHecho] = useState<{ texto: string; error: boolean } | null>(null);
  const [confirmarCancelar, setConfirmarCancelar] = useState(false);
  /** La clase tiene asistencias registradas: el servidor pide confirmar que se corrigen antes de cancelarla. */
  const [confirmarCorreccion, setConfirmarCorreccion] = useState<{ asistidas: number; noVino: number; penalizacionesConRecibo?: number; cobroEnCurso?: number } | null>(null);
  const [cancelando, setCancelando] = useState(false);
  const [noPuedo, setNoPuedo] = useState(false);
  const [avisando, setAvisando] = useState(false);

  const leer = useCallback(async () => {
    try {
      return await leerLista(sesion, sesionId);
    } catch (e) {
      if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') alCaducar();
      throw e;
    }
  }, [sesion, sesionId, alCaducar]);
  const marcar = useCallback(
    (reservaId: string, accion: AccionLista) => marcarEnLista(sesion, sesionId, reservaId, accion),
    [sesion, sesionId],
  );
  const estaAbierta = useCallback(
    (c: ListaDeClase['clase']) => (equipo ? equipoPuedeTocarClase(c, ahora) : puedePasarLista(c, ahora)),
    [equipo, ahora],
  );
  const lista = useListaEnVivo({ studioId: sesion.studioId, activo: true, leer, marcar, estaAbierta, alCaducar });
  const { data, estado, reintentar, refrescar, abierta, alumnas, filas, cifras, enCurso, nota, tocar, confirmar } = lista;

  if (estado === 'loading' && !data) {
    return <Abriendo titulo="Lista" filas={6} />;
  }
  if (!data) {
    return (
      <Pantalla>
        <Cabecera atras titulo="Lista" />
        <Vacio
          titulo={estado === 'empty' ? 'No encontramos esta clase' : 'No hemos podido cargar la lista'}
          texto={estado === 'empty' ? (equipo ? 'Puede que sea de otra sede.' : 'Puede que ya no esté a tu nombre.') : undefined}
        >
          {estado !== 'empty' && <button type="button" className="gm-boton" onClick={reintentar}>Reintentar</button>}
        </Vacio>
      </Pantalla>
    );
  }

  const { clase } = data;
  const terminada = ahora > Date.parse(clase.fin);
  const tramo = estadoClase(clase, ahora);
  const puedeMarcar = abierta && enLinea;
  const puedeEscanear = sesion.qrAcceso && puedeMarcar && puedePasarLista(clase, ahora);
  // Mover hora o sala: solo el equipo y solo una clase que aún no ha empezado (el servidor lo vuelve a comprobar,
  // y manda las de una serie a «Más de esta clase»).
  const puedeMover = equipo && !clase.cancelada && enLinea && ahora < Date.parse(clase.inicio);
  const sub = cuandoEs(clase);
  const verFicha = sesion.capacidades.clientes
    ? (socioId: string, nombre: string) => { adelantar(socioId, { titulo: nombre }); router.push(`/manager/clientes/${socioId}`, { transitionTypes: EMPUJE }); } : null;
  // Quitar a alguien libera su plaza (y entra la siguiente de la espera): solo antes de empezar y sin asistencia marcada.
  const puedeQuitar = (fila: EstadoFila) => puedeMover && fila === 'por-marcar';
  async function alHacer(r: Hecho) {
    if (!r.ok && r.sesionCaducada) { alCaducar(); return; }
    setHecho({ texto: r.ok ? r.texto : r.error, error: !r.ok });
    // También si falla: pudo entrar, o alguien la cambió a la vez.
    await refrescar();
  }
  async function quitarA(a: AlumnaEnLista) {
    setHecho(null);
    await alHacer(await quitarDeClase(a.reservaId, 'CONFIRMADA', marcaReserva({ id: a.reservaId }, [])));
  }
  // Cancelar tiene las mismas condiciones que mover. Es de UNA clase: la serie entera, en «Más de esta clase».
  const puedeCancelar = puedeMover && !cancelando;
  // Una cancelación cortada a medias (la clase ya está cancelada pero aún hay reservas en la lista, porque la corrección de
  // las asistencias no llegó a hacerse): se ofrece completarla. El servidor la reanuda sin duplicar avisos ni bonos.
  const puedeCompletar = equipo && clase.cancelada && enLinea && ahora < Date.parse(clase.inicio) && !cancelando;
  async function cancelarClase(confirmarCorreccion = false, completando = false) {
    if (cancelando) return;
    setCancelando(true);
    setHecho(null);
    const r = await cancelarClaseGestionCliente({ sesionId, ...(confirmarCorreccion ? { confirmarCorreccion: true } : {}) });
    setCancelando(false);
    if (!r.ok) {
      if (r.sesionCaducada) { alCaducar(); return; }
      // Con asistencias registradas no se cancela a ciegas ni se bloquea: se pide una segunda confirmación que dice qué se corrige.
      if (r.requiereConfirmacion) { setConfirmarCorreccion(r.requiereConfirmacion); return; }
      // «Completar la cancelación» sobre una clase que ya no tiene nada pendiente no es un fallo.
      if (completando && r.error === 'Esa clase ya está cancelada.') { setHecho({ texto: 'No queda nada por completar: la clase está cancelada.', error: false }); return; }
      setHecho({ texto: r.error, error: true });
      if (r.claseCancelada) void refrescar();
      return;
    }
    setHecho(textoTrasCancelar(r));
    void refrescar();
  }
  // El instructor avisa de que no puede darla: no la cancela, se busca quién la cubra. Solo antes de que empiece.
  const puedeAvisarBaja = sesion.rol === 'INSTRUCTOR' && !clase.cancelada && enLinea && ahora < Date.parse(clase.inicio);
  async function avisarBaja(categoria: CategoriaBaja | null) {
    if (avisando) return;
    setAvisando(true);
    setHecho(null);
    try {
      const r = await pedirBaja(sesion, sesionId, categoria);
      setHecho({ texto: r.yaAvisada ? 'El estudio ya estaba avisado.' : 'Avisado. La clase sigue a tu nombre hasta que alguien la cubra.', error: false });
    } catch (e) {
      if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
      setHecho({ texto: e instanceof ErrorGestion ? e.message : 'No hemos podido avisar al estudio. Inténtalo de nuevo.', error: true });
    }
    setAvisando(false);
  }
  const aviso = !enLinea ? 'Sin conexión: para marcar necesitas red.'
    : abierta ? null
      : clase.cancelada ? 'Esta clase está cancelada.'
        : ahora < ventanaLista(clase).abreMs
          ? `La lista se abre a las ${horaEnZona(new Date(ventanaLista(clase).abreMs).toISOString())}.`
          : 'La lista ya está cerrada. Si falta alguien por marcar, díselo al estudio.';

  /** Lo que se puede hacer con esta fila, en el orden en que se ofrece. */
  const accionesDe = (fila: EstadoFila): AccionLista[] => {
    const orden: AccionLista[] = ['asistio', 'quitar-no-vino', 'no-vino', 'deshacer'];
    return orden.filter((a) => accionPermitida(actor, a, fila) && (a !== 'no-vino' || terminada));
  };

  return (
    <Pantalla>
      <Cabecera
        atras
        titulo={clase.tipo}
        sub={equipo && data.instructora && !puedeMover ? `${sub} · ${data.instructora.nombre}` : sub}
      />
      <div className="gm-estado-clase"><EtiquetaEstado estado={tramo} /></div>
      {/* Cancelada por un festivo ya retirado: se reabre aquí, clase a clase. El servidor decide quién puede. */}
      {equipo && clase.cancelada && enLinea && ahora < Date.parse(clase.inicio) && (
        <div className="gm-accion-clase">
          <ReabrirClase key={sesionId} sesionId={sesionId} alReabrir={() => { void refrescar(); }} claseBoton="gm-boton-secundario" clasePrincipal="gm-boton" />
        </div>
      )}
      {puedeCompletar && (
        <button type="button" className="gm-boton gm-ancho" data-testid="completar-cancelacion" onClick={() => { void cancelarClase(true, true); }}>
          Completar la cancelación
        </button>
      )}
      {hecho && (hecho.error
        ? <p className="gm-aviso" role="alert" data-error>{hecho.texto}</p>
        : <p className="gm-aviso" role="status">{hecho.texto}</p>)}
      {/* Arriba, antes de la lista: con muchos apuntados quedaba fuera de la pantalla y parecía que no existía. */}
      {puedeMover && (
        <button type="button" className="gm-boton-secundario gm-ancho" aria-haspopup="dialog" onClick={() => setEditar(true)}>
          <Pencil aria-hidden size={18} />
          Editar clase
        </button>
      )}
      {equipo && (tramo === 'en-curso' || tramo === 'finalizada') && (
        <p className="gm-aviso" role="status" data-testid="clase-sin-cambios">
          {tramo === 'finalizada' ? 'Esta clase ya ha terminado; no se puede cambiar.' : 'Esta clase ya ha empezado; no se puede cambiar.'}
        </p>
      )}
      {equipo && data.proximas && (
        <section aria-label="Próximas de esta serie" className="gm-seccion">
          <p className="gm-nota">Es de una serie. Puedes cambiar las próximas, una a una:</p>
          <ul className="gm-lista">
            {data.proximas.map((c) => (
              <li key={c.id}>
                <button type="button" className="gm-fila gm-fila-boton" onClick={() => router.push(`/manager/clase/${c.id}`, { transitionTypes: EMPUJE })}>
                  <span className="gm-fila-centro"><span className="gm-fila-titulo">{fechaCorta(c.fecha)} · {c.hora}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {puedeEscanear && (
        <button type="button" className="gm-boton gm-ancho" onClick={() => setEscaner(true)}>
          <QrCode aria-hidden size={20} />
          Escanear QR
        </button>
      )}
      {cifras.reservas === 0 ? (
        <Vacio titulo="Nadie ha reservado esta clase" />
      ) : (
        <section aria-label={`Lista de ${clase.tipo}`} className="gm-seccion">
          <p className="gm-resumen gm-num" data-testid="resumen-lista">
            <span aria-live="polite" className="gm-resumen-fuerte">{textoVinieron(cifras, terminada)}</span>
            {textosExtra(cifras).map((t) => <span key={t}> · {t}</span>)}
          </p>
          {aviso && <p role="status" className="gm-aviso" data-testid="aviso-lista">{aviso}</p>}
          <ul className="gm-lista">
            {alumnas.map((a, i) => {
              const fila = filas[i];
              const acciones = puedeMarcar ? accionesDe(fila) : [];
              const esperando = Boolean(enCurso[a.reservaId]);
              // El toque directo: marcar o quitar «Ha venido». Lo demás, en la hoja.
              const directa: AccionLista | null = fila === 'por-marcar' && acciones.includes('asistio') ? 'asistio'
                : vino(fila) && acciones.includes('deshacer') ? 'deshacer' : null;
              const enHoja = acciones.filter((x) => x !== directa);
              const abrirHoja = () => setHoja({ alumna: a, fila, acciones: directa ? enHoja : acciones });
              const conMas = enHoja.length > 0 || (verFicha && a.socioId) || puedeQuitar(fila);
              const alTocar = directa ? () => void tocar(a.reservaId, directa) : conMas ? abrirHoja : null;
              const detalle = [a.maquina, fila === 'vino-auto' ? ETIQUETA_FILA['vino-auto'] : null].filter(Boolean).join(' · ');
              const notaFila = nota?.id === a.reservaId ? nota : null;
              const contenido = (
                <>
                  <span
                    className="gm-marca"
                    data-marcada={vino(fila) || undefined}
                    data-no={fila === 'no-vino' || undefined}
                    data-duda={fila === 'sin-comprobar' || undefined}
                    data-esperando={esperando || undefined}
                    aria-hidden
                  >
                    {vino(fila) ? <Check size={16} strokeWidth={3} /> : fila === 'no-vino' ? <X size={14} strokeWidth={3} /> : fila === 'sin-comprobar' ? <Minus size={14} strokeWidth={3} /> : null}
                  </span>
                  <span className="gm-fila-centro">
                    <span className="gm-fila-titulo">{a.nombre}</span>
                    {detalle && (
                      <span className="gm-fila-detalle" title={fila === 'vino-auto' ? DETALLE_AUTOMATICO : undefined}>{detalle}</span>
                    )}
                  </span>
                  {(fila === 'no-vino' || fila === 'sin-comprobar') && (
                    <span className="gm-etiqueta" data-tono={fila === 'no-vino' ? 'peligro' : undefined} title={fila === 'sin-comprobar' ? DETALLE_SIN_COMPROBAR : undefined}>
                      {ETIQUETA_FILA[fila]}
                    </span>
                  )}
                </>
              );
              return (
                <li key={a.reservaId} data-testid="alumna-en-lista" data-fila={fila}>
                  <div className="gm-fila-lista">
                    {alTocar ? (
                      <button
                        type="button"
                        className="gm-fila gm-fila-boton"
                        aria-pressed={directa ? vino(fila) : undefined}
                        aria-haspopup={directa ? undefined : 'dialog'}
                        aria-busy={esperando || undefined}
                        disabled={esperando}
                        onClick={alTocar}
                      >
                        {contenido}
                      </button>
                    ) : (
                      <div className="gm-fila">{contenido}</div>
                    )}
                    {directa && conMas && (
                      <button type="button" className="gm-icono gm-fila-mas" aria-label={`Más opciones para ${a.nombre}`} aria-haspopup="dialog" onClick={abrirHoja}>
                        <Ellipsis aria-hidden size={20} />
                      </button>
                    )}
                  </div>
                  {notaFila && (
                    <p role={notaFila.error ? 'alert' : 'status'} className="gm-nota" data-error={notaFila.error || undefined}>
                      {notaFila.texto}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          {!equipo && filas.some((f) => !instructoraPuedeTocar(f)) && (
            <p className="gm-pie">«No vino» y «Sin comprobar» los corrige el estudio.</p>
          )}
        </section>
      )}

      {equipo && (
        <SinPlaza sesionId={sesionId} lista={data} puede={puedeMover} verFicha={verFicha} alHacer={alHacer} />
      )}

      {puedeMover && (
        <QuienLaDa
          ref={quienLaDa}
          key={data.instructora?.id}
          sesionId={sesionId}
          clase={`${clase.tipo}, ${sub.toLowerCase()}`}
          actual={data.instructora ?? null}
          alHacer={(r) => void alHacer(r)}
        />
      )}

      {equipo && sesion.capacidades.clientes && !clase.cancelada && enLinea && !terminada && (
        <AnadirPersona sesionId={sesionId} alApuntar={(texto) => { setHecho({ texto, error: false }); void refrescar(); }} />
      )}

      {puedeAvisarBaja && (
        <div className="gm-accion-clase">
          <button type="button" className="gm-boton-secundario" data-peligro disabled={avisando} aria-haspopup="dialog" onClick={() => setNoPuedo(true)}>
            No puedo dar esta clase
          </button>
        </div>
      )}
      {sesion.rol === 'INSTRUCTOR' && (
        <HojaAcciones
          abierta={noPuedo}
          titulo="No puedo dar esta clase"
          sub="Avisamos al estudio para buscar quién la cubra. El motivo es opcional."
          alCerrar={() => setNoPuedo(false)}
          acciones={[
            ...CATEGORIAS_BAJA.map((c): AccionHoja => ({ texto: c.etiqueta, alElegir: () => { void avisarBaja(c.valor); } })),
            { texto: 'Avisar sin decir el motivo', alElegir: () => { void avisarBaja(null); } },
          ]}
        />
      )}

      {escaner && (
        <EscanerDeClase
          sesionId={sesionId}
          sub={`${clase.tipo} · ${sub}`}
          alMarcar={confirmar}
          alCerrar={() => setEscaner(false)}
        />
      )}

      {equipo && (
        <HojaAcciones
          abierta={editar}
          titulo="Editar clase"
          sub={clase.serie ? `Es de una serie. Solo esta clase (${sub.toLowerCase()}), salvo que elijas editar la serie.` : `${clase.tipo} · ${sub}`}
          alCerrar={() => setEditar(false)}
          acciones={[
            // La serie la edita el formulario del panel, que dice a cuántas clases y a quién toca antes de guardar.
            ...(clase.serie ? [{ texto: 'Editar la serie: esta y las siguientes, o toda', alElegir: () => router.push(`/calendario?sesion=${sesionId}&completo=1&editar=1`) }] : []),
            { texto: 'Día, hora, duración y sala', alElegir: () => setMover(true) },
            { texto: 'Tipo de clase', alElegir: () => setTipoNoSeCambia(true) },
            ...(clase.aforo != null ? [{ texto: `Aforo (${clase.aforo} ${clase.aforo === 1 ? 'plaza' : 'plazas'})`, alElegir: () => setAforo(true) }] : []),
            ...(data.instructora?.cubierta ? [] : [{ texto: 'Quién la da', alElegir: () => quienLaDa.current?.abrir() }]),
            ...(puedeCancelar ? [{ texto: 'Cancelar la clase', peligro: true, alElegir: () => setConfirmarCancelar(true) }] : []),
            // Cancelar la serie lo confirma el panel, que dice cuántas clases y reservas se lleva antes de hacerlo.
            ...(puedeCancelar && clase.serie ? [
              { texto: 'Cancelar esta y las siguientes', peligro: true, alElegir: () => router.push(`/calendario?sesion=${sesionId}&completo=1&cancelar=serie`) },
              { texto: 'Cancelar toda la serie', peligro: true, alElegir: () => router.push(`/calendario?sesion=${sesionId}&completo=1&cancelar=toda`) },
            ] : []),
          ]}
        />
      )}

      {/* Desactivado: el tipo decide con qué bono se paga y no hay forma de ver un pago a medias de esta clase. */}
      {equipo && (
        <HojaAcciones
          confirmar
          abierta={tipoNoSeCambia}
          titulo="El tipo no se cambia desde el móvil"
          sub="El tipo decide con qué bono se paga y puede haber un pago a medias. Por ahora, si la clase no tiene reservas, cancélala y crea otra."
          textoCerrar="Entendido"
          alCerrar={() => setTipoNoSeCambia(false)}
          acciones={[]}
        />
      )}

      {equipo && (
        <HojaClase
          modo={mover ? {
            tipo: 'mover', sesionId, titulo: `${clase.tipo} · ${sub}`, fecha: clase.fecha, hora: clase.hora,
            duracionMin: Math.round((Date.parse(clase.fin) - Date.parse(clase.inicio)) / 60_000), serie: clase.serie,
          } : null}
          alCerrar={() => setMover(false)}
          alGuardar={(t) => { setHecho({ texto: t, error: false }); void refrescar(); }}
        />
      )}

      {equipo && (
        <HojaAforo
          clase={aforo && clase.aforo != null ? { sesionId, titulo: `${clase.tipo} · ${sub}`, aforo: clase.aforo } : null}
          alCerrar={() => setAforo(false)}
          alCaducar={alCaducar}
          alGuardar={(t) => { setHecho({ texto: t, error: false }); void refrescar(); }}
        />
      )}

      {equipo && (
        <HojaAcciones
          confirmar
          abierta={confirmarCancelar}
          titulo="¿Cancelar esta clase?"
          sub={`${clase.tipo} · ${sub}. Se cancelan las reservas activas, se avisa por correo a las clientas con correo y se devuelve la sesión del bono según la política del estudio. Solo esta clase: si es de una serie, las demás siguen.`}
          alCerrar={() => setConfirmarCancelar(false)}
          textoCerrar="Mantener la clase"
          acciones={[{ texto: 'Cancelar la clase', peligro: true, alElegir: () => { void cancelarClase(); } }]}
        />
      )}

      {equipo && (
        <HojaAcciones
          confirmar
          abierta={confirmarCorreccion != null}
          titulo="Esta clase tiene asistencias registradas"
          sub={confirmarCorreccion ? textoConfirmarCorreccion(confirmarCorreccion) : undefined}
          alCerrar={() => setConfirmarCorreccion(null)}
          textoCerrar="Mantener la clase"
          acciones={[{ texto: 'Corregir y cancelar', peligro: true, alElegir: () => { setConfirmarCorreccion(null); void cancelarClase(true); } }]}
        />
      )}

      <HojaAcciones
        abierta={hoja != null}
        titulo={hoja?.alumna.nombre ?? ''}
        sub={hoja ? ETIQUETA_FILA[hoja.fila] : undefined}
        alCerrar={() => setHoja(null)}
        acciones={!hoja ? [] : [
          ...hoja.acciones.map((accion): AccionHoja => ({
            texto: accion === 'quitar-no-vino' ? `Quitar «${ETIQUETA_FILA[hoja.fila]}»` : TEXTO_ACCION[accion],
            peligro: accion === 'no-vino',
            alElegir: () => void tocar(hoja.alumna.reservaId, accion),
          })),
          ...(verFicha && hoja.alumna.socioId ? [{ texto: 'Ver ficha', alElegir: () => { if (hoja.alumna.socioId) verFicha(hoja.alumna.socioId, hoja.alumna.nombre); } }] : []),
          ...(puedeQuitar(hoja.fila) ? [{ texto: 'Quitar de la clase', peligro: true, alElegir: () => setQuitar(hoja.alumna) }] : []),
        ]}
      />
      {equipo && (
        <HojaAcciones
          confirmar
          abierta={quitar != null}
          titulo={quitar ? `¿Quitar a ${quitar.nombre}?` : ''}
          sub={quitar ? `${avisoQuitarExterna(quitar.plataforma ?? null) ?? avisoQuitarReserva('CONFIRMADA', marcaReserva({ id: quitar.reservaId }, []))} Se aplica tu política de cancelación.` : undefined}
          alCerrar={() => setQuitar(null)}
          textoCerrar="Mantener"
          acciones={[{ texto: 'Quitar', peligro: true, alElegir: () => { if (quitar) void quitarA(quitar); } }]}
        />
      )}
    </Pantalla>
  );
}
