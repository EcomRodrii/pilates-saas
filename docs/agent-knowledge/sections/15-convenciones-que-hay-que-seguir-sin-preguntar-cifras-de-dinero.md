<!-- content-sha256: 03826d92382014005779ba1aea9b06f5dbbff3ca3c79d6dd1e0feaba8476c191; original lines: 228-232 -->
- **Cifras de dinero**: un recibo se lee SIEMPRE con `lib/billing/situacion-recibo.ts`
  (mitad SQL: `recibo_importe_ingresado`), nunca con `estado === 'COBRADO'` a mano ni
  sumando `importe` en bruto. Lo ingresado es neto de `importe_devuelto`, cuenta en su mes
  de COBRO y `DEVUELTO` puede ser deuda (banco) o reembolso. Mapa de cada cifra y su
  fuente en `docs/cifras-financieras.md` (F0, 1-oct-2026: «las cifras no cuadran»).
<!-- verified-notes -->
