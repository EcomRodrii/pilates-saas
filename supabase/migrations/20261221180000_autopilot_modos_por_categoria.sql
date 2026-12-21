-- Rendimiento · Autopilot por categoría (21-dic-2026).
--
-- Hasta ahora el piloto se configuraba por CANAL (`tipos_permitidos`: email,
-- WhatsApp) más un interruptor para los descuentos. La propietaria decide ahora
-- qué puede hacer solo por CATEGORÍA de lo que se le escribe a una clienta, con
-- tres modos:
--   NO          Autopilot ni lo hace ni lo propone (la recomendación sigue en
--               Oportunidades para que la haga ella).
--   APROBACION  Lo prepara y espera su visto bueno.
--   AUTO        Lo hace solo, dentro de los límites de siempre (tope diario,
--               días entre mensajes, solo alta confianza).
--
-- Las cuatro categorías configurables: seguimientos y recordatorios, invitar a
-- clases flojas, escribir a clientas en riesgo, ofertas (cualquier mensaje que
-- regala algo). Los cobros y avisos de deuda NO son una columna: son «nunca»,
-- y eso lo impone el código (lib/decision/autonomia.ts), no un valor guardado
-- que se pudiera cambiar.
--
-- `tipos_permitidos` sigue siendo los canales; `descuentos_automaticos` se
-- conserva como REFLEJO de `modo_ofertas = 'AUTO'` y lo impone el trigger de
-- abajo, también frente a una versión anterior del código que aún escriba solo
-- `descuentos_automaticos` (el orden migración → despliegue deja esa ventana).
-- Ese valor heredado solo puede RESTRINGIR: un `false` baja ofertas de AUTO a
-- APROBACION; un `true` no sube nada (una pestaña cargada antes de que otra
-- pusiera ofertas en «No permitido» no puede volver a abrirlas).
--
-- Relleno: nadie gana permisos que no tenía. Ofertas en AUTO solo si ya dejaba
-- salir descuentos solos; clientas en riesgo en AUTO solo si el piloto estaba
-- encendido con el email permitido (la reactivación, lo único de esa categoría
-- que ya salía solo). Todo lo demás, con su aprobación.

alter table public.decision_autonomia_config
  add column if not exists modo_seguimientos text not null default 'APROBACION'
    constraint decision_autonomia_modo_seguimientos_check check (modo_seguimientos in ('NO', 'APROBACION', 'AUTO')),
  add column if not exists modo_invitar_clases text not null default 'APROBACION'
    constraint decision_autonomia_modo_invitar_clases_check check (modo_invitar_clases in ('NO', 'APROBACION', 'AUTO')),
  add column if not exists modo_riesgo text not null default 'APROBACION'
    constraint decision_autonomia_modo_riesgo_check check (modo_riesgo in ('NO', 'APROBACION', 'AUTO')),
  add column if not exists modo_ofertas text not null default 'APROBACION'
    constraint decision_autonomia_modo_ofertas_check check (modo_ofertas in ('NO', 'APROBACION', 'AUTO'));

update public.decision_autonomia_config
   set modo_ofertas = 'AUTO'
 where descuentos_automaticos;

update public.decision_autonomia_config
   set modo_riesgo = 'AUTO'
 where activa and 'ENVIAR_EMAIL' = any (tipos_permitidos);

comment on column public.decision_autonomia_config.modo_seguimientos is
  'Autopilot: seguimientos y recordatorios (leads, pruebas, bonos por renovar). NO | APROBACION | AUTO.';
comment on column public.decision_autonomia_config.modo_invitar_clases is
  'Autopilot: invitar a clientas a una clase floja (Llenar clases). NO | APROBACION | AUTO.';
comment on column public.decision_autonomia_config.modo_riesgo is
  'Autopilot: escribir a clientas en riesgo de dejar de venir. NO | APROBACION | AUTO.';
comment on column public.decision_autonomia_config.modo_ofertas is
  'Autopilot: mensajes que regalan algo (código de descuento, clase de cortesía). NO | APROBACION | AUTO. Manda sobre la categoría del mensaje: el modo efectivo es el más restrictivo de los dos.';

-- El reflejo, impuesto en la base de datos (ver cabecera).
create or replace function public.autopilot_descuentos_reflejo_de_ofertas()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $$
begin
  if tg_op = 'UPDATE'
     and new.modo_ofertas is not distinct from old.modo_ofertas
     and new.descuentos_automaticos is distinct from old.descuentos_automaticos
     and new.descuentos_automaticos is false
     and new.modo_ofertas = 'AUTO' then
    -- Código anterior apagando los descuentos: se respeta, porque restringe.
    new.modo_ofertas := 'APROBACION';
  end if;
  -- Nunca dice más que el modo: un `true` heredado sin modo AUTO se queda en false.
  new.descuentos_automaticos := (new.modo_ofertas = 'AUTO');
  return new;
end;
$$;

revoke all on function public.autopilot_descuentos_reflejo_de_ofertas() from public, anon, authenticated;

drop trigger if exists autopilot_descuentos_reflejo_de_ofertas on public.decision_autonomia_config;
create trigger autopilot_descuentos_reflejo_de_ofertas
  before insert or update on public.decision_autonomia_config
  for each row execute function public.autopilot_descuentos_reflejo_de_ofertas();
