# Acceso de clientes existentes: límites, qué se guarda, cuánto y cómo deshacerlo

Tabla `accesos_ficha` (migración `20270101200000_accesos_ficha_clienta.sql`). Solo la toca el servidor.

## Lo que esto no evita

No promete cero fichas duplicadas. La compra sin cuenta se mantiene para quien llega por primera vez, y desde fuera no se
puede saber quién es quien paga sin iniciar sesión:

- Quien se declara nuevo, o no dice nada, y usa un correo que no está en su ficha: nace otra ficha. No es identificable
  sin emparejar por nombre o móvil, que no se hace.
- Quien tiene una solicitud pendiente y paga **sin iniciar sesión**: nace otra ficha, aunque escriba el mismo correo. El cobro
  no consulta solicitudes por correo, porque responder distinto dejaría averiguar desde fuera quién tiene una. Al confirmar,
  el panel avisa de que hay otra ficha con ese correo y no la mezcla. Con sesión iniciada no se llega ahí: la web lleva al alta a
  quien tiene cuenta y no ficha, y el cobro que trae su sesión se corta.
- La compra de un bono o cuota desde la lista de planes, sin sesión, va directa a Stripe: no hay paso donde declararlo.

Quien dice «ya soy cliente» en «Tus datos» pasa a iniciar sesión antes de dar datos o pagar.

| Fila | Datos de contacto y de la aceptación | Identificadores que quedan | Hasta cuándo |
|---|---|---|---|
| Invitación sin usar | Ninguno (hash del enlace) | Ficha y quién la creó | Deja de valer a los 7 días; la fila no se borra |
| Solicitud pendiente | Correo, nombre, móvil, firma de las condiciones, huella de IP y navegador | Cuenta y, con enlace, ficha y quién lo creó | Deja de valer a los 30 días |
| Caducada sin contestar | **Los mismos que la pendiente** | Los mismos | Hasta que esa cuenta vuelva a pedir. No hay borrado programado |
| Resuelta (confirmada, rechazada, anulada) | Se vacían en el momento | Cuenta, ficha (salvo rechazada) y quién la creó o resolvió | Sin plazo todavía |

Esos identificadores son **seudónimos, no anónimos**: con la base delante se sabe de quién son. Sirven de rastro de quién
vinculó qué cuenta a qué ficha. Suprimir la ficha o borrar la cuenta se los lleva.

La aceptación de una solicitud confirmada pasa a la ficha (si no constaba otra) y a `aceptaciones_contrato_eventos`, con la
hora en que se dio, y sigue la retención de esa tabla. Solo se admite el texto vigente: si las condiciones han cambiado, se
pide leerlas y aceptarlas otra vez, y no se guarda nada ni se gasta el enlace.

Cada estudio tiene como mucho 300 solicitudes en espera, con enlace o sin él; con el cupo lleno no entra otra hasta que
confirme o rechace alguna. El panel las enseña todas.

## Pendiente de decidir: la purga

La migración **no programa ningún borrado**. Una solicitud caducada que nadie vuelva a tocar conserva sus datos hasta que
se borre. Propuesta, a ejecutar solo con autorización expresa:

```sql
select cron.schedule('purgar-accesos-ficha', '41 3 * * *',
  $$delete from public.accesos_ficha where creada_en < now() - interval '90 days'$$);
```

Noventa días: tres veces la caducidad de una solicitud, margen para que el estudio pregunte qué pasó con una. Borra también
el rastro de las confirmadas; si ese rastro debe durar más, se filtra por `estado <> 'APROBADA'`.

## Vuelta atrás

Primero los disparadores de `socios`: con la tabla borrada y ellos puestos, no se podría dar de alta a nadie.

```sql
select cron.unschedule('purgar-accesos-ficha'); -- solo si se llegó a programar
drop trigger if exists trg_socios_no_duplicar_pendiente on public.socios;
drop trigger if exists trg_socios_anula_solicitud on public.socios;
drop trigger if exists trg_socios_borra_accesos on public.socios;
drop function if exists public.socios_no_duplicar_pendiente();
drop function if exists public.accesos_ficha_anular_al_entrar();
drop function if exists public.accesos_ficha_borrar_al_suprimir();
drop function if exists public.pedir_ficha_clienta(text, uuid, text, text, text, text, text, text, boolean, text, text);
drop function if exists public.vincular_ficha_clienta(text, uuid, text, uuid, boolean);
drop table if exists public.accesos_ficha;
drop function if exists public.accesos_ficha_minimizar();
```

Se pierden las solicitudes pendientes y las invitaciones. Las fichas ya vinculadas siguen vinculadas. Sin la tabla, la
aplicación vuelve sola al alta de antes.
