// El código se puede publicar ANTES que la migración 20261217030000 (`tipos_clase.max_plazas_fijas`): el panel manda la columna
// vacía al crear o editar un tipo de clase, y PostgREST rechaza la escritura entera (PGRST204) si aún no existe.
// Solo en ese caso exacto, y solo si el tope va vacío, se repite sin la columna. Cualquier otro error —o un tope con número,
// que se perdería— se devuelve tal cual. Sin imports: corre en el navegador y bajo `node --test`.

interface ConError { error: { code?: string; message?: string } | null }

export async function sinTopeSiFaltaLaColumna<R extends ConError>(
  fila: Record<string, unknown>, escribir: (fila: Record<string, unknown>) => PromiseLike<R>,
): Promise<R> {
  const r = await escribir(fila);
  const falta = r.error?.code === 'PGRST204' && !!r.error.message?.includes("'max_plazas_fijas'");
  if (!falta || !('max_plazas_fijas' in fila) || fila.max_plazas_fijas != null) return r;
  const { max_plazas_fijas: _vacio, ...sinTope } = fila;
  return escribir(sinTope);
}
