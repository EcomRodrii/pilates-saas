// Qué se le dice a la persona al terminar de importar clientes.
//
// La pantalla solo manda al servidor las filas buenas, así que el servidor no
// sabe nada de lo que se quedó fuera en la revisión ni de las fechas que no se
// pudieron leer. Contando solo su respuesta, un archivo con tres filas
// descartadas y un 31/02 acababa en «Todo limpio.».
import type { FechaDescartada, FilaValidada } from './csv.ts';

export interface ProblemaImportacion { fila: number; email: string; motivo: string }

const NOMBRE_FECHA: Record<FechaDescartada['campo'], string> = {
  fecha_alta: 'fecha de alta',
  fecha_nacimiento: 'fecha de nacimiento',
};

/** Sin fecha de alta, la ficha queda con la del día en que se importa (`/api/socios/import`). */
export function motivoFechaDescartada(f: FechaDescartada): string {
  return `La ${NOMBRE_FECHA[f.campo]} «${f.valor}» no es válida: `
    + (f.campo === 'fecha_alta' ? 'se pone la del día de la importación' : 'no se importa');
}

export function resumirImportacion(
  revisadas: readonly FilaValidada[],
  servidor: { duplicadas: number; errores: readonly ProblemaImportacion[] },
): { frase: string; problemas: ProblemaImportacion[] } {
  const enviadas = revisadas.filter((f) => f.estado === 'ok');
  const conError = revisadas.filter((f) => f.estado === 'error');
  const conFechaPerdida = enviadas.filter((f) => f.fechasDescartadas?.length);

  // El servidor numera lo que recibió; en pantalla se dice la fila del archivo.
  const delServidor = servidor.errores.map((e) => ({ ...e, fila: enviadas[e.fila - 1]?.fila ?? e.fila }));
  const problemas = [
    ...conError.map((f) => ({ fila: f.fila, email: f.datos.email, motivo: f.motivo ?? 'Error' })),
    ...delServidor,
    ...conFechaPerdida.flatMap((f) => (f.fechasDescartadas ?? []).map((d) => ({
      fila: f.fila, email: f.datos.email, motivo: motivoFechaDescartada(d),
    }))),
  ].sort((a, b) => a.fila - b.fila);

  const omitidas = servidor.duplicadas + revisadas.filter((f) => f.estado === 'duplicada').length;
  const errores = conError.length + delServidor.length;
  const fechas = conFechaPerdida.length;
  const frases = [
    omitidas > 0 && (omitidas === 1
      ? '1 omitido por estar repetido o ya en tu lista.'
      : `${omitidas} omitidos por estar repetidos o ya en tu lista.`),
    errores > 0 && `${errores} sin importar por errores.`,
    fechas > 0 && `${fechas} con una fecha que no es válida.`,
  ].filter(Boolean);
  return { frase: frases.join(' ') || 'Todo limpio.', problemas };
}
