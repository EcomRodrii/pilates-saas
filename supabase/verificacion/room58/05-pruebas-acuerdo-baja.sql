\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
-- ENSAYO TÉCNICO con datos ficticios. NO es la aprobación del acuerdo real: la versión sembrada aquí es un texto de
-- prueba sin valor jurídico, y no hay versión publicada en ningún entorno real.
-- Aplicar antes 01 y las migraciones 120000-120300. Las columnas de `studios` que añade este script ya existen en la
-- base real; el esquema mínimo simulado no las trae.
alter table studios add column razon_social text, add column nif text, add column direccion text,
  add column contrato_terminado_en timestamptz, add column subscription_status text;
insert into studios (id,nombre,razon_social,nif,direccion) values
 ('A','Estudio de prueba A','Estudio Ficticio A SL','B00000000','Calle Inventada 1, Ciudad Ficticia'),
 ('B','Estudio de prueba B','Estudio Ficticio B SL','B11111111','Calle Inventada 2, Ciudad Ficticia');
insert into perfiles values ('00000000-0000-0000-0000-00000000000a','A','PROPIETARIO'),('00000000-0000-0000-0000-00000000000b','B','PROPIETARIO');
create or replace function pg_temp.intenta(rol text, claims text, sentencia text) returns text language plpgsql as $f$
begin
  execute format('set local role %I', rol);
  perform set_config('request.jwt.claims', claims, true);
  begin execute sentencia; reset role; return 'PERMITIDO';
  exception when others then reset role; return 'RECHAZADO ('||sqlstate||'): '||sqlerrm; end;
end $f$;
create or replace function pg_temp.cuenta(rol text, claims text, consulta text) returns text language plpgsql as $f$
declare r text;
begin
  execute format('set local role %I', rol);
  perform set_config('request.jwt.claims', claims, true);
  execute consulta into r; reset role; return r;
end $f$;
grant update, delete on studios to service_role; -- el esquema mínimo solo concedía SELECT
\set ua '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000000a","aal":"aal2"}'
\set ub '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000000b","aal":"aal2"}'
\set sr '{"role":"service_role"}'

select '## 1. SIN versión publicada';
select 'V0 versiones publicadas = '||count(*)||' (la ruta responde SIN_VERSION_PUBLICADA y no inserta nada)' from dpa_versiones;
select 'V1 aceptación contra una huella inexistente -> '||pg_temp.intenta('service_role',:'sr',$$insert into dpa_aceptaciones (id,studio_id,version_hash,firmante_user_id,firmante_nombre,firmante_cargo,estudio_identidad) values ('dpa-x','A',repeat('0',64),'00000000-0000-0000-0000-00000000000a','Ana Ficticia','Admin','{}')$$);
select 'V2 aceptaciones registradas = '||count(*) from dpa_aceptaciones;

select '## 2. Se siembra una versión CLARAMENTE FICTICIA y A acepta';
insert into dpa_versiones (hash,version,texto,subencargados) values
 (encode(sha256(convert_to(E'*** TEXTO DE ENSAYO SIN VALOR JURÍDICO ***\nCláusula ficticia 1: «ñandú» y €.\nCláusula ficticia 2.','UTF8')),'hex'),
  'ENSAYO-0.0-no-vigente-no-juridico',
  E'*** TEXTO DE ENSAYO SIN VALOR JURÍDICO ***\nCláusula ficticia 1: «ñandú» y €.\nCláusula ficticia 2.',
  '[{"proveedor":"Proveedor ficticio","finalidad":"ensayo","ubicacion":"sin verificar","garantia":"sin verificar"}]'::jsonb);
select 'A1 propietaria A (2FA) ve versiones: '||pg_temp.cuenta('authenticated',:'ua',$$select count(*) from dpa_versiones$$);
select 'A2 aceptar (servidor, identidad leída de la ficha de A) -> '||pg_temp.intenta('service_role',:'sr',$$
  insert into dpa_aceptaciones (id,studio_id,version_hash,firmante_user_id,firmante_nombre,firmante_cargo,estudio_identidad,ip_huella,user_agent)
  select 'dpa-ensayo-0001','A',(select hash from dpa_versiones),'00000000-0000-0000-0000-00000000000a','Ana Ficticia','Administradora',
         jsonb_build_object('nombre',nombre,'razonSocial',razon_social,'nif',nif,'direccion',direccion),'huella-ficticia','ua-ficticio' from studios where id='A'$$);
select 'A3 segunda aceptación de la misma versión por A -> '||pg_temp.intenta('service_role',:'sr',$$insert into dpa_aceptaciones (id,studio_id,version_hash,firmante_user_id,firmante_nombre,firmante_cargo,estudio_identidad) select 'dpa-ensayo-0002','A',hash,'00000000-0000-0000-0000-00000000000a','Ana Ficticia','Administradora','{}' from dpa_versiones$$);
select 'A4 A lee su aceptación: '||pg_temp.cuenta('authenticated',:'ua',$$select count(*) from dpa_aceptaciones$$);
select 'A5 B lee aceptaciones de otros estudios (esperado 0): '||pg_temp.cuenta('authenticated',:'ub',$$select count(*) from dpa_aceptaciones$$);

select '## 3. BAJA LÓGICA del estudio A: la evidencia se conserva y el estudio no se borra';
select 'B1 baja lógica (contrato terminado) -> '||pg_temp.intenta('service_role',:'sr',$$update studios set subscription_status='canceled', contrato_terminado_en=now() where id='A'$$);
select 'B2 aceptación tras la baja: '||count(*)||' · estudio A sigue: '||(select count(*) from studios where id='A') from dpa_aceptaciones where studio_id='A';
select 'B3 borrar el estudio A -> '||pg_temp.intenta('service_role',:'sr',$$delete from studios where id='A'$$);
select 'B4 modificar la aceptación -> '||pg_temp.intenta('service_role',:'sr',$$update dpa_aceptaciones set firmante_nombre='otro' where id='dpa-ensayo-0001'$$);
select 'B5 borrar la aceptación -> '||pg_temp.intenta('service_role',:'sr',$$delete from dpa_aceptaciones where id='dpa-ensayo-0001'$$);
select 'B6 borrar la versión aceptada -> '||pg_temp.intenta('service_role',:'sr',$$delete from dpa_versiones$$);
select 'B7 tras todo: estudio A '||(select count(*) from studios where id='A')||', aceptaciones '||(select count(*) from dpa_aceptaciones)||', versiones '||(select count(*) from dpa_versiones);

\pset tuples_only on
\t on
select jsonb_build_object('version',to_jsonb(v)-'hash'||jsonb_build_object('hash',v.hash),'aceptacion',to_jsonb(a))::text
  from dpa_aceptaciones a join dpa_versiones v on v.hash=a.version_hash where a.id='dpa-ensayo-0001' \g dpa-fila.json
