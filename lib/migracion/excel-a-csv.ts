/**
 * Un Excel de «Traer mis datos», en CSV: uno por cada hoja con datos. SheetJS entra bajo demanda, para no
 * cargarlo con la página.
 *
 * ⚠️ `dateNF`: las celdas con la fecha corta de Excel salían como «2/10/26» (mes/día/año), que no se distingue
 * de un 2 de octubre: un bono caducado el 10 de febrero podía entrar vigente. En ISO no hay nada que adivinar.
 */
export async function excelACsv(nombre: string, datos: ArrayBuffer): Promise<{ nombre: string; contenido: string }[]> {
  const XLSX = await import('xlsx');
  const libro = XLSX.read(datos, { type: 'array', dateNF: 'yyyy-mm-dd' });
  const salida: { nombre: string; contenido: string }[] = [];
  for (const hoja of libro.SheetNames) {
    const contenido = XLSX.utils.sheet_to_csv(libro.Sheets[hoja]);
    if (contenido.trim().split('\n').length >= 2) {
      salida.push({ nombre: libro.SheetNames.length > 1 ? `${nombre} · ${hoja}` : nombre, contenido });
    }
  }
  return salida;
}
