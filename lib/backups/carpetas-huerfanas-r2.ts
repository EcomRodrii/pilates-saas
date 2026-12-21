// Carpetas de copias en R2 cuyo estudio ya no existe. Función pura: no toca R2
// ni la base de datos. La usa scripts/limpiar-copias-huerfanas-r2.ts.
//
// Por qué existe: las copias de `backups/<estudio>/` se borran con la poda
// (por número) y con la purga de bajas (`avanzar-ciclo-estudios-vencidos.ts`).
// Un estudio que se elimina por otra vía (a mano, pruebas) deja su carpeta en
// R2 sin fila ni dueño, y el art. 28.3.g RGPD exige suprimir esas copias.
import { fechaDeClaveBackup } from './conciliacion-r2.ts';

const PREFIJO = 'backups/';

export interface CarpetaHuerfana {
  /** Id del estudio, tal como aparece en la clave (`backups/<id>/…`). */
  estudio: string;
  /** Prefijo a borrar, con barra final. */
  prefijo: string;
  objetos: number;
  /** Copia más antigua / más reciente (ISO), del identificador `bak-<ms>-…`. */
  masAntigua: string | null;
  masReciente: string | null;
  /** Claves exactas de la carpeta (ordenadas): lo que se revisa y lo que se borra. */
  claves: string[];
}

export interface PlanLimpieza {
  huerfanas: CarpetaHuerfana[];
  /** Carpetas cuyo estudio existe: no se tocan. */
  conservadas: number;
  /** Objetos bajo `backups/` que no tienen forma `backups/<id>/<fichero>`: no se tocan. */
  claveRara: number;
  /** Carpetas huérfanas que el operador pidió excluir. */
  excluidas: string[];
}

export function planLimpiezaHuerfanas(
  clavesR2: readonly string[],
  idsEstudiosVivos: readonly string[],
  excluir: readonly string[] = [],
): PlanLimpieza {
  if (idsEstudiosVivos.length === 0) throw new Error('Lista de estudios vacía: no se puede decidir qué carpetas sobran');
  const vivos = new Set(idsEstudiosVivos);
  const fuera = new Set(excluir);
  const porEstudio = new Map<string, string[]>();
  let claveRara = 0;
  for (const k of clavesR2) {
    if (!k.startsWith(PREFIJO)) continue;
    const partes = k.slice(PREFIJO.length).split('/');
    // backups/<id>/<fichero>: exactamente dos tramos, ambos no vacíos y sin «..».
    if (partes.length !== 2 || !partes[0] || !partes[1] || partes[0] === '.' || partes[0] === '..') { claveRara++; continue; }
    (porEstudio.get(partes[0]) ?? porEstudio.set(partes[0], []).get(partes[0])!).push(k);
  }
  const huerfanas: CarpetaHuerfana[] = [];
  const excluidas: string[] = [];
  let conservadas = 0;
  for (const [estudio, claves] of [...porEstudio].sort(([a], [b]) => a.localeCompare(b))) {
    if (vivos.has(estudio)) { conservadas++; continue; }
    if (fuera.has(estudio)) { excluidas.push(estudio); continue; }
    const fechas = claves.map(fechaDeClaveBackup).filter((f): f is string => f !== null).sort();
    huerfanas.push({
      estudio, prefijo: `${PREFIJO}${estudio}/`, objetos: claves.length,
      masAntigua: fechas[0] ?? null, masReciente: fechas[fechas.length - 1] ?? null,
      claves: [...claves].sort(),
    });
  }
  return { huerfanas, conservadas, claveRara, excluidas };
}
