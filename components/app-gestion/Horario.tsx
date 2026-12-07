'use client';

// El horario desde el móvil. Nada de lógica propia: crear, cambiar y cancelar son las
// funciones del panel (avisos, devolución de bonos y permisos incluidos).
import { useState } from 'react';
import Link from 'next/link';
import { useStudio } from '@/lib/studio-context';
import { avisarCambioClaseServidor } from '@/lib/api-client';
import { sesionYaEmpezada } from '@/lib/calendario-estado';
import { diaEnEstudio } from '@/lib/calendario-hora-estudio';
import { cuandoEstudio, fechaLargaEstudio, horaEstudio, hoyEnEstudio, instanteEnEstudio, masDias } from '@/lib/utils';
import type { Sesion } from '@/lib/types';
import { Cabecera } from './piezas';

const dia = (iso: string) => new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));

export function Horario({ fecha, onFecha }: { fecha: string | null; onFecha: (f: string) => void }) {
  const { sesiones, tiposClase, instructores, reservas } = useStudio();
  const hoy = hoyEnEstudio();
  const elegida = fecha ?? hoy;
  const delDia = sesiones.filter((s) => diaEnEstudio(s.inicio) === elegida).sort((a, b) => a.inicio.localeCompare(b.inicio));
  const apuntadas = (id: string) => reservas.filter((r) => r.sesionId === id && (r.estado === 'CONFIRMADA' || r.estado === 'ASISTIDA')).length;

  return (
    <main className="dsc-hoja">
      <Cabecera titulo="Horario" volver="/app/gestion" />
      <div className="ges-dias">
        {Array.from({ length: 28 }, (_, i) => masDias(hoy, i)).map((f) => (
          <button key={f} type="button" aria-pressed={f === elegida} onClick={() => onFecha(f)}>{dia(f)}</button>
        ))}
      </div>
      <ul className="ges-lista">
        {delDia.map((s) => (
          <li key={s.id}>
            <Link className={`ges-fila${s.cancelada ? ' ges-cancelada' : ''}`} href={`/app/gestion?v=clase&id=${s.id}`}>
              <span className="ges-hora">{horaEstudio(s.inicio)}</span>
              <span>
                <b>{tiposClase.find((t) => t.id === s.tipoClaseId)?.nombre ?? 'Clase'}</b>
                <span>{instructores.find((x) => x.id === s.instructorId)?.nombre ?? 'Sin instructora'} · {s.cancelada ? 'Cancelada' : `${apuntadas(s.id)} de ${s.aforoMaximo}`}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {!delDia.length && <p className="dsc-sub">No hay clases este día.</p>}
      <Link className="dsc-btn" href={`/app/gestion?v=nueva&fecha=${elegida}`}>Añadir clase</Link>
    </main>
  );
}

export function FormularioClase({ sesionId, fechaInicial }: { sesionId: string | null; fechaInicial: string | null }) {
  const { sesiones, tiposClase, instructores, salas, reservas, addSesion, addSesionesSerie, updateSesion, cancelarSesionesConAviso } = useStudio();
  const sesion = sesionId ? sesiones.find((s) => s.id === sesionId) ?? null : null;
  const activas = instructores.filter((i) => i.activo !== false);
  const [f, setF] = useState(() => ({
    tipo: sesion?.tipoClaseId ?? tiposClase[0]?.id ?? '',
    instructora: sesion?.instructorId ?? activas[0]?.id ?? '',
    sala: sesion?.salaId ?? salas[0]?.id ?? '',
    fecha: sesion ? diaEnEstudio(sesion.inicio) : fechaInicial ?? hoyEnEstudio(),
    hora: sesion ? horaEstudio(sesion.inicio) : '10:00',
    plazas: String(sesion?.aforoMaximo ?? salas[0]?.capacidad ?? 8),
    semanas: '1',
  }));
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [hecho, setHecho] = useState('');
  const [confirmando, setConfirmando] = useState<'guardar' | 'cancelar' | null>(null);

  const apuntadas = sesion ? reservas.filter((r) => r.sesionId === sesion.id && (r.estado === 'CONFIRMADA' || r.estado === 'ASISTIDA')).length : 0;
  const cerrada = !!sesion && (sesion.cancelada || sesionYaEmpezada(sesion.inicio));
  const poner = (k: keyof typeof f) => (e: { target: { value: string } }) => { setF((v) => ({ ...v, [k]: e.target.value })); setConfirmando(null); setHecho(''); };

  const campos = (fecha: string): Omit<Sesion, 'id' | 'studioId' | 'serieId'> | null => {
    const inicio = instanteEnEstudio(fecha, f.hora);
    const duracion = tiposClase.find((t) => t.id === f.tipo)?.duracionMinutos ?? 60;
    if (!inicio) return null;
    return {
      tipoClaseId: f.tipo, salaId: f.sala, instructorId: f.instructora, inicio,
      fin: new Date(new Date(inicio).getTime() + duracion * 60_000).toISOString(),
      aforoMaximo: Number(f.plazas), cancelada: false, notas: null, precioPuntual: null,
    };
  };

  const guardar = async () => {
    setError(''); setHecho('');
    const base = campos(f.fecha);
    if (!f.tipo || !f.sala || !f.instructora) { setError('Elige clase, instructora y sala.'); return; }
    if (!base) { setError('Revisa el día y la hora.'); return; }
    if (!Number.isInteger(base.aforoMaximo) || base.aforoMaximo < 1) { setError('Las plazas tienen que ser 1 o más.'); return; }
    if (sesionYaEmpezada(base.inicio)) { setError('Esa hora ya ha pasado.'); return; }
    if (base.aforoMaximo < apuntadas) { setError(`Ya hay ${apuntadas} personas apuntadas.`); return; }

    if (!sesion) {
      setOcupado(true);
      const n = Number(f.semanas);
      const res = n > 1
        ? await addSesionesSerie(Array.from({ length: n }, (_, i) => campos(masDias(f.fecha, 7 * i))!))
        : await addSesion(base);
      setOcupado(false);
      if (!res.ok) { setError(res.error); return; }
      setHecho(n > 1 ? `Creadas ${n} clases, una por semana.` : 'Clase creada.');
      return;
    }

    const cambioHora = new Date(base.inicio).getTime() !== new Date(sesion.inicio).getTime();
    const cambioSala = base.salaId !== sesion.salaId;
    const cambioInstructora = base.instructorId !== sesion.instructorId;
    const avisa = apuntadas > 0 && (cambioHora || cambioSala || cambioInstructora);
    if (avisa && confirmando !== 'guardar') { setConfirmando('guardar'); return; }
    setOcupado(true);
    const res = await updateSesion(sesion.id, {
      tipoClaseId: base.tipoClaseId, salaId: base.salaId, instructorId: base.instructorId,
      inicio: base.inicio, fin: base.fin, aforoMaximo: base.aforoMaximo,
    });
    if (!res.ok) { setOcupado(false); setError(res.error); return; }
    let texto = 'Guardado.';
    if (avisa) {
      const nombreDe = (id: string) => instructores.find((i) => i.id === id)?.nombre ?? '';
      const r = await avisarCambioClaseServidor(sesion.id, {
        clase: tiposClase.find((t) => t.id === base.tipoClaseId)?.nombre ?? 'Clase',
        cuando: cuandoEstudio(base.inicio), sala: salas.find((s) => s.id === base.salaId)?.nombre ?? '',
        instructora: cambioInstructora ? nombreDe(base.instructorId) : '', instructorActual: nombreDe(base.instructorId),
        fecha: fechaLargaEstudio(base.inicio), hora: horaEstudio(base.inicio), instructorAnterior: nombreDe(sesion.instructorId),
        cambioHora, cambioSala,
      });
      texto = r ? 'Guardado y avisadas las personas apuntadas.' : 'Guardado, pero no se ha podido avisar. Avísalas tú.';
    }
    setOcupado(false); setConfirmando(null); setHecho(texto);
  };

  const cancelar = async () => {
    if (!sesion) return;
    if (confirmando !== 'cancelar') { setConfirmando('cancelar'); return; }
    setOcupado(true); setError('');
    const res = await cancelarSesionesConAviso([sesion]);
    setOcupado(false); setConfirmando(null);
    if (!res.ok) { setError(res.error); return; }
    setHecho([`Clase cancelada.`, res.avisoBono, res.sinAvisar ? `${res.sinAvisar} sin avisar: escríbeles tú.` : ''].filter(Boolean).join(' '));
  };

  const volver = `/app/gestion?v=horario&fecha=${f.fecha}`;
  if (sesionId && !sesion) return <main className="dsc-hoja"><Cabecera titulo="Clase" volver="/app/gestion?v=horario" /><p className="dsc-sub">Esa clase ya no está.</p></main>;
  if (!tiposClase.length || !salas.length || !activas.length) {
    return (
      <main className="dsc-hoja">
        <Cabecera titulo="Añadir clase" volver={volver} />
        <p className="dsc-sub">Para crear clases necesitas al menos un tipo de clase, una sala y una instructora.</p>
      </main>
    );
  }

  return (
    <main className="dsc-hoja">
      <Cabecera titulo={sesion ? 'Clase' : 'Añadir clase'} volver={volver} />
      {cerrada && <p className="dsc-sub">{sesion!.cancelada ? 'Está cancelada.' : 'Ya ha empezado: no se puede cambiar.'}</p>}
      <form className="ges-form" onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
        <fieldset disabled={cerrada || ocupado} className="ges-form" style={{ border: 0, padding: 0, margin: 0 }}>
          <label>Clase<select value={f.tipo} onChange={poner('tipo')}>{tiposClase.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select></label>
          <div className="ges-dos">
            <label>Día<input type="date" value={f.fecha} min={hoyEnEstudio()} onChange={poner('fecha')} /></label>
            <label>Hora<input type="time" value={f.hora} onChange={poner('hora')} /></label>
          </div>
          <label>Instructora<select value={f.instructora} onChange={poner('instructora')}>{activas.map((i) => <option key={i.id} value={i.id}>{i.nombre}</option>)}</select></label>
          <div className="ges-dos">
            <label>Sala<select value={f.sala} onChange={poner('sala')}>{salas.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
            <label>Plazas<input type="number" inputMode="numeric" min={1} value={f.plazas} onChange={poner('plazas')} /></label>
          </div>
          {!sesion && (
            <label>Repetir
              <select value={f.semanas} onChange={poner('semanas')}>
                <option value="1">Solo ese día</option>
                {[4, 8, 12].map((n) => <option key={n} value={n}>Cada semana, {n} semanas</option>)}
              </select>
            </label>
          )}
        </fieldset>
        {confirmando === 'guardar' && <p className="ges-aviso" role="status">Hay {apuntadas} {apuntadas === 1 ? 'persona apuntada' : 'personas apuntadas'}. Se les avisará del cambio.</p>}
        {error && <p className="ges-error" role="alert">{error}</p>}
        {hecho && <p className="ges-ok" role="status">{hecho}</p>}
        {!cerrada && !(hecho && !sesion) && (
          <button type="submit" className="dsc-btn" disabled={ocupado}>
            {ocupado ? 'Un momento…' : !sesion ? 'Crear' : confirmando === 'guardar' ? 'Guardar y avisar' : 'Guardar cambios'}
          </button>
        )}
        {hecho && !sesion && <Link className="dsc-btn" href={volver}>Ver el horario</Link>}
        {sesion && !cerrada && (
          <>
            {confirmando === 'cancelar' && (
              <p className="ges-aviso" role="status">
                Se cancela esta clase{apuntadas ? ` y se avisa a ${apuntadas} ${apuntadas === 1 ? 'persona' : 'personas'}` : ''}. No se puede deshacer.
              </p>
            )}
            <button type="button" className="dsc-btn ges-peligro" disabled={ocupado} onClick={() => void cancelar()}>
              {confirmando === 'cancelar' ? 'Sí, cancelar la clase' : 'Cancelar clase'}
            </button>
          </>
        )}
      </form>
    </main>
  );
}
