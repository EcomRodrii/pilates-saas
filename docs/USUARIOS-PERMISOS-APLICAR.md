# Usuarios y permisos: aplicación y marcha atrás de la migración

Migración: `supabase/migrations/20261222190000_usuarios_y_permisos.sql`. **Aplicada en producción el 22-12-2026** (registrada como `20261222110527 usuarios_y_permisos`); no se vuelve a aplicar. Comprobado después en solo lectura: las 4 columnas, las 2 funciones cerradas al navegador y 0 fichas afectadas. El código se despliega al fusionar la PR, que necesita su propia autorización.

## Qué cambia en la base de datos

- `instructores`: columnas `da_clases` (true), `acceso_bloqueado` (false), `cuenta_bloqueada` (vacía) y `enlace_caducado` (false). No hay `update` ni `delete` sobre filas existentes.
- Un trigger sobre `instructores` y dos funciones que solo ejecuta el servidor.
- `anonimizar_instructor`: encuentra la cuenta apartada y limpia el bloqueo en la misma transacción. Parche por texto con tres anclas de código; si alguna no está una sola vez, la migración falla entera.
- La limpieza de cuentas sueltas cuenta también el acceso quitado, así que no borra una cuenta que otro estudio puede devolver. Sin la columna, esa limpieza deja las cuentas pendientes: otra razón para aplicar antes de desplegar.
- `purgar_estudio_vencido`: suelta también la cuenta apartada (el bloqueo se mantiene). Mismo tipo de parche con ancla.
- El cierre de acceso del archivo de evidencia (sin uso hoy) no se toca; si se activa, debe soltar también `cuenta_bloqueada`.
- `rankear_candidatas`: deja de proponer a quien no da clases. Si su definición vigente no es la esperada, la migración falla entera.

## Ensayo y pruebas (job «RLS — base de datos real» de CI)

La CI levanta un Postgres limpio, aplica todas las migraciones y ejecuta `supabase/tests/rls-usuarios-permisos.test.ts`, siempre con dos estudios ficticios:

| Garantía | Prueba |
|---|---|
| Aplicar no cambia el acceso de nadie; la marcha atrás no devuelve acceso a nadie y deja las funciones como estaban; se puede volver a aplicar | «ensayo de la migración y de su marcha atrás»: dos estudios, todos los roles, una baja, una ficha sin cuenta, la titular y una cuenta en dos sedes, con las funciones sin comentarios como en producción |
| Quitar deja la cuenta fuera, también por otra ficha | «quitar el acceso» |
| Devolver enlaza la misma cuenta con el mismo rol | «quitar el acceso», «gerencia quita y devuelve» |
| Gerencia no toca a gerencia, ni levanta un bloqueo de la propietaria, ni devuelve con otro rol | «quitar el acceso», «gerencia no quita a gerencia» |
| Eliminar a alguien sin acceso es atómico: un fallo no deja la cuenta enlazada | «eliminar a quien se le quitó el acceso» |
| Las funciones no se llaman desde el navegador | «las dos funciones solo las ejecuta el servidor» |
| Transferir: solo la propietaria, solo a alguien de su estudio; la anterior conserva acceso como responsable; el otro estudio no cambia | «transferir la propiedad» |

No cubierto: la migración no se ha ensayado sobre una copia de producción.

## Precondiciones (solo lectura, agregadas)

Están en `docs/usuarios-permisos-precondiciones.sql`. Ejecutadas en producción el 22-12-2026: sin columnas ni funciones nuevas, las cinco anclas una sola vez y las huellas de las tres funciones idénticas a las del repositorio. Por eso el ensayo de CI parte de las mismas definiciones. Se repiten justo antes de aplicar.

Huellas de entonces: `rankear_candidatas` c3366401910237bc3a156bdc7362d8dd, `anonimizar_instructor` 918ad7c66dff9a6ec7820177476e6e4f, `purgar_estudio_vencido` 84ea479e0956f1c77fc08e6763bd8060. Si alguna cambia, rehacer el ensayo antes de aplicar.

Después de aplicar, `equipo_por_rol` debe salir igual y además:

```sql
select count(*) from public.instructores where not da_clases or acceso_bloqueado;  -- 0
```

## Aplicación (pasos seguidos; queda el 4 y el 5, solo con autorización)

1. Ejecutar las comprobaciones de arriba y guardar el resultado.
2. Aplicar el fichero de la migración en una sola transacción. Si falla una ancla, no queda nada aplicado.
3. Repetir la primera consulta y la de columnas. Si no cuadra, marcha atrás antes de desplegar.
4. Fusionar el PR y esperar el despliegue (el registro guarda la hora de aplicación; el fichero conserva su número).
5. Comprobar con una cuenta de prueba: entrar, abrir Configuración → Usuarios y permisos, quitar y devolver un acceso.

## Marcha atrás

1. Si el código ya está desplegado, revertir el despliegue (necesita las columnas).
2. Ejecutar `docs/usuarios-permisos-marcha-atras.sql` en una sola transacción:

```bash
psql "$URL" --single-transaction -v ON_ERROR_STOP=1 -f docs/usuarios-permisos-marcha-atras.sql
```

3. Quitar el registro de la migración (`supabase migration repair --status reverted <versión>`) y revertir su fichero.

No devuelve el acceso a nadie: a quien se le había quitado, y a sus otras fichas pendientes con el mismo correo, se les **da de baja**, porque el código anterior le dejaría volver a unirse con su correo. La cuenta apartada y quién no daba clases quedan en `usuarios_permisos_marcha_atras` (solo servidor). La propietaria decide después caso por caso. Ya no hay bloqueo: esa baja se puede deshacer desde Equipo como cualquier otra.

**Eliminar después a alguien de esa tabla (art. 17):** el código anterior no encuentra su cuenta. Hay que borrar además la cuenta anotada, si no tiene otros vínculos.

Volver a aplicar la migración no recupera los bloqueos: se rehacen desde la pantalla con la tabla delante.

No se deshacen solas: una transferencia de propiedad ya hecha, las claves y accesos OAuth revocados ni las anotaciones de actividad. Quien no daba clases vuelve a aparecer como instructora.

## Recuperar un acceso quitado por error

| Caso | Qué hacer |
|---|---|
| Se quitó el acceso a quien no tocaba | La propietaria: Configuración → Usuarios y permisos → la persona → devolver acceso. Vuelve la misma cuenta con el mismo rol. Gerencia solo puede si lo quitó gerencia y el rol no ha cambiado. |
| Entretanto se cambió el correo de la ficha | Devolver deja la ficha libre; se invita al correo nuevo. Si era un error, se restaura el correo y se invita. |
| Entretanto la ficha se dio de baja y se reactivó | Igual: devolver deja la ficha libre y hay que invitar de nuevo (un rol que cobra solo lo invita la propietaria). |
| Su cuenta se borró entretanto | Devolver deja la ficha libre; se le envía una invitación nueva. |
| La propietaria no puede entrar al panel | A la ficha de la cuenta propietaria no se le puede quitar el acceso. Es un problema de sesión o contraseña, no de esto. |
| La pantalla falla | Con autorización, soporte ejecuta la misma función, que queda anotada: `select public.usuarios_cambiar_acceso('<estudio>', '<ficha>', '<cuenta propietaria>', 'PROPIETARIO', false);` |
| Propiedad transferida por error | La nueva propietaria la transfiere de vuelta. Quien la recibió queda como gerencia: si antes tenía otro rol, se cambia a mano. Las claves de API y accesos OAuth revocados se crean de nuevo. Si quien la recibió ya tenía otro estudio, no puede devolverla desde el panel: la devuelve soporte, con autorización. |

Las claves de API y accesos OAuth de la persona no se revocan al quitarle el acceso: quedan sin efecto y vuelven a valer si se le devuelve.

No se recupera solo: al quitar el acceso, sus tareas pendientes quedan sin asignar y hay que volver a asignarlas.

## Sin resolver: `cerrar_acceso_estudio`

El cierre de acceso del archivo de evidencia contractual no lo llama nada hoy (lo vigila `lib/retencion/archivo-evidencia-sin-plazos-activos.test.ts`, que no se ha tocado). Desenlaza `auth_user_id`, pero deja `cuenta_bloqueada`. Si se activa:

- Una cuenta apartada en ese estudio seguiría contando como vínculo y no se borraría como suelta hasta la purga, que sí la suelta.
- No devuelve acceso: el cierre deja el estudio sin propietaria ni gerencia que puedan devolverlo desde el panel.

Se resuelve en el PR que lo active, con la decisión sobre plazos: añadir `cuenta_bloqueada = null` a su `update` y actualizar ese test a propósito.

## Impacto de transferir la propiedad

Transferir solo ocurre cuando la propietaria lo pide en el panel. No se ha transferido nada real.

**Fiscal (Veri\*Factu)**
- El emisor de las facturas sale de los datos fiscales del estudio: transferir no los cambia, ni toca facturas ya emitidas.
- `IndicadorMultiplesOT` cuenta los estudios con facturación de la cuenta propietaria. Si quien recibe la propiedad ya es propietaria de otro estudio que factura, los envíos siguientes de ambos lo declaran como «S».
- Transferir en el panel **no** es un traspaso de negocio. Si cambia el titular (NIF), hay que cambiar además los datos fiscales y lo que dependa de ellos. Conviene que lo confirme la gestoría.

**Suscripción a Tentare (Stripe)**
- El cliente y la suscripción cuelgan del estudio y siguen igual. **La tarjeta guardada sigue siendo la que puso la propietaria anterior y se le seguirá cobrando** hasta que la nueva la cambie en el portal de facturación.
- El correo del cliente de Stripe es el correo de contacto del estudio cuando se creó; transferir no lo actualiza.
- La anterior deja de poder abrir el portal de facturación.

**Cobros a alumnas (Stripe Connect)**
- La cuenta de cobros cuelga del estudio y no cambia: el titular, la persona representante y la cuenta bancaria dados de alta en Stripe siguen siendo los mismos. Se cambian en Stripe.

**Otros**
- Se revocan las claves de API y los accesos OAuth de Tentare creados por la anterior.
- Si quien recibe ya es propietaria de otro estudio en plan gratis, el uso de ambos se suma para el límite.
- No se puede transferir desde el panel si la propietaria tiene varias sedes.
