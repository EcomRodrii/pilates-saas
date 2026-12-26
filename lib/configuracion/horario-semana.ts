// El horario de apertura día a día, en un formulario: lo usan «Horario» de Configuración y la Configuración de Tentare Manager.
//
// Convención de estos formularios: 0 = lunes … 6 = domingo (como vista-semana.tsx y lib/calendario-columnas.ts).
// `DiaHorario.diaSemana` de la base usa EXTRACT(DOW), 0 = domingo … 6 = sábado: la conversión vive solo aquí.
//
// Puro y con imports relativos: horario-semana.test.ts.
import type { DiaHorario } from '../types.ts';

export const NOMBRES_DIA = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const DIAS_SEMANA = [0, 1, 2, 3, 4, 5, 6];

const diaSemanaALocal = (d: number) => (d + 6) % 7;
const localADiaSemana = (l: number) => (l + 1) % 7;

export interface FilaHorario {
  abierto: boolean;
  horaApertura: string; // 'HH:MM', para <input type="time">
  horaCierre: string;
}

/** Un día por clave ('0' = lunes): así lo compara y lo sincroniza formulario-sincronizado.ts. */
export type FormHorario = Record<string, FilaHorario>;

const FILA_DEFAULT: FilaHorario = { abierto: true, horaApertura: '08:00', horaCierre: '22:00' };

const aHHMM = (t: string | null) => (t ? t.slice(0, 5) : FILA_DEFAULT.horaApertura);

export function horarioAForm(horario: readonly DiaHorario[] | undefined): FormHorario {
  const porLocal = new Map(horario?.map(h => [diaSemanaALocal(h.diaSemana), h]));
  return Object.fromEntries(DIAS_SEMANA.map(local => {
    const h = porLocal.get(local);
    const fila = !h ? { ...FILA_DEFAULT }
      : h.abierto ? { abierto: true, horaApertura: aHHMM(h.horaApertura), horaCierre: aHHMM(h.horaCierre) }
      : { abierto: false, horaApertura: FILA_DEFAULT.horaApertura, horaCierre: FILA_DEFAULT.horaCierre };
    return [String(local), fila];
  }));
}

/** Las siete filas, como las guarda `studio_horario`. */
export function formAHorario(form: FormHorario): DiaHorario[] {
  return DIAS_SEMANA.map(local => {
    const f = form[String(local)];
    return {
      diaSemana: localADiaSemana(local),
      abierto: f.abierto,
      horaApertura: f.abierto ? `${f.horaApertura}:00` : null,
      horaCierre: f.abierto ? `${f.horaCierre}:00` : null,
    };
  });
}

function minutos(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Por qué no se puede guardar todavía, o `null`. */
export function falloDelHorario(form: FormHorario): string | null {
  const malo = DIAS_SEMANA.find(l => {
    const f = form[String(l)];
    return f.abierto && (!f.horaApertura || !f.horaCierre || minutos(f.horaApertura) >= minutos(f.horaCierre));
  });
  return malo === undefined ? null : `${NOMBRES_DIA[malo]}: la hora de cierre tiene que ser posterior a la de apertura.`;
}

/** El mismo horario que un día, en otros. */
export function copiarDia(form: FormHorario, desde: number, a: readonly number[]): FormHorario {
  return { ...form, ...Object.fromEntries(a.map(l => [String(l), { ...form[String(desde)] }])) };
}
