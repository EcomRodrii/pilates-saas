-- I-016: clase fija con una cuota repartida por actividad. Apagado por defecto en cada tarifa: sin encenderlo, nada cambia
-- (las clases fijas ya guardadas no empiezan a gastar la bolsa). Requiere 20261223110000.
--
-- Encendido: cada fecha se apunta a la bolsa de su actividad, por orden de fecha; la que no tiene saldo NO se crea (no ocupa
-- aforo ni se anuncia como confirmada) y se vuelve a intentar en la siguiente pasada. Nunca gasta un bono.

alter table public.planes_tarifa add column if not exists plaza_fija_con_reparto boolean not null default false;

comment on column public.planes_tarifa.plaza_fija_con_reparto is
  'Cuota con reparto: sus clientas pueden tener clase fija y cada fecha gasta de la bolsa de su actividad.';

do $mig$
declare
  c record;
  v_def text;
  v_veces int;
begin
  for c in
    select * from (values
      (1, 'public.cuota_cubre_plaza_fija(text,text,text,date,boolean)',
          $a$and pt.reparto_sesiones is null$a$,
          $n$and (pt.reparto_sesiones is null or (pt.plaza_fija_con_reparto and exists (
      select 1 from jsonb_array_elements(pt.reparto_sesiones) as g where (g -> 'tipos') ? p_tipo_clase_id)))$n$, 1),
      -- La clase fija solo pasa por la bolsa si ninguna cuota normal la cubre y la repartida lo tiene encendido.
      (2, 'public.vincular_cuota_reparto()',
          $a$if tg_op = 'INSERT' and new.id like 'res-pf-%' then
    return new;
  end if;$a$,
          $n$if tg_op = 'INSERT' and new.id like 'res-pf-%' and not exists (
    select 1 from public.suscripciones as s
      join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
     where s.studio_id = new.studio_id and s.socio_id = new.socio_id and s.estado = 'ACTIVA'
       and p.reparto_sesiones is not null and p.plaza_fija_con_reparto
  ) then
    return new;
  end if;
  if tg_op = 'INSERT' and new.id like 'res-pf-%' and exists (
    select 1 from public.sesiones as ss
      join public.suscripciones as s on s.studio_id = ss.studio_id and s.socio_id = new.socio_id and s.estado = 'ACTIVA'
      join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
     where ss.id = new.sesion_id and ss.studio_id = new.studio_id and p.tipo = 'MENSUAL' and p.reparto_sesiones is null
       and (s.fecha_fin is null or s.fecha_fin >= public.hoy_estudio())
       and public.plan_cubre_tipo_clase(p.id, ss.tipo_clase_id)
  ) then
    return new;
  end if;$n$, 1),
      -- Sin saldo, la fecha de una clase fija se salta: una excepción tumbaría el lote entero.
      (3, 'public.vincular_cuota_reparto()',
          $a$elsif v.suscripcion_id is null then$a$,
          $n$elsif v.suscripcion_id is null and tg_op = 'INSERT' and new.id like 'res-pf-%' then
    return null;
  elsif v.suscripcion_id is null then$n$, 1),
      -- El saldo se reparte por orden de fecha.
      (4, 'public.materializar_plazas_fijas_interno(integer,text,text[])',
          $a$where rn <= huecos;$a$,
          $n$where rn <= huecos
  order by (select s9.inicio from sesiones s9 where s9.id = candidatas.sesion_id);$n$, 1)
    ) as t(n, firma, antes, ahora, veces)
    order by n
  loop
    v_def := pg_get_functiondef(c.firma::regprocedure);
    if position(c.ahora in v_def) > 0 then
      continue;
    end if;
    v_veces := (length(v_def) - length(replace(v_def, c.antes, ''))) / length(c.antes);
    if v_veces <> c.veces then
      raise exception 'parche % sobre %: esperaba % apariciones y hay %', c.n, c.firma, c.veces, v_veces;
    end if;
    execute replace(v_def, c.antes, c.ahora);
  end loop;
end
$mig$;
