# Clase fija con cuota repartida por actividad (I-016, capacidad)

Borrador. La migración y la prueba no se han ejecutado todavía.

- Se enciende por tarifa (`plaza_fija_con_reparto`), apagado por defecto.
- Cada fecha gasta de la bolsa de su actividad, por orden de fecha. Una cuota normal que cubra la clase paga antes.
- Sin saldo, la fecha no se crea: no ocupa aforo ni se anuncia; la vista previa la enseña como pendiente. Se reintenta cada noche.
- El aforo sigue mandando. Nunca se gasta un bono.
- Baja: no se crean fechas posteriores al último día (`cuota_cubre_plaza_fija`).

## Falta

1. Interfaz: interruptor en la tarifa, y `cuotaParaPlazaFija` / `tieneCuotaQueCubre` / vista previa (`planificarClaseFija`) que lo
   respeten y digan «pendiente de saldo». Va después de #3301 (mismos ficheros).
2. Candados: el materializador pide antes los de las clientas afectadas. Sin prueba de concurrencia todavía.
3. Baja pedida después de crear las fechas: `reservas_plaza_fija_sin_cuota` usa `cuota_cubre_plaza_fija`, así que las
   posteriores al último día se sueltan según la política del estudio (con «solo avisar» no se sueltan). Prueba escrita, sin
   ejecutar. Sin revisar: si la clase fija sigue contando para el tope de plazas fijas.
4. Lista de espera: sin prueba. Cancelar a tiempo y aforo lleno tienen prueba escrita, sin ejecutar.
5. Pruebas que faltan: dos clases fijas sobre la misma bolsa, cambio de mes, baja.
