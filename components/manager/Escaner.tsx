'use client';

// Escanear el QR de acceso en Tentare Manager. La máquina es la misma que la del mostrador del panel y la de
// la instructora (`useEscaneoAcceso`: nada optimista, el 🟢 se cierra solo, el 🟠 espera a que alguien
// decida); aquí cambian la pantalla —la cámara arriba y el resultado en una hoja que se lee a un brazo de
// distancia— y las rutas, que elige `transporteEscaneo` según quién escanea.
//
// - Desde la lista de una clase (equipo e instructora): contra ESA clase, encima de la lista, que se entera
//   al momento de quién ha entrado.
// - Desde «Hoy» o «Llegadas» (equipo): contra todas las de ahora. Si tiene reserva en dos, se elige.

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, DoorOpen, Loader2, XCircle } from 'lucide-react';
import { useManager } from './contexto';
import { useAhora, useEnLinea } from './usos';
import { Cabecera, Esqueleto, Vacio } from './piezas';
import { INICIO_MANAGER } from '@/lib/gestion/rutas';
import { useEscaneoAcceso } from '@/components/acceso/use-escaneo-acceso';
import { leerAgenda, transporteEscaneo, type ClaseGestion } from '@/lib/gestion/cliente';
import { useLectura } from '@/lib/gestion/use-lectura';
import { clasesParaEscanear } from '@/lib/gestion/agenda-reglas';
import { horaEnZona, ventanaLista } from '@/lib/student/agenda-instructora';
import { hoyISO } from '@/lib/student/formato';
import {
  ETIQUETA_ACCION_ACCESO, ETIQUETA_TIPO_ACCESO, detallesAcceso, explicacionAcceso, horaAcceso, tituloAcceso, tonoAcceso,
} from '@/lib/acceso/textos-acceso';
import type { AccionAcceso, ClaseDetalle, RespuestaEscaneo } from '@/lib/acceso/escanear-servidor';
import type { EstadoEnLista } from '@/lib/student/agenda-instructora';

/** Un 🟢 se queda lo justo para leerlo y deja paso a la siguiente de la cola. */
const CIERRE_PERMITIDO_MS = 4000;

const ICONO = { PERMITIDO: CheckCircle2, REVISAR: AlertTriangle, DENEGADO: XCircle } as const;

const lugar = (c: ClaseDetalle) => [c.nombre, horaAcceso(c.inicio), c.sala].filter(Boolean).join(' · ');

export function Escaner({ sesionId, alMarcar }: {
  /** La clase contra la que se comprueba; `null` = las de ahora (solo el equipo). */
  sesionId: string | null;
  /** La lista de detrás, si la hay: quién acaba de entrar o de dejar de estarlo. */
  alMarcar?: (reservaId: string, estado: EstadoEnLista) => void;
}) {
  const { sesion, alCaducar } = useManager();
  const enLinea = useEnLinea();
  const equipo = sesion.capacidades.equipo;
  const alMarcarRef = useRef(alMarcar);
  useEffect(() => { alMarcarRef.current = alMarcar; });

  const base = transporteEscaneo(sesion, sesionId);
  const lector = useEscaneoAcceso({
    transporte: {
      ...base,
      deshacer: base.deshacer && (async (r) => {
        const x = await base.deshacer!(r);
        if (x.ok && r.reservaId) alMarcarRef.current?.(r.reservaId, x.datos as EstadoEnLista);
        return x;
      }),
    },
    sesionId,
    cierreMs: CIERRE_PERMITIDO_MS,
    alRegistrar: (r) => { if (r.asistenciaMarcada && r.reservaId) alMarcarRef.current?.(r.reservaId, 'asistio'); },
    alCaducar,
  });
  const { videoRef, camara, preparando, encender, resultado, error, enviando } = lector;

  // Se llega aquí para escanear: la cámara se pide al entrar, sin un toque más. Si el navegador no la da
  // sin un gesto, queda el botón.
  useEffect(() => {
    void encender();
  }, [encender]);

  return (
    <div className="gm-escaner">
      <div className="gm-visor">
        <video ref={videoRef} playsInline muted />
        {camara === 'activa' && !resultado && <div className="gm-visor-marco" aria-hidden />}
        {camara !== 'activa' && (
          <div className="gm-visor-estado">
            {camara === 'apagada' && <button type="button" className="gm-boton" onClick={() => void encender()}>Encender la cámara</button>}
            {camara === 'pidiendo' && <p>Pidiendo permiso para la cámara…</p>}
            {camara === 'sin-permiso' && <p>Sin permiso para la cámara. Actívalo en los ajustes del móvil, o márcala en la lista.</p>}
          </div>
        )}
        {preparando && !resultado && !enviando && <p className="gm-visor-comprobando" role="status">Preparando el lector…</p>}
        {enviando && <p className="gm-visor-comprobando" role="status">Comprobando…</p>}
      </div>

      {!enLinea && <p className="gm-aviso" role="status">Sin conexión: para comprobar un QR necesitas red.</p>}

      {error && !resultado && (
        <div role="alert" className="gm-escaner-error">
          <p>{error}</p>
          <div className="gm-escaner-error-acciones">
            {lector.reintentable && <button type="button" className="gm-enlace" onClick={lector.reintentar}>Reintentar</button>}
            <button type="button" className="gm-enlace" onClick={lector.cerrar}>Escanear otra</button>
          </div>
        </div>
      )}

      {resultado && (
        <Resultado
          r={resultado}
          equipo={equipo}
          claseFija={sesionId}
          seCierra={lector.seCierra}
          enviando={enviando}
          decidiendo={lector.decidiendo}
          // Con la tarjeta puesta, un error de elegir clase también se dice aquí.
          errorDecision={lector.errorDecision ?? error}
          abriendoPuerta={lector.abriendoPuerta}
          deshaciendo={lector.deshaciendo}
          deshecha={lector.deshecha}
          marcando={lector.marcando}
          onMarcar={() => void lector.marcar()}
          onDecidir={(a) => void lector.decidir(a)}
          onElegirClase={lector.elegirClase}
          onAbrirPuerta={equipo ? () => void lector.abrirPuerta() : undefined}
          onDeshacer={() => void lector.deshacer()}
          onOtra={lector.cerrar}
        />
      )}
    </div>
  );
}

/** El instructor escanea contra una clase suya: la que toca ahora o, si hay varias, la que elija. */
function EscanerDeMiClase() {
  const { sesion, alCaducar } = useManager();
  const ahora = useAhora();
  const hoy = hoyISO(new Date(ahora));
  const cargar = useCallback(() => leerAgenda(sesion, hoy, hoy), [sesion, hoy]);
  const { datos, error, refrescar } = useLectura<ClaseGestion[]>({ sesion, que: `dia:${hoy}`, cargar, guardar: true, alCaducar });
  const [elegida, setElegida] = useState<string | null>(null);

  if (!datos) {
    return error ? (
      <Vacio titulo={error === 'sin-red' ? 'Sin conexión' : 'No hemos podido cargar tus clases'}>
        <button type="button" className="gm-boton" onClick={() => void refrescar()}>Reintentar</button>
      </Vacio>
    ) : <Esqueleto />;
  }

  const { directa, abiertas, siguiente } = clasesParaEscanear(datos, ahora);
  const abierta = abiertas.find(c => c.id === elegida) ?? null;
  // La elegida se queda mientras dure, aunque empiece otra; ya terminada deja de estar entre las abiertas.
  if (directa && directa.id !== elegida && !abierta) setElegida(directa.id);
  const clase = abierta ?? directa;

  if (clase) {
    return (
      <>
        <p className="gm-resumen gm-num" data-testid="clase-del-escaner">{clase.hora} · {clase.tipo}</p>
        <Escaner key={clase.id} sesionId={clase.id} />
      </>
    );
  }
  const porElegir = abiertas.length > 0;
  return (
    <Vacio
      titulo={porElegir ? '¿De qué clase?' : 'Ahora no tienes ninguna clase abierta'}
      texto={porElegir ? undefined : siguiente
        ? `El escáner se abre a las ${horaEnZona(new Date(ventanaLista(siguiente).abreMs).toISOString())}, para tu clase de las ${siguiente.hora}.`
        : 'El escáner se abre una hora antes de cada clase tuya.'}
    >
      {abiertas.map(c => (
        <button key={c.id} type="button" className="gm-boton" onClick={() => setElegida(c.id)}>
          {c.hora} · {c.tipo}
        </button>
      ))}
      {!porElegir && <Link href={INICIO_MANAGER} className="gm-enlace">Ir a Hoy</Link>}
    </Vacio>
  );
}

/** `/manager/escanear`: el equipo, contra todas las clases de ahora (recepción, en la puerta). */
export function PantallaEscanear() {
  const { sesion } = useManager();
  let cuerpo: React.ReactNode;
  if (!sesion.qrAcceso) {
    cuerpo = <Vacio titulo="El control de acceso con QR está desactivado" texto={sesion.rol === 'PROPIETARIO' ? 'Actívalo en Más, en Ajustes.' : 'Lo activa la propietaria, en Ajustes.'} />;
  } else if (sesion.capacidades.equipo) {
    cuerpo = <Escaner sesionId={null} />;
  } else {
    cuerpo = <EscanerDeMiClase />;
  }
  return (
    <main className="gm-pantalla">
      <Cabecera atras titulo="Escanear" sub={sesion.capacidades.equipo && sesion.qrAcceso ? 'Clases de ahora' : null} />
      {cuerpo}
    </main>
  );
}

/** El escáner encima de la lista de una clase, a pantalla completa. «Cerrar» o Esc vuelven a la lista. */
export function EscanerDeClase({ sesionId, sub, alMarcar, alCerrar }: {
  sesionId: string;
  sub: string;
  alMarcar: (reservaId: string, estado: EstadoEnLista) => void;
  alCerrar: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} className="gm-escaner-dialogo" aria-label="Escanear QR" onClose={alCerrar}>
      <header className="gm-cabecera">
        <div className="gm-cabecera-fila">
          <h2 className="gm-titulo">Escanear</h2>
          <button type="button" className="gm-enlace" onClick={alCerrar}>Cerrar</button>
        </div>
        <p className="gm-sub">{sub}</p>
      </header>
      <Escaner sesionId={sesionId} alMarcar={alMarcar} />
    </dialog>
  );
}

function Iniciales({ nombre }: { nombre: string }) {
  const ini = nombre.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');
  return <span className="gm-resultado-foto gm-resultado-iniciales" aria-hidden>{ini || '?'}</span>;
}

/** El resultado, en una hoja abajo: el color y el título se leen desde la puerta; debajo, el porqué y qué hacer. */
function Resultado({
  r, equipo, claseFija, seCierra, enviando, decidiendo, errorDecision, abriendoPuerta, deshaciendo, deshecha, marcando,
  onDecidir, onElegirClase, onAbrirPuerta, onDeshacer, onMarcar, onOtra,
}: {
  r: RespuestaEscaneo;
  equipo: boolean;
  claseFija: string | null;
  seCierra: boolean;
  enviando: boolean;
  decidiendo: AccionAcceso | null;
  errorDecision: string | null;
  abriendoPuerta: boolean;
  deshaciendo: boolean;
  deshecha: boolean;
  marcando: boolean;
  onMarcar: () => void;
  onDecidir: (a: AccionAcceso) => void;
  onElegirClase: (sesionId: string) => void;
  onAbrirPuerta?: () => void;
  onDeshacer: () => void;
  onOtra: () => void;
}) {
  // La confirmación vale para ESTA tarjeta: con otra lectura se vuelve a pedir.
  const [porConfirmar, setPorConfirmar] = useState<number | string | null>(null);
  const clave = r.escaneoId ?? r.reservaId;
  const confirmando = porConfirmar !== null && porConfirmar === clave;
  const tono = tonoAcceso(r);
  const Icono = ICONO[tono];
  const datos = { clase: r.clase, otraClase: r.otraClase, plazaFija: r.plazaFija, yaEntroEn: r.yaEntroEn, avisos: r.avisos, claseEmpezada: r.claseEmpezada, estadoReserva: r.estadoReserva, asistenciaAlTerminar: r.asistenciaAlTerminar, porMarcar: r.porMarcar };
  const detalles = detallesAcceso(r.motivo, datos);
  // La clase solo se dice si no es la que ya se sabe (se escanea desde su lista).
  const clase = r.clase && r.clase.id !== claseFija
    ? [lugar(r.clase), r.tipoAcceso ? ETIQUETA_TIPO_ACCESO[r.tipoAcceso] : null].filter(Boolean).join(' · ')
    : r.tipoAcceso && r.tipoAcceso !== 'RESERVA' ? ETIQUETA_TIPO_ACCESO[r.tipoAcceso] : null;
  const estados = [
    r.asistenciaMarcada ? 'Asistencia registrada.' : null,
    deshecha ? 'Asistencia quitada.' : null,
    r.asistenciaAlTerminar ? 'Esta clase no pasa lista: la asistencia se marcará sola al terminar.' : null,
    r.puerta === 'abierta' ? 'Puerta abierta.' : null,
  ].filter(Boolean);

  return (
    <section
      className="gm-resultado"
      role="status"
      aria-live="assertive"
      aria-label={tituloAcceso(r)}
      data-testid="resultado-acceso"
      data-veredicto={r.veredicto}
      data-tono={tono}
    >
      <div className="gm-resultado-banda">
        <Icono aria-hidden size={26} strokeWidth={2.2} />
        <p className="gm-resultado-titulo">{tituloAcceso(r)}</p>
        {seCierra && <span className="gm-resultado-cuenta" style={{ animationDuration: `${CIERRE_PERMITIDO_MS}ms` }} aria-hidden />}
      </div>

      <div className="gm-resultado-cuerpo">
        <div className="gm-resultado-quien">
          {r.alumna && (r.alumna.foto
            // eslint-disable-next-line @next/next/no-img-element -- URL firmada y corta de un bucket privado: next/image no aporta nada aquí.
            ? <img src={r.alumna.foto} alt="" className="gm-resultado-foto" />
            : <Iniciales nombre={r.alumna.nombre} />)}
          <div className="gm-resultado-centro">
            {r.alumna && <p className="gm-resultado-nombre">{r.alumna.nombre}</p>}
            <p className="gm-resultado-texto">{explicacionAcceso(r.motivo, datos)}</p>
            {clase && <p className="gm-resultado-detalle">{clase}</p>}
          </div>
        </div>

        {detalles.map((d) => <p key={d} className="gm-resultado-linea">{d}</p>)}
        {!equipo && r.motivo === 'PENDIENTE_APROBACION' && (
          <p className="gm-resultado-linea">Aprobarla es cosa del estudio: avísales si tiene que entrar.</p>
        )}

        {r.candidatas.length > 0 && (
          <ul className="gm-lista gm-resultado-clases" aria-label="Clases de ahora">
            {r.candidatas.map((c) => (
              <li key={c.id}>
                <button type="button" className="gm-fila gm-fila-boton" disabled={enviando} onClick={() => onElegirClase(c.id)}>
                  <span className="gm-fila-centro">
                    <span className="gm-fila-titulo">{c.nombre}</span>
                    <span className="gm-fila-detalle">{[horaAcceso(c.inicio), c.sala].filter(Boolean).join(' · ')}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {r.acciones.length > 0 && (
          <div className="gm-resultado-acciones">
            {r.acciones.map((a) => (
              <button
                key={a}
                type="button"
                className={a === 'NO_PERMITIR' ? 'gm-boton-secundario' : 'gm-boton'}
                data-peligro={a === 'NO_PERMITIR' || undefined}
                disabled={decidiendo !== null}
                aria-busy={decidiendo === a || undefined}
                onClick={() => onDecidir(a)}
              >
                {decidiendo === a && <Loader2 aria-hidden size={18} className="gm-girando" />}
                {ETIQUETA_ACCION_ACCESO[a]}
              </button>
            ))}
          </div>
        )}
        {r.porMarcar && (confirmando ? (
          <>
            <p className="gm-resultado-linea">¿Marcar la asistencia de {r.alumna?.nombre ?? 'esta persona'}?</p>
            <div className="gm-resultado-acciones">
              <button type="button" className="gm-boton" disabled={marcando} aria-busy={marcando || undefined} onClick={onMarcar}>
                {marcando && <Loader2 aria-hidden size={18} className="gm-girando" />}
                Sí, marcar
              </button>
              <button type="button" className="gm-boton-secundario" disabled={marcando} onClick={() => setPorConfirmar(null)}>Cancelar</button>
            </div>
          </>
        ) : (
          <div className="gm-resultado-acciones">
            <button type="button" className="gm-boton-secundario" onClick={() => setPorConfirmar(clave)}>Marcar asistencia</button>
          </div>
        ))}
        {/* La puerta de Kisi no se abre sola: la abre quien mira, cuando ha visto a la alumna. */}
        {(r.puerta === 'disponible' || r.puerta === 'fallo') && r.escaneoId != null && onAbrirPuerta && (
          <div className="gm-resultado-acciones">
            <button type="button" className="gm-boton" disabled={abriendoPuerta} aria-busy={abriendoPuerta || undefined} onClick={onAbrirPuerta}>
              {abriendoPuerta ? <Loader2 aria-hidden size={18} className="gm-girando" /> : <DoorOpen aria-hidden size={18} />}
              {r.puerta === 'fallo' ? 'Reintentar la puerta' : 'Abrir la puerta'}
            </button>
          </div>
        )}

        {errorDecision && <p role="alert" className="gm-resultado-linea" data-error>{errorDecision}</p>}
        {r.errorAsistencia && (
          <p className="gm-resultado-linea" data-error>No se ha podido registrar la asistencia: {r.errorAsistencia} Márcala en la lista.</p>
        )}
        {r.puerta === 'fallo' && <p className="gm-resultado-linea" data-error>La puerta no ha respondido. Ábrela a mano.</p>}
        {estados.map((t) => <p key={t} className="gm-resultado-estado">{t}</p>)}

        <div className="gm-resultado-pie">
          {r.asistenciaMarcada && r.reservaId && (
            <button type="button" className="gm-enlace" disabled={deshaciendo} onClick={onDeshacer}>
              {deshaciendo ? 'Quitando…' : 'Deshacer asistencia'}
            </button>
          )}
          <button type="button" className={r.acciones.length || r.candidatas.length ? 'gm-boton-secundario' : 'gm-boton'} onClick={onOtra}>
            Escanear otra
          </button>
        </div>
      </div>
    </section>
  );
}
