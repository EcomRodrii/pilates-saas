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
