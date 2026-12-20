-- anonimizar_socio con las reservas de alta de la compra online (20261220200000, que va ANTES y añade
-- `tarifa_altas_plazas.socio_id`).
--
-- COPIA LITERAL de la de 20261216020145 con UN bloque nuevo, junto a `ondemand_autorizadas`, para sus reservas de
-- alta (por la ficha o por la clave del intento, que lleva su id o la huella de su email):
--   · las que no llegaron a cobrarse (LIBERADA y sin cuota) se BORRAN: nada que cuadrar ni conciliar;
--   · las demás quedan SEUDONIMIZADAS, no anonimizadas: sin ficha y con una clave neutra, pero conservan la tarifa,
--     el estado, la referencia del cobro (Stripe guarda los datos del pago) y la suscripción (seudónima, CONSERVAR),
--     para cuadrar el cupo de la tarifa y conciliar con Stripe. ⚠️ Plazo pendiente de la asesoría.
-- La guarda md5 de abajo falla si la vigente no es la de 20261216020145, en vez de pisarla.
--
-- La cabecera de 20261216020145:
-- anonimizar_socio con las firmas de acuerdos al reservar (20261215120000).
--
-- COPIA LITERAL de la de 20261214160000 con UN bloque nuevo (8c bis): vacía el trazo, la huella de IP
-- y el navegador de sus firmas; quedan la fecha y la versión del texto como prueba. La guarda md5 de
-- abajo falla si la vigente no es esa, en vez de pisarla.
--
-- Va DESPUÉS de 20261215120000 (la función funciona también sin la tabla: `to_regclass`).
--
-- Supresión de una socia: se borran también sus invitaciones a clase (20261214150000, que va ANTES).
-- Copia de 20261209101246 con una sola sentencia nueva; la guarda falla si producción ha cambiado.
--
-- Supresión de una socia: se borra también lo suyo de las clases online (20261209101156).
--
-- La función es la de 20261019192000 (comprobada por md5 contra producción el 9-dic-2026)
-- con dos líneas nuevas, junto a `favoritos_clase`. La guarda de abajo falla si producción
-- ha cambiado entre medias, en vez de pisarla.
--
-- ─────────────────────────────────────────────────────────────────────────────
-- anonimizar_socio borra también el rastro del plan gratis (rastro_gratis,
-- 20261019190418): el HMAC del correo y del móvil de la alumna que guarda la
-- detección de cuentas múltiples (lib/billing/vinculos-gratis.ts). Copia EXACTA
-- de 20261006014220 (comprobado por md5 contra producción el 19-oct-2026) con una
-- sola línea nueva, junto a `preferencias_socio`.
--
-- ─────────────────────────────────────────────────────────────────────────────

-- La cabecera de 20261006014220, con su fila nueva:
-- ─────────────────────────────────────────────────────────────────────────────
-- anonimizar_socio con la moderación de la app (20261005150100).
--
-- COPIA LITERAL de la vigente (20261003002752, la de antes de cobros externos),
-- con tres cambios y nada más:
--   a) borra también los avisos «mensaje.recibido» de sus conversaciones (llevan
--      su nombre como remitente; antes solo se iban los que la nombraban por
--      `socioId`). Va antes de borrar las conversaciones, que es cuando aún se
--      encuentran;
--   b) sus comentarios del tablón también por `socio_id` (la ficha), no solo por
--      `autor_id` (la cuenta, que no la reconoce si volvió con otra);
--   c) `denuncias`: ANONIMIZAR, ver la tabla.
-- Antes se comprueba que producción sigue con la copia de 20261003002752 (md5 de
-- prosrc): si alguien la cambió entre medias, falla en vez de pisarla. También
-- acepta la de este fichero, para poder repetirlo.
--
-- Va en su propio fichero a propósito: lib/socios/supresion-cobertura.test.ts
-- toma como «cuerpo» todo lo que sigue a la definición de la función en la
-- última migración que la define, y otra sentencia detrás la contaría (y como
-- «cabecera» todo lo de antes: por eso esta frase no la nombra literal).
--
-- Va ANTES de desplegar el código (es independiente de él) y DESPUÉS de
-- 20261005150100, que crea `denuncias` y `comentarios_comunidad.socio_id`.
--
-- RGPD: clasificación completa (copia de `lib/socios/supresion-clasificacion.ts`,
-- fuente documental):
--
-- | Tabla                          | Acción     | Qué / por qué
-- |--------------------------------|------------|-----------------------------------------------
-- | condiciones_salud              | BORRAR     | Ficha clínica (art. 9)
-- | respuestas_cuestionario_salud  | BORRAR     | Cuestionario de salud
-- | respuestas_sesion              | BORRAR     | Notas por sesión
-- | notas_internas / notas_progreso| BORRAR     | Notas del staff / progreso clínico
-- | preferencias_socio             | BORRAR     | Preferencias
-- | valoraciones_iniciales_salud   | BORRAR     | Mitad de salud de la valoración inicial (primero)
-- | valoraciones_iniciales         | BORRAR     | Valoración inicial
-- | documentos_socio               | BORRAR     | Filas; Storage lo borra la ruta ANTES (se devuelven las rutas)
-- | memoria_socio                  | BORRAR     | Memoria del Decision OS
-- | recomendaciones                | BORRAR     | Con su nombre; outcomes en cascada
-- | decision_mensajes_dia          | ANONIMIZAR | motivo_motor → NULL (la fila garantiza 1 mensaje/día)
-- | actividad_reciente             | BORRAR     | Feed con su nombre
-- | comunicaciones_socio           | BORRAR     | Asuntos de correos y contactos apuntados a mano (tipo 'contacto': canal, resultado, nota)
-- | consultas_contacto             | BORRAR     | Las suyas: enlazadas a su ficha o con su mismo email (lo que preguntó antes de ser clienta)
-- | bajas_clienta                  | BORRAR     | Motivo de cada baja y su vuelta
-- | automation_logs                | ANONIMIZAR | socio_nombre «Socia eliminada», mensaje_cliente/detalle NULL
-- | campana_envios                | ANONIMIZAR | detalle NULL (puede llevar su nombre/correo); la fila y provider_id se quedan para las métricas de la campaña (AUT-B)
-- | notification                   | BORRAR     | Suyas + las del staff que la nombran + los avisos de mensajes de sus conversaciones (data.conversacionId); delivery en cascada
-- | tareas                         | BORRAR     | Tareas del staff sobre ella
-- | intentos_reserva_fallidos      | BORRAR     | Log
-- | socios_qr_acceso               | BORRAR     | Su QR de acceso (solo el hash) y los revocados
-- | accesos_escaneos               | BORRAR     | Cada lectura de su QR en la puerta
-- | recordatorio_envios            | BORRAR     | Dedupe de recordatorios
-- | favoritos_clase / avisos_hueco | BORRAR     |
-- | ondemand_progreso              | BORRAR     | Lo que vio y guardó en las clases online
-- | invitaciones_clase             | BORRAR     | Invitaciones a clase enviadas o recibidas
-- | ondemand_autorizadas           | BORRAR     | Colecciones para las que se la autorizó
-- | tarifa_altas_plazas            | ANONIMIZAR | ⚠️ REVISIÓN LEGAL (plazo): sin cobro (LIBERADA, sin cuota) → BORRAR; el resto SEUDONIMIZADO: socio_id NULL y clave neutra; quedan tarifa/estado/ref. del cobro/suscripción/fechas (cupo y conciliación con Stripe; 20261220200000)
-- | widget_eventos                 | ANONIMIZAR | socio_id → NULL
-- | instructor_dependency_snapshots| ANONIMIZAR | detalle[socioId=ella].nombre → «Socia eliminada»
-- | instructor_bajas_seguimiento   | ANONIMIZAR | alumnas_cautivas[socioId=ella].nombre → ídem
-- | conversaciones                 | BORRAR     | ALUMNA_* donde es la única socia (mensajes en cascada)
-- | mensajes                       | ANONIMIZAR | Los suyos que quedan: cuerpo «[mensaje eliminado]»
-- | conversacion_participantes     | BORRAR     | Su participación (con su bloqueo, si lo puso)
-- | posts_comunidad                | BORRAR     | autor_id = su cuenta o su ficha (comentarios/likes del post en cascada)
-- | comentarios_comunidad          | BORRAR     | autor_id = su cuenta o su ficha, o socio_id = su ficha
-- | post_likes                     | BORRAR     | user_id = su cuenta en este estudio
-- | post_evento_asistentes         | BORRAR     |
-- | denuncias                      | ANONIMIZAR | Las que hizo: socio_id, denunciante y detalle a NULL. Las de algo suyo: autor y detalle a NULL (si el contenido se borra arriba, caen en cascada). La fila queda: es la constancia de que se moderó
-- | member_credits, credit_transactions, reward_actions, reward_history,
-- | reward_redemptions, achievement_progress, achievement_history,
-- | challenge_progress, challenge_history,
-- | reto_participaciones           | BORRAR     | Gamificación (créditos ≠ dinero)
-- | socio_companeras               | BORRAR     | Solicitante, destinataria o bloqueo
-- | plazas_fijas                   | BORRAR     | Si no, el cron la seguiría materializando
-- | solicitudes_plaza_fija         | BORRAR     | Lo que pidió sobre su plaza fija y el motivo que le contestaron
-- | recuperaciones / socio_excepciones / socio_tipos_clase_autorizados | BORRAR |
-- | citas                          | ANONIMIZAR | notas NULL; futuras abiertas → CANCELADA
-- | valoraciones                   | ANONIMIZAR | comentario NULL (la puntuación queda seudónima)
-- | penalizaciones                 | BORRAR*    | *Solo las SIN recibo (no pasó dinero y ya no debe pasar). Con recibo: CONSERVAR (fiscal)
-- | mandatos_sepa                  | BORRAR*    | *Salvo recibo SEPA PENDIENTE/EN_CURSO: ese cargo puede devolverse y el mandato es la prueba → se retiene y se devuelve `mandato_sepa_retenido`
-- | email_rebotes                  | BORRAR     | Global por email: solo si nadie más (socia activa, instructora, estudio) lo usa
-- | rate_limits                    | BORRAR     | `otp-verify-email:<email>`, misma condición
-- | push_subscription / notification_preference | BORRAR | De su cuenta en ESTE estudio, salvo que la cuenta sea staff aquí
-- | socios                         | ANONIMIZAR | Ver el UPDATE; se quedan fechas de consentimiento como prueba
-- | reservas                       | CONSERVAR  | Seudónima (las futuras las cancela la ruta antes)
-- | suscripciones                  | CONSERVAR  | Seudónima, estado CANCELADA (recibos la referencian)
-- | movimientos_derecho            | CONSERVAR  | Libro de su saldo de sesiones y recuperaciones: ids, cifras, fechas y un motivo del sistema o del equipo (20261002133851). Solo documentado aquí: la función no lo toca
-- | recibos / facturas / ventas_pos / devoluciones / pagos_historicos / codigos_descuento_consumos / auditoria_estudio | CONSERVAR | Fiscal (auditoria_estudio: el libro de cambios de esas mismas tablas)
-- | lecturas_ficha_salud           | CONSERVAR  | ⚠️ REVISIÓN LEGAL: registro de accesos del staff a su ficha; falta fijar plazo
-- | supresiones                    | CONSERVAR  | El propio registro
-- | solicitudes_derechos           | CONSERVAR  | ⚠️ REVISIÓN LEGAL: prueba de que el derecho se ejerció y resolvió (#1922; la función no la toca)
-- | consentimientos_salud_eventos  | ANONIMIZAR | ⚠️ REVISIÓN LEGAL: firma → «[firma eliminada]» (un CHECK la exige), actor_uid NULL; quedan tipo/fecha/origen/texto (#1927, solo si existe)
-- | socios.consentimiento_salud_registrado_por_uid | → NULL, solo si la columna existe (#1927)
-- | firmas_acuerdos                | ANONIMIZAR | ⚠️ REVISIÓN LEGAL: trazo → [], ip_hmac/user_agent NULL; quedan fecha/texto_hash (20261215120100, solo si existe)
-- | aceptaciones_contrato_eventos  | ANONIMIZAR | ⚠️ REVISIÓN LEGAL: firma → «[firma eliminada]», ip_hmac/user_agent/introducida_por/actor_uid NULL; quedan fecha/origen/texto_hash/texto_cliente_coincide (20260914015133, solo si existe)
-- | consentimientos_marketing_eventos | ANONIMIZAR | ⚠️ REVISIÓN LEGAL: se quedan cuándo/DAR-RETIRAR/origen/texto (la prueba); ip_hmac/user_agent NULL (20260922004313, solo si existe)
-- | rastro_gratis | BORRAR | HMAC de su correo y su móvil (plan gratis, cuentas múltiples; 20261019190418) |
-- ─────────────────────────────────────────────────────────────────────────────

do $$
begin
  if (select md5(prosrc) from pg_proc
       where oid = 'public.anonimizar_socio(text, text, uuid, text)'::regprocedure)
     not in ('664350840847c7fd1687cbc47c312bd0',  -- 20261216020145
             '29f9a11052d0d67653db14fb3ffcb7ba',  -- 20261216020145 sin líneas `--`
             '380d93db8ea6d1b7277224b661f1288b',  -- este fichero
             'b60fbe10e6bab68e09295c56141b2811',  -- este fichero antes de renumerar (solo cambia un comentario)
             'b4f8bf5e92a9404b99a3d0ddc3c68c8c')  -- este fichero sin líneas `--`
  then
    raise exception 'anonimizar_socio ha cambiado desde 20261216020145: rehaz esta copia sobre la vigente';
  end if;
end $$;

create or replace function public.anonimizar_socio(
  p_studio_id text,
  p_socio_id text,
  p_ejecutada_por uuid default null,
  p_origen text default 'panel'
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_auth uuid;
  v_email text;
  v_es_staff boolean := false;
  v_email_libre boolean := false;
  v_mandato_retenido boolean := false;
  v_docs text[];
  v_recos text[];
  v_pen_conservadas integer := 0;
begin
  if p_studio_id is null or p_socio_id is null then
    raise exception 'anonimizar_socio: faltan estudio o socia' using errcode = '22023';
  end if;
  if p_origen not in ('panel', 'restauracion', 'backfill') then
    raise exception 'anonimizar_socio: origen no válido (%)', p_origen using errcode = '22023';
  end if;

  select s.auth_user_id, lower(s.email)
    into v_auth, v_email
    from public.socios s
   where s.id = p_socio_id and s.studio_id = p_studio_id
   for update;
  if not found then
    raise exception 'anonimizar_socio: la socia no existe en ese estudio' using errcode = 'P0002';
  end if;

  if v_auth is null then
    select sp.auth_user_id into v_auth
      from public.supresiones sp
     where sp.studio_id = p_studio_id and sp.socio_id = p_socio_id;
  end if;

  if v_auth is not null then
    v_es_staff := exists (select 1 from public.instructores i
                           where i.auth_user_id = v_auth and i.studio_id = p_studio_id)
               or exists (select 1 from public.studios st
                           where st.id = p_studio_id and st.owner_auth_user_id = v_auth);
  end if;

  -- 1. Salud y notas
  delete from public.condiciones_salud t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.respuestas_cuestionario_salud t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.respuestas_sesion t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.notas_internas t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.notas_progreso t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.preferencias_socio t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  -- El rastro del plan gratis (HMAC de su correo y su móvil): se va con ella.
  delete from public.rastro_gratis t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.valoraciones_iniciales_salud t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.valoraciones_iniciales t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;

  with borrados as (
    delete from public.documentos_socio t
     where t.studio_id = p_studio_id and t.socio_id = p_socio_id
    returning t.storage_path
  )
  select coalesce(array_agg(b.storage_path), '{}') into v_docs from borrados b;

  -- 2. CRM, motor de decisiones y logs
  delete from public.memoria_socio t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;

  select coalesce(array_agg(r.id), '{}') into v_recos
    from public.recomendaciones r
   where r.studio_id = p_studio_id and r.socio_id = p_socio_id;
  update public.decision_mensajes_dia dm
     set motivo_motor = null
   where dm.studio_id = p_studio_id and dm.recomendacion_id = any(v_recos) and dm.motivo_motor is not null;
  delete from public.recomendaciones r where r.studio_id = p_studio_id and r.id = any(v_recos);

  delete from public.actividad_reciente t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.comunicaciones_socio t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  -- Lo que preguntó antes de ser clienta (enlazado a su ficha, o con su email) y
  -- el motivo de sus bajas (migr …_bajas_clienta_e_interesadas).
  delete from public.consultas_contacto t
   where t.studio_id = p_studio_id
     and (t.socio_id = p_socio_id or (t.socio_id is null and v_email is not null and lower(t.email) = v_email));
  delete from public.bajas_clienta t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.tareas t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.intentos_reserva_fallidos t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  -- Control de acceso con QR (20260927150000): su QR y cada lectura en la puerta.
  delete from public.socios_qr_acceso t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.accesos_escaneos t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.recordatorio_envios t where t.socio_id = p_socio_id;
  delete from public.favoritos_clase t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.ondemand_progreso t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.invitaciones_clase t
   where t.studio_id = p_studio_id and (t.de_socio_id = p_socio_id or t.para_socio_id = p_socio_id);
  delete from public.ondemand_autorizadas t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  -- Reservas de alta de sus compras online (20261220200000). Son suyas por la ficha o por la clave del intento,
  -- que lleva su id o la huella de su email (lib/billing/clave-checkout-embebido.ts, `quienPaga`).
  -- Las que no llegaron a cobrarse (LIBERADA y sin cuota): nada que cuadrar ni conciliar, se borran.
  delete from public.tarifa_altas_plazas t
   where t.studio_id = p_studio_id and t.estado = 'LIBERADA' and t.suscripcion_id is null
     and (t.socio_id = p_socio_id or position('-' || p_socio_id || '-' in t.clave) > 0
          or (v_email is not null
              and position('-e' || left(encode(sha256(convert_to(btrim(v_email), 'UTF8')), 'hex'), 16) || '-' in t.clave) > 0));
  -- Las demás quedan SEUDONIMIZADAS (cupo de la tarifa y conciliación con Stripe por la referencia del cobro): sin
  -- ficha y con una clave neutra.
  update public.tarifa_altas_plazas t set socio_id = null, clave = 'suprimida-' || t.id::text, updated_at = now()
   where t.studio_id = p_studio_id
     and (t.socio_id = p_socio_id or position('-' || p_socio_id || '-' in t.clave) > 0
          or (v_email is not null
              and position('-e' || left(encode(sha256(convert_to(btrim(v_email), 'UTF8')), 'hex'), 16) || '-' in t.clave) > 0));
  delete from public.avisos_hueco t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;

  update public.automation_logs al
     set socio_nombre = 'Socia eliminada', mensaje_cliente = null, detalle = null
   where al.studio_id = p_studio_id and al.socio_id = p_socio_id
     and (al.socio_nombre is distinct from 'Socia eliminada' or al.mensaje_cliente is not null or al.detalle is not null);

  -- AUT-B: registro por destinataria de una campaña. La fila se queda (métricas de
  -- la campaña y el id del envío para cruzar rebotes); se vacía el `detalle`, que
  -- puede llevar su nombre o su correo («X no tiene email en su ficha»).
  update public.campana_envios ce set detalle = null
   where ce.studio_id = p_studio_id and ce.socio_id = p_socio_id and ce.detalle is not null;

  delete from public.notification n
   where n.studio_id = p_studio_id
     and (n.recipient_socio_id = p_socio_id
          or n.data ->> 'socioId' = p_socio_id
          or (jsonb_typeof(n.data -> 'socioIds') = 'array' and (n.data -> 'socioIds') ? p_socio_id)
          or (v_auth is not null and n.recipient_role = 'SOCIA' and n.recipient_user_id = v_auth)
          -- Los avisos de mensajes de sus conversaciones llevan su nombre como remitente;
          -- van antes de borrar las conversaciones, que es cuando aún se encuentran.
          or (n.event_type = 'mensaje.recibido'
              and n.data ->> 'conversacionId' in (select cp.conversacion_id from public.conversacion_participantes cp
                                                   where cp.socio_id = p_socio_id)));

  update public.widget_eventos w set socio_id = null
   where w.studio_id = p_studio_id and w.socio_id = p_socio_id;

  update public.instructor_dependency_snapshots ids
     set detalle = (
       select jsonb_agg(case when x.e ->> 'socioId' = p_socio_id
                             then jsonb_set(x.e, '{nombre}', to_jsonb('Socia eliminada'::text))
                             else x.e end order by x.o)
         from jsonb_array_elements(ids.detalle) with ordinality as x(e, o))
   where ids.studio_id = p_studio_id
     and jsonb_typeof(ids.detalle) = 'array'
     and ids.detalle @> jsonb_build_array(jsonb_build_object('socioId', p_socio_id));

  update public.instructor_bajas_seguimiento ibs
     set alumnas_cautivas = (
       select jsonb_agg(case when x.e ->> 'socioId' = p_socio_id
                             then jsonb_set(x.e, '{nombre}', to_jsonb('Socia eliminada'::text))
                             else x.e end order by x.o)
         from jsonb_array_elements(ibs.alumnas_cautivas) with ordinality as x(e, o))
   where ibs.studio_id = p_studio_id
     and jsonb_typeof(ibs.alumnas_cautivas) = 'array'
     and ibs.alumnas_cautivas @> jsonb_build_array(jsonb_build_object('socioId', p_socio_id));

  -- 3. Mensajería y comunidad
  delete from public.conversaciones c
   where c.studio_id = p_studio_id
     and c.tipo in ('ALUMNA_MOSTRADOR', 'ALUMNA_INSTRUCTORA')
     and exists (select 1 from public.conversacion_participantes cp
                  where cp.conversacion_id = c.id and cp.socio_id = p_socio_id)
     and not exists (select 1 from public.conversacion_participantes cp
                      where cp.conversacion_id = c.id and cp.socio_id is not null and cp.socio_id <> p_socio_id);

  if v_auth is not null and not v_es_staff then
    update public.mensajes m
       set cuerpo = '[mensaje eliminado]'
     where m.studio_id = p_studio_id and m.remitente_auth_user_id = v_auth
       and m.cuerpo <> '[mensaje eliminado]';
  end if;

  delete from public.conversacion_participantes cp where cp.socio_id = p_socio_id;

  delete from public.comentarios_comunidad cc
   where cc.studio_id = p_studio_id
     and (cc.autor_id = p_socio_id or cc.socio_id = p_socio_id
          or (v_auth is not null and not v_es_staff and cc.autor_id = v_auth::text));
  delete from public.posts_comunidad pc
   where pc.studio_id = p_studio_id
     and (pc.autor_id = p_socio_id or (v_auth is not null and not v_es_staff and pc.autor_id = v_auth::text));
  if v_auth is not null and not v_es_staff then
    delete from public.post_likes pl where pl.studio_id = p_studio_id and pl.user_id = v_auth;
  end if;
  delete from public.post_evento_asistentes pea where pea.socio_id = p_socio_id;

  -- Denuncias y bloqueos de la app (20261005150100). Las que hizo ella: sin su ficha,
  -- su cuenta ni lo que contó. Las que tratan de algo suyo: sin su cuenta ni el relato
  -- (las de un contenido borrado arriba ya cayeron en cascada). La fila queda: es la
  -- constancia de que se moderó.
  update public.denuncias dn set socio_id = null, denunciante_auth_user_id = null, detalle = null
   where dn.studio_id = p_studio_id
     and (dn.socio_id = p_socio_id
          or (v_auth is not null and not v_es_staff and dn.denunciante_auth_user_id = v_auth));
  update public.denuncias dn set autor_auth_user_id = null, detalle = null
   where dn.studio_id = p_studio_id
     and v_auth is not null and not v_es_staff and dn.autor_auth_user_id = v_auth;

  -- 4. Gamificación
  delete from public.reward_redemptions t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.reward_history t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.reward_actions t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.credit_transactions t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.member_credits t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.achievement_history t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.achievement_progress t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.challenge_history t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.challenge_progress t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.reto_participaciones t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.socio_companeras t
   where t.studio_id = p_studio_id
     and (t.solicitante_id = p_socio_id or t.destinataria_id = p_socio_id or t.bloqueada_por = p_socio_id);

  -- 5. Operativa
  delete from public.plazas_fijas t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.solicitudes_plaza_fija t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.recuperaciones t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.socio_excepciones t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;
  delete from public.socio_tipos_clase_autorizados t where t.studio_id = p_studio_id and t.socio_id = p_socio_id;

  update public.citas ci set notas = null
   where ci.studio_id = p_studio_id and ci.socio_id = p_socio_id and ci.notas is not null;
  update public.citas ci set estado = 'CANCELADA'
   where ci.studio_id = p_studio_id and ci.socio_id = p_socio_id
     and ci.inicio > now() and ci.estado in ('PENDIENTE', 'CONFIRMADA');

  update public.valoraciones v set comentario = null
   where v.studio_id = p_studio_id and v.socio_id = p_socio_id and v.comentario is not null;

  update public.suscripciones su set estado = 'CANCELADA'
   where su.studio_id = p_studio_id and su.socio_id = p_socio_id and su.estado <> 'CANCELADA';

  -- 6. Dinero
  delete from public.penalizaciones pe
   where pe.studio_id = p_studio_id and pe.socio_id = p_socio_id and pe.recibo_id is null;
  select count(*) into v_pen_conservadas
    from public.penalizaciones pe
   where pe.studio_id = p_studio_id and pe.socio_id = p_socio_id;

  v_mandato_retenido :=
        exists (select 1 from public.mandatos_sepa ms
                 where ms.studio_id = p_studio_id and ms.socio_id = p_socio_id)
    and exists (select 1 from public.recibos r
                 where r.studio_id = p_studio_id and r.socio_id = p_socio_id
                   and r.metodo_cobro = 'SEPA' and r.estado in ('PENDIENTE', 'EN_CURSO'));
  if not v_mandato_retenido then
    delete from public.mandatos_sepa ms where ms.studio_id = p_studio_id and ms.socio_id = p_socio_id;
  end if;

  -- 7. Huellas globales y de su cuenta
  if v_email is not null and v_email not like 'borrado+%@anon.invalid' then
    v_email_libre :=
          not exists (select 1 from public.socios s2
                       where lower(s2.email) = v_email and s2.id <> p_socio_id and s2.borrado_en is null)
      and not exists (select 1 from public.instructores i2 where lower(i2.email) = v_email)
      and not exists (select 1 from public.studios st2 where lower(st2.email) = v_email);
    if v_email_libre then
      delete from public.email_rebotes er where er.email = v_email;
      delete from public.rate_limits rl where rl.bucket_key = 'otp-verify-email:' || v_email;
    end if;
  end if;

  if v_auth is not null and not v_es_staff then
    delete from public.push_subscription ps where ps.studio_id = p_studio_id and ps.user_id = v_auth;
    delete from public.notification_preference np where np.studio_id = p_studio_id and np.user_id = v_auth;
  end if;

  -- 8. La ficha (quedan como prueba solo fechas y origen de aceptación/consentimiento de salud)
  update public.socios s set
    nombre = 'Socia',
    apellidos = 'eliminada',
    email = 'borrado+' || p_socio_id || '@anon.invalid',
    telefono = null,
    nif = null,
    direccion = null,
    fecha_nacimiento = null,
    foto_url = null,
    avatar = null,
    auth_user_id = null,
    stripe_customer_id = null,
    stripe_payment_method_id = null,
    sepa_mandate_id = null,
    sepa_payment_method_id = null,
    tarjeta_marca = null,
    tarjeta_ultimos4 = null,
    tarjeta_exp_mes = null,
    tarjeta_exp_anio = null,
    tags = '{}',
    lead_stage = null,
    origen_lead = null,
    referido_por = null,
    usuario = null,
    campos_extra = '{}'::jsonb,
    visible_en_clase = false,
    objetivo_clases_mes = null,
    aceptacion_firma = null,
    aceptacion_version = null,
    aceptacion_por = null,
    consentimiento_salud_texto = null,
    consentimiento_salud_registrado_por = null,
    consentimiento_marketing_en = null,
    consentimiento_marketing_texto = null,
    consentimiento_marketing_por = null,
    activo = false,
    borrado_en = coalesce(s.borrado_en, now()),
    consentimiento_salud_revocado_en = coalesce(s.consentimiento_salud_revocado_en, now())
  where s.id = p_socio_id and s.studio_id = p_studio_id;

  -- 8b. Evidencia de consentimiento de salud (#1927; puede no existir aún). ⚠️ REVISIÓN LEGAL.
  if to_regclass('public.consentimientos_salud_eventos') is not null then
    execute 'update public.consentimientos_salud_eventos '
         || 'set firma = case when firma is null then null else ''[firma eliminada]'' end, actor_uid = null '
         || 'where studio_id = $1 and socio_id = $2 '
         || 'and ((firma is not null and firma <> ''[firma eliminada]'') or actor_uid is not null)'
      using p_studio_id, p_socio_id;
  end if;

  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'socios'
                and column_name = 'consentimiento_salud_registrado_por_uid') then
    execute 'update public.socios set consentimiento_salud_registrado_por_uid = null '
         || 'where id = $1 and studio_id = $2 and consentimiento_salud_registrado_por_uid is not null'
      using p_socio_id, p_studio_id;
  end if;

  -- 8c. Evidencia de aceptación del contrato (20260914150100; puede no existir aún). ⚠️ REVISIÓN LEGAL.
  if to_regclass('public.aceptaciones_contrato_eventos') is not null then
    execute 'update public.aceptaciones_contrato_eventos '
         || 'set firma = ''[firma eliminada]'', ip_hmac = null, user_agent = null, introducida_por = null, actor_uid = null '
         || 'where studio_id = $1 and socio_id = $2 '
         || 'and (firma <> ''[firma eliminada]'' or ip_hmac is not null or user_agent is not null '
         || 'or introducida_por is not null or actor_uid is not null)'
      using p_studio_id, p_socio_id;
  end if;

  -- 8c bis. Firmas de acuerdos al reservar (20261215120000; puede no existir aún). ⚠️ REVISIÓN LEGAL.
  if to_regclass('public.firmas_acuerdos') is not null then
    execute 'update public.firmas_acuerdos '
         || 'set trazo = ''[]''::jsonb, ip_hmac = null, user_agent = null '
         || 'where studio_id = $1 and socio_id = $2 '
         || 'and (trazo <> ''[]''::jsonb or ip_hmac is not null or user_agent is not null)'
      using p_studio_id, p_socio_id;
  end if;

  -- 8d. Historial de consentimiento de marketing (20260922004313; puede no
  -- existir aún). Se quedan cuándo, DAR/RETIRAR, origen y el texto aceptado o
  -- retirado (la prueba); se vacían IP y navegador. ⚠️ REVISIÓN LEGAL.
  if to_regclass('public.consentimientos_marketing_eventos') is not null then
    execute 'update public.consentimientos_marketing_eventos '
         || 'set ip_hmac = null, user_agent = null '
         || 'where studio_id = $1 and socio_id = $2 '
         || 'and (ip_hmac is not null or user_agent is not null)'
      using p_studio_id, p_socio_id;
  end if;

  -- 9. Registro
  insert into public.supresiones as sp (studio_id, socio_id, auth_user_id, ejecutada_en, ejecutada_por, origen)
  values (p_studio_id, p_socio_id, v_auth, now(), p_ejecutada_por, p_origen)
  on conflict (studio_id, socio_id) do update
     set reaplicada_en = now(),
         auth_user_id = coalesce(sp.auth_user_id, excluded.auth_user_id),
         ejecutada_en = coalesce(sp.ejecutada_en, excluded.ejecutada_en),
         ejecutada_por = coalesce(sp.ejecutada_por, excluded.ejecutada_por);

  return jsonb_build_object(
    'socio_id', p_socio_id,
    'documentos_storage_paths', to_jsonb(v_docs),
    'mandato_sepa_retenido', v_mandato_retenido,
    'penalizaciones_conservadas', v_pen_conservadas,
    'cuenta_es_staff_del_estudio', v_es_staff
  );
end;
$function$;

comment on function public.anonimizar_socio(text, text, uuid, text) is
  'Supresión RGPD completa de una socia (idempotente). Solo service_role. Clasificación en lib/socios/supresion-clasificacion.ts.';

revoke all on function public.anonimizar_socio(text, text, uuid, text) from public;
revoke all on function public.anonimizar_socio(text, text, uuid, text) from anon;
revoke all on function public.anonimizar_socio(text, text, uuid, text) from authenticated;
grant execute on function public.anonimizar_socio(text, text, uuid, text) to service_role;

do $$
begin
  if has_function_privilege('anon', 'public.anonimizar_socio(text, text, uuid, text)', 'EXECUTE') then
    raise exception 'anon puede ejecutar anonimizar_socio';
  end if;
  if has_function_privilege('authenticated', 'public.anonimizar_socio(text, text, uuid, text)', 'EXECUTE') then
    raise exception 'authenticated puede ejecutar anonimizar_socio: cualquier sesión borraría socias ajenas';
  end if;
  if not has_function_privilege('service_role', 'public.anonimizar_socio(text, text, uuid, text)', 'EXECUTE') then
    raise exception 'service_role no puede ejecutar anonimizar_socio: la ruta de baja se quedaría sin supresión';
  end if;
end
$$;
