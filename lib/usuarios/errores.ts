// Los códigos que levantan las funciones SQL de «Usuarios y permisos», en palabras.

const ERRORES: Record<string, { error: string; http: number }> = {
  FICHA_NO_ENCONTRADA: { error: 'No encontramos a esa persona en tu equipo.', http: 404 },
  SIN_PERMISO: { error: 'No puedes cambiar el acceso de esta persona. Pídeselo al propietario.', http: 403 },
  ES_LA_PROPIETARIA: { error: 'Es la cuenta propietaria del estudio. Antes hay que transferir la propiedad.', http: 409 },
  ES_TU_CUENTA: { error: 'No puedes hacerlo sobre tu propia cuenta.', http: 409 },
  NO_ES_LA_PROPIETARIA: { error: 'Solo la cuenta propietaria del estudio puede transferir la propiedad.', http: 403 },
  DESTINO_SIN_ACCESO: { error: 'Esa persona todavía no tiene acceso. Tiene que entrar al menos una vez.', http: 409 },
  DESTINO_SIN_CORREO_CONFIRMADO: { error: 'Esa persona todavía no ha confirmado su correo.', http: 409 },
  VARIAS_SEDES: { error: 'Tienes varias sedes: la propiedad de una cadena se cambia con ayuda de soporte.', http: 409 },
  CUENTA_BLOQUEADA: { error: 'A esa cuenta se le quitó el acceso. Devuélveselo desde Usuarios.', http: 409 },
};

export function errorDeAcceso(mensaje: string | undefined): { error: string; http: number } {
  const codigo = Object.keys(ERRORES).find(c => mensaje?.includes(c));
  return codigo ? ERRORES[codigo] : { error: 'No se ha podido hacer. Inténtalo de nuevo.', http: 500 };
}
