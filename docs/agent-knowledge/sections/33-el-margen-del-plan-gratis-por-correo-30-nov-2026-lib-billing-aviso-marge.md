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
