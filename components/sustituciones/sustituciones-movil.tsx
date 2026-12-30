'use client';

// Sustituciones en el teléfono del piloto (30-dic-2026). Lo que se puede hacer y cuándo lo decide la página; aquí solo cambia la forma.

import { useState, type ReactNode } from 'react';
import { Ban, CalendarClock, CalendarOff, Check, CheckCircle2, Ellipsis, Hand, Plus, RefreshCw, Star, UserX, X } from 'lucide-react';
import {
  Aviso, Boton, BotonCabecera, Cabecera, Cifra, Cifras, Fila, Hoja, HojaAcciones, Mosaico, Pantalla, Renglon, Seccion, Sello, Tarjeta, Vacio, type Accion,
} from '@/components/movil/piezas';
import type { ResumenValoraciones, SustitucionPanel } from '@/lib/api-client';
import { encajeDe } from '@/lib/sustituciones/encaje';
import { motivoSinCandidatas } from '@/lib/sustituciones/preparacion';
import { valoracionMedia } from '@/lib/equipo-tarjetas.ts';

const TONO: Record<string, 'verde' | 'azul' | 'rosa' | 'amarillo' | undefined> = {
  buscando: 'amarillo', contactando: 'amarillo', pendiente_aprobacion: 'azul', agotada: 'rosa', sin_sustituta: 'rosa', confirmada: 'verde',
};
type Candidata = NonNullable<SustitucionPanel['ranking']>[number];
const dePila = (n: string) => n.split(' ')[0];

/** Cómo cubre Tentare las bajas: los cuatro modos, con su candado de plan. */
export function ModosMovil({ modos, modo, alElegir, children }: {
  modos: ReadonlyArray<{ id: string; texto: string; que: string; apagado: boolean }>; modo: string; alElegir: (id: string) => void; children?: ReactNode;
}) {
  return (
    <>
      <div role="radiogroup" aria-label="Modo de autonomía">
        {modos.map(m => (
          <button key={m.id} type="button" role="radio" aria-checked={m.id === modo} disabled={m.apagado} className="mv-accion" onClick={() => alElegir(m.id)}>
            <span><b>{m.texto}</b><small>{m.que}</small></span>{m.id === modo && <Check size={20} strokeWidth={2.4} aria-hidden />}
          </button>
        ))}
      </div>
      {children}
    </>
  );
}

export function SustitucionesMovil(p: {
  alMarcar: () => void; cargando: boolean; vacio: boolean;
  cifras: { abiertas: number; esperando: number; cubiertas: number; equipo: string };
  modo?: string; modos: ReactNode;
  error: string | null; alCerrarError: () => void;
  avisoEquipo: string | null; alPedir: () => void; alMarcarDisponibilidad: () => void;
  aviso: string | null;
  cubierta: { texto: ReactNode; semana: ReactNode; alCerrar: () => void } | null;
  children: ReactNode; dialogos: ReactNode;
}) {
  const [hoja, setHoja] = useState<'modo' | 'semana' | null>(null);
  const cerrar = () => setHoja(null);
  return (
    <Pantalla data-tour="sustituciones-vista">
      <Cabecera titulo="Sustituciones"><BotonCabecera etiqueta="Marcar una baja" Icono={Plus} onClick={p.alMarcar} /></Cabecera>
      {!p.cargando && !p.vacio && (
        <Cifras>
          <Cifra que="Bajas abiertas" cuanto={String(p.cifras.abiertas)} />
          <Cifra que="Esperando respuesta" cuanto={String(p.cifras.esperando)} />
          <Cifra que="Cubiertas" cuanto={String(p.cifras.cubiertas)} />
          <Cifra que="Con disponibilidad" cuanto={p.cifras.equipo} />
        </Cifras>
      )}
      <Tarjeta><Renglon texto="Cómo cubre Tentare las bajas" valor={p.modo} alPulsar={() => setHoja('modo')} /></Tarjeta>
      {p.error && <div role="alert"><Aviso tono="amarillo" alCerrar={p.alCerrarError}>{p.error}</Aviso></div>}
      {p.avisoEquipo && (
        <Aviso tono="amarillo">
          {p.avisoEquipo}
          <div className="mv-botones mv-hueco">
            <Boton tono="negro" onClick={p.alPedir}>Pedirles su disponibilidad</Boton>
            <Boton onClick={p.alMarcarDisponibilidad}>La marco yo</Boton>
          </div>
        </Aviso>
      )}
      {p.aviso && <Aviso>{p.aviso}</Aviso>}
      {p.cubierta && (
        <Aviso alCerrar={p.cubierta.alCerrar} accion={{ texto: 'Ver la semana', alPulsar: () => setHoja('semana') }}>
          <b>Horario actualizado automáticamente</b><br />{p.cubierta.texto}
        </Aviso>
      )}
      {p.cargando ? <p className="mv-nota" role="status">Cargando…</p> : p.vacio ? (
        <Vacio titulo="Ninguna baja ahora mismo" accion={<Boton tono="negro" onClick={p.alMarcar}>Marcar una baja</Boton>}>
          Cuando un instructor no pueda dar una clase, márcala aquí y te proponemos a quién avisar, según quién está libre, conoce la clase y cuántas horas lleva.
        </Vacio>
      ) : p.children}
      <Hoja abierta={hoja === 'modo'} titulo="Cómo cubre las bajas" alCerrar={cerrar}>{p.modos}</Hoja>
      <Hoja abierta={hoja === 'semana'} titulo="La semana" alCerrar={cerrar} grande><div className="mv-adapta">{p.cubierta?.semana}</div></Hoja>
      {p.dialogos}
    </Pantalla>
  );
}

/** Una baja sin cubrir: la clase, quién falta, a quién proponemos y qué hacer. Lo secundario, en su hoja. */
export function BajaMovil({ s, clase, cuando, hora, estado, falta, sinDisponibilidad, valoraciones, foto, accionEnCurso, network, traza, on }: {
  s: SustitucionPanel; clase: string; cuando: string; hora: string; estado: string; falta: string; sinDisponibilidad: number;
  valoraciones: ResumenValoraciones; foto: (id: string, nombre: string) => ReactNode;
  accionEnCurso: string | null; network: ReactNode; traza: ReactNode;
  on: {
    avisar: (id: string) => void; confirmar: (id: string) => void; descartar: () => void; cancelar: () => void;
    volverABuscar: () => void; reprogramar: () => void; marcarDisponibilidad: () => void;
  };
}) {
  const [hoja, setHoja] = useState<'mas' | 'otras' | { ver: Candidata } | null>(null);
  const cerrar = () => setHoja(null);
  const ocupado = accionEnCurso !== null;
  const ranking = Array.isArray(s.ranking) ? s.ranking : [];
  const [hero, ...resto] = ranking;
  const agotada = s.estado === 'agotada';
  const solicitud = s.estado === 'pendiente_aprobacion';
  const contactada = s.estado === 'contactando';
  const buscar = accionEnCurso === 'volver-a-buscar' ? 'Buscando…' : 'Volver a buscar';
  const val = (id: string) => { const v = valoraciones[id]; return v && v.total > 0 ? <span key="v" className="mv-estrella"><Star size={13} fill="currentColor" aria-hidden /> {valoracionMedia(v.media)} ({v.total})</span> : null; };
  const probabilidad = (c: Candidata) => { const e = encajeDe(c); return e.probabilidad ? `${e.etiqueta}: ${e.probabilidad}` : null; };

  const acciones: Accion[] = [
    ...(hero && s.estado !== 'contactando' ? [{ texto: 'Volver a buscar', icono: RefreshCw, apagada: ocupado, alElegir: on.volverABuscar }] : []),
    ...(agotada || !hero ? [{ texto: 'Reprogramar la clase', icono: CalendarClock, apagada: ocupado, alElegir: on.reprogramar }] : []),
    { texto: 'Lo resuelvo por mi cuenta', icono: Hand, apagada: ocupado, alElegir: on.descartar },
    { texto: 'Cancelar clase', icono: CalendarOff, peligro: true, apagada: ocupado, alElegir: on.cancelar },
  ];

  const botones = (c: Candidata) => (
    <div className="mv-botones" data-par>
      <Boton tono="negro" disabled={ocupado} onClick={() => { cerrar(); on.avisar(c.instructor_id); }}>
        {accionEnCurso === 'avisar' ? 'Avisando…' : contactada && c === hero ? 'Volver a avisar' : `Avisar a ${dePila(c.nombre)}`}
      </Boton>
      <Boton disabled={ocupado} onClick={() => { cerrar(); on.confirmar(c.instructor_id); }}>{accionEnCurso === 'confirmar' ? 'Confirmando…' : 'Confirmar'}</Boton>
    </div>
  );

  return (
    <Tarjeta data-testid="baja-movil" etiqueta={`Baja de ${falta}: ${clase}`}>
      <div className="mv-baja">
        <span className="mv-lineas">
          <b className="mv-fuerte">{clase}</b><span className="mv-gris">{cuando}</span>
          <span>{s.origen === 'instructora' ? <><b>{falta}</b> ha avisado de que no puede</> : <>Falta <b>{falta}</b></>}{s.motivo ? `: ${s.motivo}` : ''}</span>
          <Sello tono={TONO[s.estado]}>{estado}</Sello>
        </span>
        <button type="button" className="mv-mas" aria-label={`Más acciones de la baja de ${falta}`} aria-haspopup="dialog" onClick={() => setHoja('mas')}><Ellipsis size={22} aria-hidden /></button>
      </div>

      {agotada && (
        <div className="mv-dentro">
          <p className="mv-lineas">Avisamos a todas las candidatas disponibles y ninguna confirmó. Avisa a alguien por tu cuenta, vuelve a intentarlo con una candidata de abajo, reprograma la clase o cancélala.</p>
          <div className="mv-botones mv-hueco" data-par>
            <Boton disabled={ocupado} onClick={on.volverABuscar}>{buscar}</Boton>
            <Boton disabled={ocupado} onClick={on.reprogramar}>Reprogramar</Boton>
          </div>
        </div>
      )}
      {agotada && network}

      {!hero ? (
        <div className="mv-dentro">
          <p className="mv-lineas">{motivoSinCandidatas(sinDisponibilidad)}</p>
          <div className="mv-botones mv-hueco">
            {sinDisponibilidad > 0 && <Boton disabled={ocupado} onClick={on.marcarDisponibilidad}>Marcar yo su disponibilidad</Boton>}
            {!agotada && <Boton tono="negro" disabled={ocupado} onClick={on.volverABuscar}>{buscar}</Boton>}
            {!agotada && <Boton disabled={ocupado} onClick={on.reprogramar}>Reprogramar a otro horario</Boton>}
            <Boton tono="rojo" disabled={ocupado} onClick={on.cancelar}>Cancelar clase y avisar a los clientes</Boton>
          </div>
        </div>
      ) : (
        <div className="mv-dentro">
          <Fila
            alPulsar={() => setHoja({ ver: hero })} aria-label={`Ver por qué ${hero.nombre}`} mosaico={foto(hero.instructor_id, hero.nombre)} titulo={hero.nombre}
            datos={[solicitud ? 'Nueva sustitución solicitada' : 'Sustituta ideal', val(hero.instructor_id), probabilidad(hero), (hero.motivos ?? []).join(' · ')]}
          />
          {solicitud ? (
            <>
              <div className="mv-botones" data-par>
                <Boton tono="negro" disabled={ocupado} onClick={() => on.avisar(hero.instructor_id)}>{accionEnCurso === 'avisar' ? 'Avisando…' : 'Aprobar'}</Boton>
                <Boton disabled={ocupado} onClick={on.descartar}>{accionEnCurso === 'descartar' ? 'Rechazando…' : 'Rechazar'}</Boton>
              </div>
              <p className="mv-nota">Al aprobar avisamos a {dePila(hero.nombre)}; cuando acepte, la clase se reasigna sola.</p>
            </>
          ) : botones(hero)}
          {contactada && <p className="mv-nota" style={{ marginTop: 10 }}>Avisada: esperando su respuesta</p>}
        </div>
      )}
      {resto.length > 0 && <Renglon texto="Otras opciones" valor={String(resto.length)} alPulsar={() => setHoja('otras')} />}
      {!agotada && network}
      {traza}

      <HojaAcciones abierta={hoja === 'mas'} titulo={`${clase} · ${cuando}`} alCerrar={cerrar} acciones={acciones} />
      <Hoja abierta={hoja === 'otras'} titulo="Otras opciones" alCerrar={cerrar} grande>
        {resto.map(c => (
          <Tarjeta key={c.instructor_id}>
            <div className="mv-dentro">
              <Fila mosaico={foto(c.instructor_id, c.nombre)} titulo={c.nombre} datos={[val(c.instructor_id), probabilidad(c), (c.motivos ?? []).join(' · ')]} />
              {botones(c)}
            </div>
          </Tarjeta>
        ))}
      </Hoja>
      <Hoja abierta={typeof hoja === 'object' && hoja !== null} titulo={hero?.nombre ?? ''} sub={`Instructor de ${clase}`} alCerrar={cerrar}>
        {hero && (() => {
          const e = encajeDe(hero);
          return (
            <>
              <Tarjeta>
                <div className="mv-dentro mv-encaje"><span>Encaje con esta clase</span><span className="mv-raya"><i style={{ width: `${e.barra}%` }} /></span></div>
                {e.probabilidad && <Renglon texto={e.etiqueta} nota={e.respaldo} valor={e.probabilidad} fuerte />}
                {valoraciones[hero.instructor_id] && <Renglon texto="Valoración" valor={val(hero.instructor_id)} />}
                <Renglon texto="Disponible" valor={`${hora} h`} />
                <Renglon texto={`Clases de ${clase}`} valor={hero.veces > 0 ? `${hero.veces} impartidas` : 'Primera vez'} />
              </Tarjeta>
              <p className="mv-nota">{(hero.motivos ?? []).join(' · ')}</p>
            </>
          );
        })()}
      </Hoja>
    </Tarjeta>
  );
}

export function HistorialMovil({ filas }: { filas: ReadonlyArray<{ id: string; estado: string; etiqueta: string; clase: string; cuando: string; cubre: string | null }> }) {
  if (filas.length === 0) return null;
  const Icono = (e: string) => (e === 'confirmada' ? <CheckCircle2 size={24} /> : e === 'cancelada' ? <X size={24} /> : e === 'sin_sustituta' ? <UserX size={24} /> : <Ban size={24} />);
  return (
    <>
      <Seccion titulo="Historial" n={filas.length} />
      <ul aria-label="Historial">
        {filas.map(f => <li key={f.id}><Fila mosaico={<Mosaico>{Icono(f.estado)}</Mosaico>} titulo={f.clase} datos={[f.cuando, f.cubre && `Cubre ${f.cubre}`]} derecha={<Sello tono={TONO[f.estado]}>{f.etiqueta}</Sello>} /></li>)}
      </ul>
    </>
  );
}
