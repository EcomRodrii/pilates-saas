# Correo de valoración: corte, oposición y conciliación

- La marca de la clase y la del correo llevan la hora de la tanda, que no cambia al
  reintentar. El correo sale con la clave `valoracion/<clase>/<alumna>` y enlace idéntico.
- **Constancia** (`webhook_events`, id `valoracion:<clase>:<alumna>`): se abre antes de
  enviar y se cierra al confirmar. Sin poder escribirla no se envía.
- Sin respuesta de Resend se reintenta dentro de 23 h. Fuera de eso, o con la clave ya
  usada con otro contenido, o si la ejecución empezó con la versión anterior: **por
  conciliar**, sin reenviar.
- **Oposición o limitación** no rechazada: no se pide (ni bandeja, ni push, ni correo).
  Solo afecta a esta petición.

## Transiciones

Se exigen en el propio UPDATE. `enviada` y las resueltas a mano no cambian; lo que está
por conciliar solo lo cierra una confirmación de Resend o una persona. Resend: 4xx
(incluido 429) es rechazo; 408, 409, 5xx y sin respuesta, incierto.

La fila la «posee» quien la abre (`reclamado_en`) hasta que otro se suma; solo con esa
posesión, comprobada en el `UPDATE`, se puede dar por no enviada. Justo antes de enviar se
vuelven a leer ficha y oposición. Entre esa lectura y la llamada a Resend queda una
ventana que no se puede cerrar.

Salud (`valoraciones-envios-por-conciliar`) cuenta las abiertas de más de 24 h, sin ids.

## Supresión y conservación

La clave lleva el id de la clienta: al suprimirla (panel o purga de un estudio vencido)
se borran sus filas. Las cerradas caducan con la purga de `webhook_events`; las abiertas
se quedan hasta resolverlas.

## Conciliar

Se abre la lista (lectura), se mira en Resend si ese correo salió y se anota:

    node --import ./scripts/register-test-hooks.mjs --experimental-strip-types scripts/conciliar-valoraciones.ts
    … scripts/conciliar-valoraciones.ts --resolver valoracion:<clase>:<alumna> enviado|no_enviado

La lista son las filas `fallido` marcadas `valoracion-por-conciliar`, y las
`valoracion-sin-confirmar` de más de 24 h. No depende de Sentry. Resolver **nunca
reenvía**. Anotar contra producción es escribir en producción: solo con permiso.

## Límites

- Una ejecución a medias de la versión anterior puede dejar por conciliar un correo que
  nunca se intentó.
- Volver a la versión anterior del código deja como enviados los reclamos sin confirmar:
  revisar antes la lista.
