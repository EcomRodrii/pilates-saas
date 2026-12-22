<!-- content-sha256: 46b51202ba5ea8d2cf450940a52f63877bd7be63ac8579dfc779b6c8070d36ff; original lines: 101-115 -->
- **El «hoy» de un estudio es el de Madrid, nunca el de UTC** (8-oct-2026). El servidor y la base de datos corren en UTC:
  entre las 00:00 y las 02:00 de Madrid, `current_date` y `new Date().toISOString().slice(0, 10)` siguen en el día anterior.
  En TypeScript, `hoyEnEstudio()` (`lib/utils.ts`); en SQL, `public.hoy_estudio()`. Ya lo usan `crear_recuperacion` (una
  recuperación `FIN_MES` creada el día 1 a las 00:30 nacía caducada), toda la vigencia de bonos, cuotas, recuperaciones y plazas
  fijas (`evaluar_reserva`, `elegir_bono_consumible`, `socio_tiene_entitlement_activo`, `consumir_bono_interno`… y el `DEFAULT`
  de su `p_hoy`), los créditos de fidelidad (semana y mes empiezan a las 00:00 de Madrid, también al convertir a instante), el
  recibo de `/api/public/renovar-plan`, el vencimiento del recibo de penalización y los `hoyISO` por defecto de `bono-logic`,
  `suscripcion-estado`, `socio-resumen` y `cobro-permitido`. ⚠️ Una función de vigencia NUEVA no usa `current_date`: lo vigila
  `supabase/tests/hoy-de-madrid.test.ts` contra Postgres real (la única excepción, con su motivo, es el tope diario del piloto
  automático, un límite de IA). En TypeScript lo vigila `lib/hoy-de-madrid.test.ts`: un `new Date()`/`Date.now()` con
  `.toISOString().slice(0, 10)` solo vale en `CON_DIA_UTC_A_PROPOSITO`, con su motivo (un nombre de fichero, una ruta); para
  sumar días, `masDias()` sobre el día del estudio, nunca `Date.now() + N días`. ⚠️ No ve otras formas del mismo error
  (`ahora.toISOString().slice(0, 10)` sobre un `Date` recibido, `nowISO.slice(0, 10)`): esas se miran a mano. Una función que
  reciba «ahora» como instante saca el día con `hoyEnEstudio(new Date(…))`, como `validarCodigoCanjeable`.
  ⚠️ Convertir un día a instante con `::timestamptz` cae en UTC: usa `::timestamp at time zone 'Europe/Madrid'`.
<!-- verified-notes -->
