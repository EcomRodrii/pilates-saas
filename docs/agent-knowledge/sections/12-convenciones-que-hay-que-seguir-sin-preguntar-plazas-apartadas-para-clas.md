<!-- content-sha256: e7225ee1dc8bde4dd19b05a19a35dffd313f51cae7f79a215b66cd7e1040b3b4; original lines: 209-215 -->
- **Plazas apartadas para ClassPass** (7-oct-2026, decisión del fundador; `docs/integraciones/classpass.md`): lo
  que el estudio cede a ClassPass, que vende a mano, no lo coge nadie desde Tentare hasta X horas antes de la clase
  (se pregunta al encenderla; sin respuesta, hasta que empieza). La regla vive UNA vez, en `plazas_apartadas()`
  (migr 20261007164222). ⚠️ Una función nueva que decida plaza suma las apartadas a las ocupadas antes de comparar
  con el aforo, y una pantalla nueva que enseñe plazas libres las resta (`plazasLibresParaReservar`): lo vigila
  `lib/plataformas/apartadas-contrato.test.ts`. Si no se pueden leer antes de cobrar, no se cobra. Las clases fijas
  no se tocan (derecho preaprobado) y recepción no usa una apartada: la cierra en ClassPass y la libera.
<!-- verified-notes -->
