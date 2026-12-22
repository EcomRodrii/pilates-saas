// Restaurar una copia de seguridad desde el panel: DESACTIVADO temporalmente.
//
// `restaurar_backup` borra y vuelve a insertar todas las tablas del estudio con
// el contenido de la copia. Eso incluye registros que no se pueden revertir sin
// consecuencias: facturas ya encadenadas y remitidas (Veri*Factu) y fichas de
// socias que se suprimieron después de la copia. Además, al borrar `socios` se
// arrastran en cascada datos que la copia no guarda.
//
// Hasta que exista la versión que conserva lo fiscal y respeta las supresiones,
// la ruta responde 423 y el panel no ofrece el botón. Crear copias sigue igual.
// Si un estudio necesita recuperar datos, se hace a mano con soporte.
//
// Esa versión ya está escrita (migr 20260913205215_restaurar_backup_conserva_
// fiscal_y_supresiones, modos en lib/engines/backup-engine.ts), pero NO se ha
// ejecutado nunca contra datos reales. Antes de poner esto a `true`, en una RAMA
// de Supabase con una copia real de R2 y dentro de BEGIN … ROLLBACK:
//   1. Estudio con facturas encadenadas emitidas DESPUÉS de la copia: tras
//      restaurar, count(facturas) y count(recibos) no bajan y los hashes de
//      Veri*Factu de las posteriores siguen intactos.
//   2. Socia suprimida DESPUÉS de la copia: sigue anonimizada (nombre 'Socia',
//      email borrado+…@anon.invalid) y sin notas, créditos ni logs con nombre.
//   (Simulacro sintético en CI, `supabase/tests/restauracion-backup.test.ts`: cubre 1, 2, 3, 4, 5, 6,
//   7 y 9 con datos ficticios, más aislamiento entre estudios y restauración abortada sin escrituras
//   parciales. No sustituye la prueba con una copia REAL de R2 que se pide arriba.)
//   3. Socia con ficha de salud, documentos y conversaciones: count de
//      condiciones_salud, documentos_socio, mensajes no baja (ya no hay DELETE
//      en socios que los arrastre).
//   4. Estudio con plazas_fijas/pagos_historicos/recuperaciones (FK NO ACTION):
//      la restauración TERMINA (la v1 fallaba entera).
//   5. Suscripción cancelada después de la copia: sigue CANCELADA (no vuelve a
//      renovarse ni a cobrar). Instructora dada de baja después: sigue inactiva.
//   6. Una copia anterior a añadir una tabla a BACKUP_TABLES: esa tabla no se
//      vacía (modo 'ausente').
//   7. has_function_privilege de anon/authenticated = false, service_role = true.
//   8. Auditoría 22-sep: `restaurarSnapshot` acota SOLO por `sesion.studioId`, sin
//      ningún id de fila — es la única ruta de escritura del repo con ese patrón
//      que sí sería grave. Una pestaña con la sede vieja en pantalla (bug de
//      `sesion_activa` global por cuenta, arreglado en components/layout/
//      sede-activa.tsx) podría restaurar sin querer sobre la sede REAL activa en
//      servidor, no la que el sidebar mostraba. HECHO en el código (no se ha probado por HTTP:
//      la ruta responde 423 antes): la ruta exige `sedeId` en el cuerpo y lo compara con
//      `sesion.studioId` (`comprobarSedeRestauracion`); falta → 400, distinta → 409, y en ambos
//      casos no se lee la copia ni se restaura nada. El diálogo que reactive el botón TIENE que
//      enviar el id de la sede que muestra. `lib/backups/restauracion.test.ts` prueba la función y
//      el orden de las comprobaciones en la ruta.
//   9. Persona del EQUIPO eliminada DESPUÉS de la copia (`anonimizar_instructor`,
//      constancia en `supresiones_equipo`): la copia trae su ficha con nombre, email y
//      cuenta. Tras restaurar hay que volver a llamar a `anonimizar_instructor` por cada
//      fila de `supresiones_equipo` (es repetible a propósito y recupera la cuenta del
//      registro) y comprobar que la ficha vuelve a ser «Persona eliminada», sin email ni
//      `auth_user_id`, y que no reaparece en /equipo. `restaurar_backup` v3
//      (migración 20261221190000) lo hace al final; el simulacro de CI cubre una ficha ya
//      existente y una copia anterior con la ficha borrada del todo (datos ficticios). Pendiente: probarlo
//      con una copia real de R2 y aplicar la migración en producción (solo con orden expresa).
// Y además: el diálogo del panel tiene que dejar de decir «sobrescribirá todos
// los datos» y enumerar lo que NO se restaura (lo fiscal, y las tablas en modo
// insertar_faltantes no revierten cambios, solo recuperan lo borrado).

// Tipado como `boolean` (no el literal `false`) para que el código que se
// reactivará siga compilando y comprobándose mientras tanto.
export const RESTAURACION_DISPONIBLE: boolean = false;

export type ComprobacionSede =
  | { ok: true }
  | { ok: false; status: 400 | 409; error: string };

export const MENSAJE_SEDE_RESTAURACION_DISTINTA =
  'La sede activa no coincide con la que tienes en pantalla. Recarga la página y vuelve a intentarlo: no se ha restaurado nada.';

/**
 * Punto 8: la sede que el cliente cree activa (`sedeId`) debe ser EXACTAMENTE la de la sesión en el
 * servidor. Fallo seguro: sin `sedeId` válido → 400, distinta (o sesión sin sede) → 409. Nunca
 * restaura "por si acaso" sobre la sede de la sesión.
 */
export function comprobarSedeRestauracion(sedeSesion: string, sedeCliente: unknown): ComprobacionSede {
  if (typeof sedeCliente !== 'string' || sedeCliente.trim() === '') {
    return { ok: false, status: 400, error: 'sedeId requerido' };
  }
  if (typeof sedeSesion !== 'string' || sedeSesion === '' || sedeCliente !== sedeSesion) {
    return { ok: false, status: 409, error: MENSAJE_SEDE_RESTAURACION_DISTINTA };
  }
  return { ok: true };
}

export const MENSAJE_RESTAURACION_NO_DISPONIBLE =
  'La restauración de copias está desactivada temporalmente mientras la mejoramos. '
  + 'Tus copias se siguen creando cada día. Si necesitas recuperar datos, escríbenos a soporte y lo hacemos contigo.';
