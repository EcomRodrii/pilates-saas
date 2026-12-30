'use client';

// Cabecera de la lista de clases (composición de Momence): «Clases» con Semana/Mes, los días en texto con un punto
// si hay clase, y los filtros. Los estilos van en `tarjeta-clase-lista.css`, que la página y el widget ya cargan.

import { CalendarDays, ChevronLeft, ChevronRight, List } from 'lucide-react';
import { addDays, diasSemana, localDayKey } from '@/lib/reserva-calendario-logic';
import type { ChipDeActividad } from '../reservar/filtro-actividad';

const DOW = ['LUN.', 'MAR.', 'MIÉ.', 'JUE.', 'VIE.', 'SÁB.', 'DOM.'];
const TODAS = '__todas';

export type ModoLista = 'semana' | 'mes';

function Selector({ nombre, titulo, chips }: { nombre: string; titulo: string; chips: readonly ChipDeActividad[] }) {
  const opciones = chips.filter(c => c.id !== TODAS);
  if (opciones.length < 2) return null;
  const activa = opciones.find(c => c.activo);
  return (
    <select aria-label={nombre} value={activa?.id ?? TODAS}
      // «Todas» apaga la puesta (su chip alterna): no toca el otro filtro.
      onChange={e => (e.target.value === TODAS ? activa : opciones.find(c => c.id === e.target.value))?.onClick()}>
      <option value={TODAS}>{titulo}</option>
      {opciones.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
    </select>
  );
}

export function CabeceraLista({ modo, onModo, todo, onTodo, ancla, onAncla, seleccionado, onSeleccionar, hoy, conteos, chips }: {
  modo: ModoLista;
  onModo: (m: ModoLista) => void;
  /** «Mostrar todo»: la semana entera en vez del día marcado. */
  todo: boolean;
  onTodo: (v: boolean) => void;
  /** Cualquier día de la semana (o del mes) que se está viendo. */
  ancla: Date;
  onAncla: (d: Date) => void;
  seleccionado: string;
  onSeleccionar: (dia: string) => void;
  /** Hoy en la hora del estudio. */
  hoy: Date;
  conteos: ReadonlyMap<string, number>;
  chips: readonly (ChipDeActividad & { grupo?: 'tipo' | 'instructora' })[];
}) {
  const hoyKey = localDayKey(hoy);
  const semana = diasSemana(ancla);
  const primeroDelMes = new Date(ancla.getFullYear(), ancla.getMonth(), 1);
  const enMes = modo === 'mes';
  const sinAnterior = enMes
    ? primeroDelMes <= new Date(hoy.getFullYear(), hoy.getMonth(), 1)
    : localDayKey(semana[0]) <= hoyKey;

  function mover(dir: -1 | 1) {
    const destino = enMes
      ? new Date(ancla.getFullYear(), ancla.getMonth() + dir, 1)
      : diasSemana(addDays(ancla, dir * 7))[0];
    const elegido = localDayKey(destino) < hoyKey ? hoy : destino;
    onAncla(elegido);
    onSeleccionar(localDayKey(elegido));
  }

  const dia = (d: Date, etiqueta: string | null) => {
    const key = localDayKey(d);
    const n = conteos.get(key) ?? 0;
    return (
      <button key={key} type="button" role="tab" className="lista-dia" aria-selected={!todo && key === seleccionado}
        disabled={key < hoyKey}
        aria-label={`${d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}, ${n} ${n === 1 ? 'clase' : 'clases'}`}
        onClick={() => { onTodo(false); onSeleccionar(key); onAncla(d); }}>
        {etiqueta && <i>{etiqueta}</i>}
        <u>{d.getDate()}</u>
        <em aria-hidden>{n > 0 ? (n > 1 ? '••' : '•') : ''}</em>
      </button>
    );
  };

  const huecos = (primeroDelMes.getDay() + 6) % 7;
  const diasDelMes = new Date(ancla.getFullYear(), ancla.getMonth() + 1, 0).getDate();
  const deTipo = chips.filter(c => c.grupo !== 'instructora');
  const deInstructora = chips.filter(c => c.grupo === 'instructora').map(c => ({ ...c, label: c.label.replace(/^Con /, '') }));

  return (
    <div className="lista-cabecera">
      <div className="lista-titulo">
        <span>Clases</span>
        <div role="group" aria-label="Ver el horario como">
          {([['semana', 'Semana', List], ['mes', 'Mes', CalendarDays]] as const).map(([id, texto, Icono]) => (
            <button key={id} type="button" aria-pressed={modo === id} onClick={() => onModo(id)}>
              <Icono size={15} aria-hidden />{texto}
            </button>
          ))}
        </div>
      </div>

      {enMes && <p className="lista-mes">{ancla.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}</p>}
      <div className="lista-dias">
        <button type="button" className="lista-flecha" disabled={sinAnterior} onClick={() => mover(-1)} aria-label={enMes ? 'Mes anterior' : 'Semana anterior'}>
          <ChevronLeft size={16} aria-hidden />
        </button>
        <div role="tablist" aria-label="Elegir día" className={enMes ? 'es-mes' : undefined}>
          {enMes ? (
            <>
              {DOW.map(d => <span key={d} aria-hidden className="lista-dow">{d}</span>)}
              {Array.from({ length: huecos }, (_, i) => <span key={`h${i}`} aria-hidden />)}
              {Array.from({ length: diasDelMes }, (_, i) => dia(addDays(primeroDelMes, i), null))}
            </>
          ) : semana.map((d, i) => dia(d, DOW[i]))}
        </div>
        <button type="button" className="lista-flecha" onClick={() => mover(1)} aria-label={enMes ? 'Mes siguiente' : 'Semana siguiente'}>
          <ChevronRight size={16} aria-hidden />
        </button>
      </div>

      <div className="lista-filtros">
        <button type="button" aria-pressed={todo} onClick={() => onTodo(true)}>Mostrar todo</button>
        <button type="button" aria-pressed={!todo && seleccionado === hoyKey}
          onClick={() => { onTodo(false); onAncla(hoy); onSeleccionar(hoyKey); }}>Hoy</button>
        <Selector nombre="Filtrar por instructor" titulo="Instructores" chips={deInstructora} />
        <Selector nombre="Filtrar por actividad" titulo="Actividades" chips={deTipo} />
      </div>
    </div>
  );
}
