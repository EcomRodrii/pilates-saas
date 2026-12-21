# Backups: verificación de retención, restauración y eliminación efectiva

Estado: procedimiento propuesto. Nada de esto se ha ejecutado contra producción; la retención real de las copias **no está verificada**. La política interna es «máximo 90 días» (decisión pendiente de comprobación técnica y jurídica).

## 1. Retención (comprobar, no suponer)
- En el panel del proveedor de base de datos: plan, ventana de copias diarias y PITR configurados. Anotar capturas/fecha en el archivo jurídico (no en el repositorio).
- Comprobar que ninguna copia manual, exportación o volcado local excede 90 días; inventariarlas.
- Resultado esperado: la copia más antigua recuperable tiene ≤ 90 días. Si el plan ofrece más, ajustar o documentar la excepción.

## 2. Restauración (ensayo trimestral, en proyecto desechable)
1. Restaurar la copia más reciente en un proyecto nuevo, nunca sobre producción.
2. Comprobar: recuento de tablas clave, migraciones aplicadas, RLS activo (`pg_class.relrowsecurity`), política restrictiva `exige_doble_factor`.
3. Con la clave vigente y la anterior custodiada, comprobar que `scripts/recifrar-ibans.ts --verificar` descifra todas las filas (solo mide; no escribe).
4. Registrar fecha, copia usada, tiempo de restauración y resultado. Eliminar el proyecto de ensayo.
5. Solo entonces atestiguar `--copias-verificadas=<ref>` para permitir retirar una clave anterior.

## 3. Eliminación efectiva
- Una baja o supresión borra en la BD viva; la persona sigue en las copias hasta que caducan (≤ 90 días). Hay que decirlo así en la información al interesado, sin prometer borrado inmediato en copias.
- Tras restaurar una copia, **reaplicar las supresiones posteriores a la copia** (registro de bajas) antes de poner nada en servicio.
- Comprobar que las exportaciones puntuales y proyectos de ensayo se destruyen.

## Pendiente de validación externa
- Retención real y PITR del proveedor (comprobar en el panel; no verificable desde el código).
- Criterio jurídico sobre conservar datos en copias hasta su caducidad.
- Plazo definitivo de conservación de la evidencia (propuesta de 6 años, sin validar).

## Copias propias (R2): conciliación — 20-dic-2026

- La rotación **no ha cambiado**: 14 diarias, 8 semanales, **12 mensuales** y manuales ≤ 90 días. Bajar las mensuales a 3 (≈ 90 días) queda pendiente: borra copias sin vuelta atrás y exige antes conciliar R2 y probar una restauración.
- `scripts/conciliar-copias-r2.ts` compara los ficheros de R2 con la tabla `backups` (solo lectura). El 18-dic-2026 el bucket de la UE tenía ≈ 1.820 objetos frente a 903 filas: sin explicar hasta ejecutarlo.
