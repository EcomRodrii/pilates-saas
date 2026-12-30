# Conciliar ejecuciones antiguas y trabajos muertos

Todo sale de Supabase y de Resend. Inngest no guarda nada que haga falta: con la cola
solo ve `cola/tick` y contadores, y Sentry recibe el id del trabajo, sin datos.

**Permisos:** las consultas marcadas «lectura» no cambian nada. Las de «escritura», y
cualquier consulta contra producción, necesitan permiso expreso. Aquí nada envía por sí
solo salvo **reactivar** (C).

## A. Envíos sin confirmar (lote 1, con o sin cola)

`scripts/conciliar-valoraciones.ts` lista y anota; ver
[valoraciones-envio.md](valoraciones-envio.md). Se hace **antes** que B y C.

## Recuperar sin reenviar

1. No repetir ejecuciones en Inngest (ni Replay ni Rerun). El barrido siguiente (cada 10 min) recoge solo las
   clases sin marcar y de las últimas 48 h.
2. Resolver lo abierto en A: el guion anota, nunca envía.
3. Ante la duda sobre un correo, mirar Resend. Sin constancia de rechazo, no se reenvía.
4. No liberar a mano `valoracion_pedida_en`, `correo_enviado_en` ni filas de
   `webhook_events`: cualquiera de las tres puede provocar un segundo envío.

## B. Ejecuciones de la versión anterior

- **Aún en marcha al desplegar el lote 1:** siguen con el código nuevo; el primer envío
  no guardado queda por conciliar y aparece en A.
- **Ya terminadas o falladas antes:** no dejaron constancia en `webhook_events`. Su
  clase está marcada, así que nada se reenvía. **No hace falta** abrirlas, repetirlas ni
  relanzarlas en Inngest.

Para dimensionarlas (lectura; `:desde` y `:hasta` acotan hasta el despliegue):

```sql
-- conciliar:antiguas
select studio_id, date_trunc('day', creada_en) as dia,
       count(*) filter (where correo_enviado_en is null)     as sin_reclamo,
       count(*) filter (where correo_enviado_en is not null) as con_reclamo
  from public.valoraciones_solicitudes
 where canal = 'CORREO' and estado = 'PENDIENTE' and creada_en >= :desde and creada_en < :hasta
 group by 1, 2 order by 1, 2;
```

Lo que significa, sin suponer más:

| Grupo | Qué se sabe |
|---|---|
| `sin_reclamo` | **No significa «pendiente de enviar».** Puede que no tocara correo (sin dirección, correo apagado en el estudio o ya avisada por push), que no se intentara o que fallara y se soltara. Si Resend aceptó y la respuesta se perdió, también está aquí |
| `con_reclamo` | Se reclamó antes de enviar. Normalmente salió; una caída a mitad se ve igual |

La base no puede distinguirlos: solo Resend, por fecha y destinatario. No se reenvía ni
se toca la marca.

## C. Trabajos muertos (solo si la cola llegó a encenderse)

```sql
-- conciliar:muertos  (lectura; sin clave ni carga)
select id, codigo_error, creada_en, caducada_en, retener_hasta, recuento, (select count(*) from jsonb_object_keys(pasos)) as pasos_hechos
  from public.cola_tareas where estado = 'muerta' order by creada_en;
```

| `codigo_error` | Qué pasó | Qué hacer |
|---|---|---|
| `por_conciliar` | Recorrió todo; algún correo no consta | Resolverlo en A y **cerrar** |
| `paso_fallido` | Un paso falló en todos sus intentos | Corregir la causa (Sentry, por id) y **reactivar** o **cerrar** |
| `sin_intentos` | El proceso murió una y otra vez sin avanzar | Igual |

Sus clases ya están marcadas: una tarea nueva del mismo estudio no las recoge.

Una `por_conciliar` puede no tener ya nada en A (la supresión borra la constancia) y no se
cierra sola: si en A no queda nada abierto de ese estudio, **cerrarla**.

**Cerrar** (escritura): no envía y borra carga y resultados.

```sql
-- conciliar:cerrar
update public.cola_tareas set estado = 'hecha', carga = '{}', pasos = '{}', clave = case when position('@' in clave) > 0 then clave else id::text end
 where id = :id and estado = 'muerta';
```

**Reactivar** (escritura, **puede enviar avisos y correos**): sigue desde los pasos
guardados, volviendo a mirar ficha y oposición. Pasadas 23 h, lo que quedó a medias va
a «por conciliar»; lo que nunca se intentó sale, tarde. Si la clase ya es vieja, cerrar.

```sql
-- conciliar:reactivar
update public.cola_tareas set estado = 'pendiente', intentos = 0, codigo_error = null, disponible_en = now()
 where id = :id and estado = 'muerta' and caducada_en is null and codigo_error in ('paso_fallido', 'sin_intentos');
```

Una tarea caducada no se puede reactivar. Una clienta suprimida ya no está en los pasos,
así que reactivar no le envía nada.

Si ya hay una tarea viva de ese estudio, la base rechaza la reactivación: esperar a que
termine. Hace falta `COLA_VALORACIONES` en `on` o `drenar` y algo que despierte la cola.

## Retener una tarea (escritura)

Solo con una incidencia o reclamación abierta, y siempre con fecha de fin.

```sql
-- conciliar:retener
update public.cola_tareas set retener_hasta = now() + interval '30 days', retener_motivo = 'incidencia'
 where id = :id and estado = 'muerta' and caducada_en is null;
```
