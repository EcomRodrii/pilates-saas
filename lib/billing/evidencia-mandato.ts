// Evidencia del mandato SEPA: vale solo para la versión de los datos a la que se ligó (IBAN, referencia y fecha de
// firma). La ligadura la hace la BD (trigger mandatos_sepa_ligar_evidencia); esto solo la lee. Puro.
export interface FilaEvidencia {
  evidencia_tipo: string | null;
  datos_version: number | null;
  evidencia_datos_version: number | null;
}

export function evidenciaVigente(m: FilaEvidencia): boolean {
  return m.evidencia_tipo != null && m.evidencia_datos_version != null && m.evidencia_datos_version === m.datos_version;
}

/**
 * Mandatos vigentes que NO tienen evidencia vigente cuando el estudio ha optado por exigirla. Si no la exige, nunca
 * hay ninguno. Todo o nada: con uno solo en esta lista, la remesa no se genera (callar un mandato diría «sin domiciliar»).
 */
export function mandatosSinEvidencia<T extends FilaEvidencia>(filas: readonly T[], exigeEvidencia: boolean): T[] {
  return exigeEvidencia ? filas.filter(m => !evidenciaVigente(m)) : [];
}
