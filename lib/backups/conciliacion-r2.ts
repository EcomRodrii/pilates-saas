// Compara los ficheros de copias que hay en R2 con las filas de la tabla
// `backups`. Una copia en R2 SIN fila es un huérfano: la poda borra el fichero
// «best effort» y después la fila, así que un fallo de borrado en R2 deja el
// fichero fuera de toda rotación. Función pura: no toca R2 ni la base de datos.

const PREFIJO = 'backups/';

export interface ResultadoConciliacion {
  totalEnR2: number;
  totalFilas: number;
  /** Ficheros bajo `backups/` sin fila que los referencie. */
  huerfanas: string[];
  /** Filas cuyo fichero no está en R2 (la copia no se podría restaurar). */
  filasSinFichero: string[];
  /** Objetos de R2 fuera de `backups/` (no son copias de seguridad). */
  otrosObjetos: number;
  /** Fecha (ISO) de la huérfana más antigua, sacada de su identificador `bak-<ms>-…`. */
  huerfanaMasAntigua: string | null;
}

/** Instante en que se hizo una copia, del identificador `bak-<ms>-<sufijo>`. */
export function fechaDeClaveBackup(clave: string): string | null {
  const m = clave.match(/\/bak-(\d{12,14})-[^/]*$/);
  if (!m) return null;
  const t = Number(m[1]);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

export function conciliarCopiasR2(clavesR2: readonly string[], clavesFilas: readonly string[]): ResultadoConciliacion {
  const filas = new Set(clavesFilas);
  const copias = clavesR2.filter(k => k.startsWith(PREFIJO));
  const enR2 = new Set(copias);
  const huerfanas = copias.filter(k => !filas.has(k)).sort();
  const fechas = huerfanas.map(fechaDeClaveBackup).filter((f): f is string => f !== null).sort();
  return {
    totalEnR2: copias.length,
    totalFilas: filas.size,
    huerfanas,
    filasSinFichero: [...filas].filter(k => !enR2.has(k)).sort(),
    otrosObjetos: clavesR2.length - copias.length,
    huerfanaMasAntigua: fechas[0] ?? null,
  };
}
