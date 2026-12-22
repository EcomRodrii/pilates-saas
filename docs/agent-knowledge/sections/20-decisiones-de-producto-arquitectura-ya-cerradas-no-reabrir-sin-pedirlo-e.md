<!-- content-sha256: f4196bf1eeab00a3275135fa6d3c0bf144bf56d86598da44ef456566891ebb16; original lines: 292-444 -->
## Decisiones de producto/arquitectura ya cerradas (no reabrir sin pedirlo expresamente)

- **Blog personal del fundador (5-nov-2026, `/blog`, `/blog/marcos-roca`, `/blog/marcos-roca/<slug>`; datos en `lib/blog/`).** Es
  una sección editorial DENTRO de Tentare, separada de las guías corporativas de `/recursos`. Reglas:
  - **Solo hechos que constan** (`lib/blog/autor.ts`): el aviso legal da titular y ciudad; la edad y la ciudad las dio el
    fundador. Nunca experiencia, premios, financiación, facturación ni resultados; `blog.test.ts` falla si aparecen. Un
    artículo en primera persona sobre cómo o por qué nació Tentare solo lo escribe quien lo vivió: están como **borradores**
    con sus preguntas (sin ruta, sin sitemap, sin RSS).
  - **Una sola entidad Person** (`ID_AUTOR`, `/blog/marcos-roca#persona`): la define la página de autor y la referencian por
    `@id` la Organization (`founder`), las guías de `/recursos` (`AUTOR`) y cada artículo. `/sobre-tentare` ya no define una
    segunda. ⚠️ `LINKEDIN_PERSONAL` es `null` hasta que el fundador dé su URL real: con `null` no hay enlace ni `sameAs` (la
    página de la empresa NO es su perfil). La foto de `public/blog/` la eligió el fundador (decisión suya).
  - **Publicar** = poner `estado: 'publicado'` + `node --experimental-strip-types scripts/generar-meta-blog.mjs` + desplegar
    (no hay «programado»: son ficheros que viajan con un despliegue). `/blog` lleva `noindex` solo si no hay nada publicado.
  - La edad (`AUTOR_BLOG.edad`/`edadAl`) cambia: revisarla cada año.
- **La landing NUNCA habla de «baja cubierta» ni de sustituciones** (orden del fundador, 25-oct-2026, «anotado para siempre»). Ni en el héroe, ni en las tarjetas, momentos, pestañas, FAQ o JSON-LD de la home, ni como ejemplo en una captura. La función existe en el producto y en `/funcionalidades/sustituciones`, pero no se usa como argumento de venta en la home; `lib/landing/ronda-3.test.ts` lo vigila en «Un día cualquiera». No reintroducir sin pedirlo expresamente.
- No trocear los "god files" (`lib/supabase-data.ts`, `studio-context.tsx`...) — propuesto y
  rechazado dos veces.
- Feature-freeze activo sobre Kiosko, VOD y Chat de equipo (`lib/frozen-features.ts`,
  `RUTAS_CONGELADAS`). POS/Caja y Comunidad ya NO están congelados: el POS se
  reconstruyó server-authoritative (7-sep-2026) y Comunidad se descongeló con
  decisión explícita (Community & Messaging OS). El fichero es la fuente de
  verdad; si esto y él discrepan, manda él.
- `suscripciones` con RLS abierta a todo el personal de mostrador y gestión es decisión de
  producto deliberada, no agujero pendiente (INSTRUCTOR fuera desde el 22-sep-2026: ya no
  trabaja en el panel). `sesiones`/`reservas` **YA NO** son "sin cerrar del todo" — probando en
  persona la cuenta de una instructora se vio que podía crear/editar/cancelar CUALQUIER clase
  y añadir clientas a cualquier reserva (migr `20260730109000`/`20260730110000`): INSTRUCTOR
  ahora solo puede UPDATE en sus propias clases (sin INSERT/DELETE); PROPIETARIO/MANAGER/
  RECEPCION mantienen control total, sin cambios.
- El menú de una cadena es por cadena, no por sede (migración 0103) — no reintroducir el
  toggle antiguo.
- **Tope de clientas del plan (decisión del fundador, 1-oct-2026): cuenta el chip «Activa» y
  NO bloquea.** El número es el estado de `lib/clientas/estado.ts`, el mismo que «Clientas
  activas» del Resumen. Se enseña en /suscripcion: «N de 150 clientas activas»
  (`lib/billing/uso-tope.ts`).
  - **Ninguna alta se frena:** ni la manual, ni la importación, ni la pública, ni la de OAuth.
    Lo que había contaba fichas no dadas de baja (interesadas e inactivas de hace años
    incluidas) y solo en algunas puertas. Las Activas nacen al asignar plan, vender en caja,
    importar cuotas, reactivar o descongelar, y ahí no había ninguna.
  - **Si algún día hay que frenar:** una sola función dueña que cuente por estado, en TODAS
    esas acciones de mostrador y nunca en el autoservicio de la alumna. Antes, revisión de
    `tentare-stripe`.
  - `lib/tope-plan-no-bloquea.test.ts` falla si vuelve una puerta suelta.
- **13-nov-2026, el fundador cambia el límite de lo gratis: SIN tope de alumnas y 150 reservas al mes** (antes 150
  alumnas «Activa» y 250 reservas). Sin comisión sobre los cobros (se valoró un 1,5 % y se descartó por ahora: solo
  aplica a pagos por Stripe Connect, que hoy usan 2 estudios, y «sin comisiones» es una ventaja frente a Bonsai). Mandan
  `LIMITE_RESERVAS_MES` (`plan-gratis.ts`) y su espejo SQL `fase_plan_gratis` (migr `20261126122448`).
  **26-nov-2026: el margen pasa a 7 días para quien se pase del límite desde el 1 de diciembre; quien se pasó antes
  conserva 30** (`margenDe`); lo que sigue dicho
  abajo sobre «150 alumnas y 250 reservas» es la historia. ⚠️ Las páginas comerciales con la cifra escrita a mano
  (comparativas, soluciones, funcionalidades, recursos, home) las decide el fundador: no se reescriben solas.
- **Founding Studio GRATIS (decisión del fundador, 15-oct-2026), tras el interruptor `FOUNDING_GRATIS`.**
  Un estudio que no paga tiene TODO (menos varias sedes) hasta 150 alumnas «Activa» y 250 reservas
  al mes (las de las clases de los últimos 30 días; no cobros: se esquivan cobrando fuera); al
  pasarse, 30 días de margen y después se cierra el PANEL (el `bloqueado` de /api/billing/status)
  hasta elegir plan de pago. Reglas y «truquitos» en `lib/billing/plan-gratis.ts`.
  - Es la única excepción a «no bloquea»: ninguna alta se frena (lo de arriba sigue en pie) y la app
    de la alumna no se toca nunca.
  - `subscription_status = 'gratis'` lo escribe SOLO `lib/billing/convertir-a-gratis.ts` (el gate y
    dos crons), con compare-and-set, a quien no paga (nunca un Checkout a medias). De una cadena que
    deja de pagar, solo su sede PRINCIPAL (la más antigua); las demás siguen cerradas, sin borrar
    nada, y si vuelve a pagar Cadena manda otra vez en todas (decisión del 15-oct; la BD no pisa ese
    'gratis' ni da por terminado el contrato de las hermanas: migr `20261015141653`). El uso lo mide `lib/billing/uso-gratis-servidor.ts`,
    con la misma función que el chip «Activa», y lo guarda en `uso_plan_gratis` (solo service_role:
    si la dueña pudiera escribir `excedido_desde`, se reiniciaría el margen).
  - Se suman los estudios gratis de la misma dueña: trocear el estudio no lo hace gratis.
  - **Cambiar de cuenta no lo hace gratis** (19-oct-2026, `lib/billing/vinculos-gratis.ts`): el grupo que
    mide el gate suma, al estudio NUEVO, el estudio MÁS ANTIGUO de otra cuenta que ya se pasó o está cerrado
    si es el mismo negocio: misma cuenta de Stripe Connect (también la desconectada: `cuentas_stripe_vistas`
    y `stripe_account_id_anterior`, porque `uq_studios_stripe_account` obliga a soltarla) o ≥ 30 alumnas en
    común que sean ≥ 50 % de las suyas. Hereda el exceso; el margen no vuelve a empezar. El mismo NIF solo
    AVISA (la dueña lo escribe sin verificar: se podría «ocupar» el NIF de un negocio que aún no ha llegado).
    ⚠️ **Solo puede salir perjudicado quien copia, nunca el copiado** (el NIF lo escribe la dueña y las
    alumnas se importan; ni las reservas ni las clases tienen una fecha que el navegador no pueda escribir):
    el vínculo va nuevo → viejo y el grupo solo lo sigue así; alumnas y NIF solo cuentan con lo que el
    SERVIDOR vio en el viejo antes del alta del nuevo (`rastro_gratis`, HMAC con clave que solo lee la
    función + hora del servidor, lo apunta `detectar_vinculos_gratis` al medir); y medir nunca escribe
    `excedido_desde` en un estudio de otra dueña. RGPD: el rastro de una alumna se borra al suprimir su ficha
    (`borrarRastroDeAlumna`) y todo caduca a los 18 meses. ⚠️ `apply_migration` se queda colgado (pide
    confirmación que nadie da) con DROP/DELETE/TRUNCATE, incluso dentro del cuerpo de una función: los
    borrados de este rastro viven en el servidor. IP y navegador del alta (`huellas_alta`, HMAC, primeros 14 días, tras `HUELLA_ALTA=on`, apagado
    hasta que lo vea un abogado: LSSI 22.2) solo AVISAN. Cada vínculo nuevo va a Sentry; se deshace en
    /interno (ficha → «No es el mismo negocio»), que reabre al NUEVO y a los gratis de su dueña
    (`reabrirPlanGratis`) solo si el vínculo sumaba.
  - **Una sede SECUNDARIA solo se reabre con Cadena** (decisión del 15-oct): no contrata Founding
    Studio ni Estudio (si pudiera, N sedes saldrían por 29 € × (N−1) con la principal gratis). La
    principal sí. Lo decide `decidirPlanSuelto` (`sede-incluida-en-cadena.ts`) en el checkout (409) y
    en /suscripcion (solo ofrece Cadena), con la principal de `leerCadenaParaGratis`. Una sede que ya
    pagaba un plan suelto sigue como está. Y al elegir Cadena, /suscripcion dice ANTES de pagar qué
    plan suelto se cancela sin prorrateo (`sueltosQueCancelaCadena`, el mismo criterio que el webhook).
  - **Qué toca al pasarse** (fundador, 15-oct 08:30, corrige lo de la madrugada): pasar CUALQUIERA
    de los dos límites → Founding Studio DE PAGO (29 €): lo mismo que el gratis, sin tope de alumnas
    ni de reservas. Nadie va obligado a Estudio. Lo que distingue a Estudio (59 €) es la app propia
    del estudio en la tienda de apps (`appPropia`: «estudio incluye la app alumna»); mientras no se
    pueda pedir, en /precios solo se anuncia lo que ya tiene de más (consultas al asistente).
- **Lo que el Centro de Control le manda a la alumna (13-oct-2026, decisión del fundador,
  `docs/decision-os-mensajes-comerciales.md`): una OFERTA solo con su consentimiento de novedades
  vigente y siempre con enlace de baja; un aviso de servicio, como siempre.** La clase la da
  `mensajeParaSocia` (`comercial`), no el `tipo` (F1 y F3 comparten `PROPONER_RENOVACION_BONO`), y la
  puerta es UNA, `canalesSocia`: botón, ejecutores y piloto automático. R6 (congelar la cuota) es
  servicio; «Te echamos de menos» es comercial también con la cuota activa. Se descartó ampararse en
  el art. 21.2 LSSI: exige ofrecer la oposición al recoger los datos y el producto no lo hace.
  ⚠️ Un tipo nuevo con mensaje para la alumna declara su clase (lo vigila `mensajes-socia.test.ts`).
- **Reseñas con premio (21-nov-2026, decisión del fundador; `lib/valoraciones/premio.ts` y `momento.ts`, migr `20261122004106`).** El estudio pone
  el enlace de su página de reseñas (Google u otra) y, si quiere, regala un código de descuento (% 1–50 o € 1–200, de un solo uso) a la
  clienta que VALORA una clase en Tentare. Se gestiona en Configuración → Cómo me comunico → «Reseñas y premio» (`/api/estudio/resenas`,
  solo propietaria; **no** en Marketing, que está desactivado por `MARKETING_MODULE_ENABLED`).
  - ⚠️ **El premio es por la valoración INTERNA (la de `valoraciones`, solo de quien asistió), NUNCA por la reseña externa, y NO depende de la
    nota.** Google lo dice en su política de reseñas: no se puede ofrecer nada a cambio de una reseña ni «solicitar selectivamente reseñas
    positivas». Premiarla tampoco se puede comprobar (solo se sabe que pinchó el enlace) y la normativa de consumo exige declarar las
    incentivadas. Lo fija `lib/valoraciones/premio-contrato.test.ts`: no reintroducir «te damos X si dejas una reseña», ni esconder o
    adelantar el enlace según la nota, ni que el bloque del enlace hable del premio.
  - **Cuándo se pide (cómo lo hacen los grandes: justo tras la clase, un toque, y se mide).** El aviso de valorar sale unos 20-30 min tras la clase
    (pg_cron `valoraciones-pedir` cada 10 min → `/api/cron/valoraciones` → worker de Inngest; el barrido de 12 h queda de red de seguridad) y
    solo si hay una clase terminada hace más de 20 min con alguien que asistió (mismo patrón `where exists` que el resto de crons). Los números
    viven en SQL y en `momento.ts`: el contrato test los cruza; un predicado del cron más estrecho que la consulta de la ruta dejaría clases sin pedir.
  - **A quién se le enseña el enlace: lo decide la ASISTENCIA, nunca la nota** (`reclamar_pedido_resena`, atómica y sin parámetro de nota): 3 clases
    ASISTIDAS y como mucho una vez cada 180 días (`socios.resena_pedida_en`), justo tras valorar. En la app va como botón PRINCIPAL y el
    agradecimiento del premio, debajo; las dos cosas no se mencionan entre sí. El enlace que ve la clienta es siempre la ruta propia
    `/resena/<slug>` (cuenta el toque en `resenas_clics`, por día y origen app|qr, sin datos personales, y redirige al enlace que guardó el
    estudio). Nunca con el destino por parámetro: sería una redirección abierta. El mismo `/resena/<slug>` va en el cartel con QR de recepción.
  - **Se mide, con su salvedad:** Configuración enseña valoraciones, enlaces mostrados y toques (app y QR) de los últimos 30 días. Un toque NO es una
    reseña publicada: Google no dice quién publica.
  - El premio es una fila de `codigos_descuento` con prefijo `GRACIAS-` e id hash por (estudio, clienta): una por clienta, idempotente, sin tabla
    nueva. `otorgar_premio_resena`, `reclamar_pedido_resena` y `registrar_clic_resena` son solo del servidor. El premio se canjea en la Caja y al
    comprar un bono o un plan (la hoja de compra de la app y `/reservar`); el pago de una clase suelta NO tiene campo de código, así que no se
    promete. Los `GRACIAS-` no salen en la lista de Configuración → Cobros → Códigos (uno por clienta taparía el catálogo).
  - Un `CHECK` que da NULL se da por válido: el del premio lleva `coalesce(…, false)`.
  - ⚠️ El ranking público de estudios (Top por ciudad) NO está construido: con 6 de 50 estudios con 30 o más reservas en 90 días no hay masa
    para un Top 10. Cuando la haya, solo con valoraciones verificadas y un mínimo por ciudad; las insignias «Top N» son promesas de marca que
    decide el fundador.
- **Gmail retirado (1-oct-2026).** Solo traía la agenda personal de la dueña como fichas de
  clientas, y choca con «las interesadas viven en consultas, no en fichas». Ya no se puede
  conectar; quien la tenía conectada la ve en Configuración solo para desconectarla, y eso
  borra la credencial. ⚠️ Revoca el permiso en Google **solo si Calendar no está en la misma
  cuenta**: comparten app de Google, y Google retira TODOS los permisos de la app a la vez
  (`lib/integraciones/desconectar-gmail.ts`). No reintroducir sin pedirlo.
- **El enlace que se da por defecto a un estudio para sus alumnas es el de LA APP, no el de la página
  de reservas (22-oct-2026, decisión del fundador).** `/portal/<slug>` (marca blanca, instalable; la
  alumna entra con su email y un código de 6 cifras) es lo que Tentare le da y le manda a un estudio
  nuevo: correos del alta y su QR (`/api/public/qr-app/<slug>`), «Comparte el enlace de tu app»,
  «¡Listo!», la guía, la visita, el aviso de las 72 h y el primer enlace de Configuración › Dirección y
  enlaces. `/reservar/<slug>` es la página que el estudio INTEGRA EN SU WEB (botón o widget, «Mi web»), y
  así se dice donde se nombra. Las dos direcciones se quedan y comparten slug; las rutas
  (`lib/enlaces-estudio.ts`) y el QR viejo (`/api/public/qr-reservas/<slug>`, ya en correos y en el CDN)
  no cambian. Lo vigila `lib/enlace-por-defecto.test.ts`. ⚠️ El veredicto de
  `lib/onboarding/puede-reservar.ts` vale para las dos puertas porque comparten la regla entera (mismo
  catálogo, mismas escrituras, misma página oculta, misma tienda): si una regla de reserva se aplicara en
  una y no en la otra, deja de ser una garantía. ⚠️ La plantilla del correo del código
  (`supabase/templates/confirmation.html`) NO se despliega con el merge: hay que reaplicarla
  (`scripts/alta-nueva-plantilla-codigo.ts`).

<!-- verified-notes -->

- **Reseñas de Tentare: invitación por uso, sin premio y separada de la opinión privada (22-dic-2026, decisión del fundador; vigente).** Sustituye al premio del 20 % por 4-5★ y al modal que salía solo. Una invitación y un recordatorio por TITULAR (`resenas_saas_invitaciones`), en una tarjeta del panel, a todo el que cumple mínimos de uso: nunca según nota, tickets, premios ni pagos, y no se activa a mano estudio a estudio (elegir a dedo es lo que prohíben G2 y Trustpilot). La nota de `review_boost_feedback` no decide nada. Un clic no es una publicación: publicado es solo lo de `resenas_saas_recuentos`, visto en la plataforma y con enlace. Un sitio sin enlace comprobado queda `oculto` con su diagnóstico en `lib/growth/resenas-plataformas.ts`; Google no procede (no admite negocios solo online). Los descuentos ya concedidos se siguen aplicando en el checkout y no se revocan. Lo fijan `lib/growth/resena-publica-contrato.test.ts` y `supabase/tests/resenas-saas-invitacion.test.ts`.
