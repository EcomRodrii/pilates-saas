<!-- content-sha256: 43e973e475b24527cd1c3fff65a0b09eae4cf0a62db8a84a4c2863a903f71e9b; original lines: 1489-1499 -->
## El margen del plan gratis, por correo (30-nov-2026, `lib/billing/aviso-margen-gratis.ts`)

A la propietaria: un correo al empezar el margen y otro con 2 días o menos para el cierre, de 9 a 21 h de Madrid, desde el
cron horario `notif-trial`. **Texto y momentos aprobados por el fundador**: cambiar una frase necesita su visto bueno.
Apagado salvo `AVISO_MARGEN_GRATIS` (`on` o `estudios:<ids>`; antes, aplicar su migración).
El texto habla de UN estudio: si el uso lo suman varios (o una cuenta vinculada) no se manda y queda en Sentry; esa variante
está sin redactar ni aprobar (0 casos el 30-nov).
⚠️ Solo LEE (`leerUsoGratis`): no mide ni escribe el plan, así que no decide quién se cierra ni cuándo. La medición la sigue
disparando solo abrir el panel (cualquier rol, no solo la propietaria): un estudio que nadie abre no empieza margen ni
recibe correo, y el margen de uno que ya bajó no se quita hasta que alguien entra (por eso el correo lo pide).

<!-- verified-notes -->
- **25-dic-2026 · pendiente de decisión (aviso y plazo con varios estudios).** Sigue igual: a quien suma varios estudios o
  una cuenta vinculada **no se le manda correo**, pero el plazo y el cierre le aplican igual al abrir el panel. No hay
  aviso fuera del panel. Texto preparado y sin enviar ni aprobar como definitivo (no promete reapertura ni cierre):
  «Tu negocio ha alcanzado el límite de 150 reservas en los últimos 30 días entre sus estudios vinculados. Consulta el uso
  y las opciones de tu plan en Mi plan.» Falta decidir si ese aviso basta sin fecha y qué plazo corre.
- **25-dic-2026 · refresco por cron** (`lib/billing/refresco-gratis.ts`, apagado salvo `REFRESCO_USO_GRATIS=on`): encendido,
  vuelve a medir solo estudios con un plazo propio ya abierto, sin buscar vínculos nuevos; no abre plazos ni cierra nada.
  Sustituye para esos estudios a «la medición solo la dispara abrir el panel».
