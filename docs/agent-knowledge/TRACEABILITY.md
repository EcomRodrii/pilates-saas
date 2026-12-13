# Trazabilidad del OS original

El OS original tenía 2183 líneas y se conserva en 56 fragmentos exactos. El inventario siguiente verifica que cada línea pertenece una sola vez al origen y cada hash coincide con el contenido. Las secciones también están enlazadas desde `.claude/tentare-os.md`.

| Rango original | Sección | Nuevo archivo |
|---:|---|---|
| 1–7 | Introducción y estado de vigencia | `docs/agent-knowledge/sections/00-introduccion-y-estado-de-vigencia.md` |
| 8–9 | Convenciones que hay que seguir sin preguntar — preámbulo | `docs/agent-knowledge/sections/01-convenciones-que-hay-que-seguir-sin-preguntar-preambulo.md` |
| 10–13 | Convenciones que hay que seguir sin preguntar — Nombres | `docs/agent-knowledge/sections/02-convenciones-que-hay-que-seguir-sin-preguntar-nombres.md` |
| 14–50 | Convenciones que hay que seguir sin preguntar — Tests | `docs/agent-knowledge/sections/03-convenciones-que-hay-que-seguir-sin-preguntar-tests.md` |
| 51–65 | Convenciones que hay que seguir sin preguntar — El copy público de marca se PROPONE, no se cambia por iniciativa propia. Las | `docs/agent-knowledge/sections/04-convenciones-que-hay-que-seguir-sin-preguntar-el-copy-publico-de-marca-s.md` |
| 66–69 | Convenciones que hay que seguir sin preguntar — Commits | `docs/agent-knowledge/sections/05-convenciones-que-hay-que-seguir-sin-preguntar-commits.md` |
| 70–88 | Convenciones que hay que seguir sin preguntar — Despliegues — la cuota de Vercel es un recurso compartido y se agota. El plan | `docs/agent-knowledge/sections/06-convenciones-que-hay-que-seguir-sin-preguntar-despliegues-la-cuota-de-ve.md` |
| 89–100 | Convenciones que hay que seguir sin preguntar — Migraciones | `docs/agent-knowledge/sections/07-convenciones-que-hay-que-seguir-sin-preguntar-migraciones.md` |
| 101–115 | Convenciones que hay que seguir sin preguntar — El «hoy» de un estudio es el de Madrid, nunca el de UTC (8-oct-2026). El servidor y la base de datos | `docs/agent-knowledge/sections/08-convenciones-que-hay-que-seguir-sin-preguntar-el-hoy-de-un-estudio-es-el.md` |
| 116–137 | Convenciones que hay que seguir sin preguntar — Seguridad | `docs/agent-knowledge/sections/09-convenciones-que-hay-que-seguir-sin-preguntar-seguridad.md` |
| 138–198 | Convenciones que hay que seguir sin preguntar — Verificación en dos pasos del equipo (2-oct-2026, ) | `docs/agent-knowledge/sections/10-convenciones-que-hay-que-seguir-sin-preguntar-verificacion-en-dos-pasos-.md` |
| 199–208 | Convenciones que hay que seguir sin preguntar — Secretos cifrados en la app, y la BD lo exige | `docs/agent-knowledge/sections/11-convenciones-que-hay-que-seguir-sin-preguntar-secretos-cifrados-en-la-ap.md` |
| 209–215 | Convenciones que hay que seguir sin preguntar — Plazas apartadas para ClassPass (7-oct-2026, decisión del fundador; ) | `docs/agent-knowledge/sections/12-convenciones-que-hay-que-seguir-sin-preguntar-plazas-apartadas-para-clas.md` |
| 216–224 | Convenciones que hay que seguir sin preguntar — El libro de créditos y canjes solo lo escribe el servidor (migr ). | `docs/agent-knowledge/sections/13-convenciones-que-hay-que-seguir-sin-preguntar-el-libro-de-creditos-y-can.md` |
| 225–227 | Convenciones que hay que seguir sin preguntar — Dinero | `docs/agent-knowledge/sections/14-convenciones-que-hay-que-seguir-sin-preguntar-dinero.md` |
| 228–232 | Convenciones que hay que seguir sin preguntar — Cifras de dinero | `docs/agent-knowledge/sections/15-convenciones-que-hay-que-seguir-sin-preguntar-cifras-de-dinero.md` |
| 233–249 | Convenciones que hay que seguir sin preguntar — API pública () | `docs/agent-knowledge/sections/16-convenciones-que-hay-que-seguir-sin-preguntar-api-publica.md` |
| 250–259 | Convenciones que hay que seguir sin preguntar — Packs de consultas del asistente (6-oct-2026) | `docs/agent-knowledge/sections/17-convenciones-que-hay-que-seguir-sin-preguntar-packs-de-consultas-del-asi.md` |
| 260–269 | Convenciones que hay que seguir sin preguntar — Modo de Stripe | `docs/agent-knowledge/sections/18-convenciones-que-hay-que-seguir-sin-preguntar-modo-de-stripe.md` |
| 270–291 | Repo público: ni informes de auditoría ni datos personales | `docs/agent-knowledge/sections/19-repo-publico-ni-informes-de-auditoria-ni-datos-personales.md` |
| 292–444 | Decisiones de producto/arquitectura ya cerradas (no reabrir sin pedirlo expresamente) | `docs/agent-knowledge/sections/20-decisiones-de-producto-arquitectura-ya-cerradas-no-reabrir-sin-pedirlo-e.md` |
| 445–457 | El logotipo: un componente en línea, y un solo dibujo | `docs/agent-knowledge/sections/21-el-logotipo-un-componente-en-linea-y-un-solo-dibujo.md` |
| 458–604 | Tenti es Tentare (releva al Orb, 5-oct-2026, decisión del fundador) | `docs/agent-knowledge/sections/22-tenti-es-tentare-releva-al-orb-5-oct-2026-decision-del-fundador.md` |
| 605–653 | Brand System: `brand/` es la fuente de verdad visual (fase 1, 5-oct-2026) | `docs/agent-knowledge/sections/23-brand-system-brand-es-la-fuente-de-verdad-visual-fase-1-5-oct-2026.md` |
| 654–701 | Arquitectura de marca: Tentare Manager / Tentare Core | `docs/agent-knowledge/sections/24-arquitectura-de-marca-tentare-manager-tentare-core.md` |
| 702–755 | Tentare Core — autoservicio de instructora (completo, 2026-07-30) | `docs/agent-knowledge/sections/25-tentare-core-autoservicio-de-instructora-completo-2026-07-30.md` |
| 756–1056 | Reglas de reserva/cancelación por tipo de clase — Fase 1 | `docs/agent-knowledge/sections/26-reglas-de-reserva-cancelacion-por-tipo-de-clase-fase-1.md` |
| 1057–1150 | P2-5 — rediseño de los especialistas del Decision OS (completo) | `docs/agent-knowledge/sections/27-p2-5-rediseno-de-los-especialistas-del-decision-os-completo.md` |
| 1151–1211 | P2-14 — instructora en varias sedes de la misma cadena (completo) | `docs/agent-knowledge/sections/28-p2-14-instructora-en-varias-sedes-de-la-misma-cadena-completo.md` |
| 1212–1326 | El Umbral — mensaje único diario del Decision OS (Fase 1, completa) | `docs/agent-knowledge/sections/29-el-umbral-mensaje-unico-diario-del-decision-os-fase-1-completa.md` |
| 1327–1390 | El captcha invisible: `appearance` NO basta, hace falta `execution` | `docs/agent-knowledge/sections/30-el-captcha-invisible-appearance-no-basta-hace-falta-execution.md` |
| 1391–1458 | Tentare ABIERTO al público — prueba de 7 días sin tarjeta (2026-08-19) | `docs/agent-knowledge/sections/31-tentare-abierto-al-publico-prueba-de-7-dias-sin-tarjeta-2026-08-19.md` |
| 1459–1488 | Complementos de Founding Studio (19-oct-2026, decisión del fundador) | `docs/agent-knowledge/sections/32-complementos-de-founding-studio-19-oct-2026-decision-del-fundador.md` |
| 1489–1499 | El margen del plan gratis, por correo (30-nov-2026, `lib/billing/aviso-margen-gratis.ts`) | `docs/agent-knowledge/sections/33-el-margen-del-plan-gratis-por-correo-30-nov-2026-lib-billing-aviso-marge.md` |
| 1500–1520 | ⚠️ Un merge de solo documentación NO despliega | `docs/agent-knowledge/sections/34-un-merge-de-solo-documentacion-no-despliega.md` |
| 1521–1533 | Los índices «Producto» y «Soluciones» (16-nov-2026) | `docs/agent-knowledge/sections/35-los-indices-producto-y-soluciones-16-nov-2026.md` |
| 1534–1556 | La visita guiada por capítulos (7-oct-2026) | `docs/agent-knowledge/sections/36-la-visita-guiada-por-capitulos-7-oct-2026.md` |
| 1557–1661 | Arquitectura operativa: cuatro capas (2026-09-14) | `docs/agent-knowledge/sections/37-arquitectura-operativa-cuatro-capas-2026-09-14.md` |
| 1662–1744 | Motor de derechos: ledger → elegibilidad → liberación (en construcción, 2-oct-2026) | `docs/agent-knowledge/sections/38-motor-de-derechos-ledger-elegibilidad-liberacion-en-construccion-2-oct-2.md` |
| 1745–1767 | Clase fija: UN concepto y UN camino (4-oct-2026, decisión del fundador) | `docs/agent-knowledge/sections/39-clase-fija-un-concepto-y-un-camino-4-oct-2026-decision-del-fundador.md` |
| 1768–1861 | Autoreservable = plaza fija con duración (2-oct-2026) | `docs/agent-knowledge/sections/40-autoreservable-plaza-fija-con-duracion-2-oct-2026.md` |
| 1862–1872 | Pausa de membresía (7-dic-2026) | `docs/agent-knowledge/sections/41-pausa-de-membresia-7-dic-2026.md` |
| 1873–1896 | «Pregúntale a Tentare» — el asistente (fase 1, solo lectura, 6-oct-2026) | `docs/agent-knowledge/sections/42-preguntale-a-tentare-el-asistente-fase-1-solo-lectura-6-oct-2026.md` |
| 1897–1919 | Tentare Academy y Centro de ayuda (14-nov-2026, decisiones del fundador) | `docs/agent-knowledge/sections/43-tentare-academy-y-centro-de-ayuda-14-nov-2026-decisiones-del-fundador.md` |
| 1920–1947 | Loop de calidad — conecta con las skills que ya existen, no las reinventes | `docs/agent-knowledge/sections/44-loop-de-calidad-conecta-con-las-skills-que-ya-existen-no-las-reinventes.md` |
| 1948–1969 | Qué se descartó deliberadamente de ECC (github.com/affaan-m/ECC) y por qué | `docs/agent-knowledge/sections/45-que-se-descarto-deliberadamente-de-ecc-github-com-affaan-m-ecc-y-por-que.md` |
| 1970–1977 | Tarjeta regalo (9-oct-2026, `docs/tarjeta-regalo.md`) | `docs/agent-knowledge/sections/46-tarjeta-regalo-9-oct-2026-docs-tarjeta-regalo-md.md` |
| 1978–1989 | Inicio es Tenti, y los correos como los de Shopify (25-nov-2026, decisión del fundador) | `docs/agent-knowledge/sections/47-inicio-es-tenti-y-los-correos-como-los-de-shopify-25-nov-2026-decision-d.md` |
| 1990–1997 | Reactivar el pago (26-nov-2026, `/studio/<id>/access_account/reactivate`) | `docs/agent-knowledge/sections/48-reactivar-el-pago-26-nov-2026-studio-id-access-account-reactivate.md` |
| 1998–2004 | «Mi app» y «Mi web» como «Tienda online» (27-nov-2026) | `docs/agent-knowledge/sections/49-mi-app-y-mi-web-como-tienda-online-27-nov-2026.md` |
| 2005–2033 | Sistema de diseño y movimiento del panel (25-nov-2026) | `docs/agent-knowledge/sections/50-sistema-de-diseno-y-movimiento-del-panel-25-nov-2026.md` |
| 2034–2043 | El menú lateral como el de Shopify (1-dic-2026, decisión del fundador) | `docs/agent-knowledge/sections/51-el-menu-lateral-como-el-de-shopify-1-dic-2026-decision-del-fundador.md` |
| 2044–2053 | La app Tentare: descubrir y gestionar (7-dic-2026, decisiones del fundador) | `docs/agent-knowledge/sections/52-la-app-tentare-descubrir-y-gestionar-7-dic-2026-decisiones-del-fundador.md` |
| 2054–2060 | Estudio en pausa por abandono (8-dic-2026, decisión del fundador) | `docs/agent-knowledge/sections/53-estudio-en-pausa-por-abandono-8-dic-2026-decision-del-fundador.md` |
| 2061–2091 | La capa global de la app Tentare (8-dic-2026) | `docs/agent-knowledge/sections/54-la-capa-global-de-la-app-tentare-8-dic-2026.md` |
| 2092–2183 | Tentare Brain = Decision OS (no construir uno nuevo) | `docs/agent-knowledge/sections/55-tentare-brain-decision-os-no-construir-uno-nuevo.md` |
