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
  servidor: { importadas: number; duplicadas: number; filasDuplicadas?: readonly number[]; errores: readonly ProblemaImportacion[] },
): { frase: string; problemas: ProblemaImportacion[] } {
  const enviadas = revisadas.filter((f) => f.estado === 'ok');
  const conError = revisadas.filter((f) => f.estado === 'error');
  // Una fila que no ha entrado no ha perdido ninguna fecha. Las que entran son las que el servidor ni
  // rechaza ni omite, y las inserta en orden: si se paró a medias, entraron las primeras. Si no dice
  // CUÁLES omitió, no se sabe de quién hablar y de las fechas no se afirma nada.
  const repetidas = servidor.filasDuplicadas ?? [];
  const fuera = new Set([...servidor.errores.map((e) => e.fila), ...repetidas]);
  const importadas = repetidas.length === servidor.duplicadas
    ? enviadas.filter((_, i) => !fuera.has(i + 1)).slice(0, servidor.importadas)
    : [];
  const conFechaPerdida = importadas.filter((f) => f.fechasDescartadas?.length);

  // El servidor numera lo que recibió; en pantalla se dice la fila del archivo.
  const delServidor = servidor.errores.map((e) => ({ ...e, fila: enviadas[e.fila - 1]?.fila ?? e.fila }));
  // Primero los errores, que es lo que hay que arreglar: la lista se corta en pantalla. Al final, las
  // repetidas, que al volver a subir un archivo pueden ser casi todas.
  const noImportadas = [
    ...conError.map((f) => ({ fila: f.fila, email: f.datos.email, motivo: f.motivo ?? 'Error' })),
    ...delServidor,
  ].sort((a, b) => a.fila - b.fila);
  const problemas = [
    ...noImportadas,
    ...conFechaPerdida.flatMap((f) => (f.fechasDescartadas ?? []).map((d) => ({
      fila: f.fila, email: f.datos.email, motivo: motivoFechaDescartada(d),
    }))),
    ...[
      ...revisadas.filter((f) => f.estado === 'duplicada').map((f) => ({ f, motivo: f.motivo ?? 'Repetido' })),
      ...repetidas.flatMap((n) => (enviadas[n - 1] ? [{ f: enviadas[n - 1], motivo: 'Ya existe en tu lista de clientes' }] : [])),
    ].map(({ f, motivo }) => ({ fila: f.fila, email: f.datos.email, motivo: `${motivo}: no se importa` }))
      .sort((a, b) => a.fila - b.fila),
  ];

  const omitidas = servidor.duplicadas + revisadas.filter((f) => f.estado === 'duplicada').length;
  const errores = noImportadas.length;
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
