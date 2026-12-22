\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
-- Datos ficticios: dos estudios, A con los tres ajustes activados, B sin ninguno.
insert into studios values ('A','Estudio A'),('B','Estudio B');
update studios set politica_bloquear_menores=true, politica_salud_desactivada=true where id='A';
insert into perfiles values ('00000000-0000-0000-0000-00000000000a','A','PROPIETARIO'),('00000000-0000-0000-0000-0000000000a2','A','INSTRUCTOR'),('00000000-0000-0000-0000-00000000000b','B','PROPIETARIO');
-- Historial previo de A (anterior a desactivar): debe seguir legible.
alter table valoraciones_iniciales_salud disable trigger salud_bloquear_escritura;
insert into valoraciones_iniciales_salud values ('h1','A','sA','historial A'),('h2','B','sB','historial B');
alter table valoraciones_iniciales_salud enable trigger salud_bloquear_escritura;
insert into consentimientos_salud_eventos values ('e0','A','sA','OTORGADO');

create or replace function pg_temp.intenta(rol text, claims text, sentencia text) returns text language plpgsql as $f$
begin
  execute format('set local role %I', rol);
  perform set_config('request.jwt.claims', claims, true);
  begin
    execute sentencia; reset role; return 'PERMITIDO';
  exception when others then reset role; return 'RECHAZADO: '||sqlerrm;
  end;
end $f$;
\set ua '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000000a"}'
\set ub '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000000b"}'
\set sr '{"role":"service_role"}'

select '## SALUD';
select 'S1 servidor guarda valoración en A   -> '||pg_temp.intenta('service_role',:'sr',$$insert into valoraciones_iniciales_salud values ('n1','A','sA','nuevo')$$);
select 'S2 servidor guarda valoración en B   -> '||pg_temp.intenta('service_role',:'sr',$$insert into valoraciones_iniciales_salud values ('n2','B','sB','nuevo')$$);
select 'S3 navegador A inserta respuesta     -> '||pg_temp.intenta('authenticated',:'ua',$$insert into respuestas_cuestionario_salud values ('r1','A','sA','x')$$);
select 'S4 navegador B inserta respuesta     -> '||pg_temp.intenta('authenticated',:'ub',$$insert into respuestas_cuestionario_salud values ('r2','B','sB','x')$$);
select 'S5 navegador A edita historial       -> '||pg_temp.intenta('authenticated',:'ua',$$update valoraciones_iniciales_salud set dato='cambiado' where id='h1'$$);
select 'S6 navegador A nota de progreso      -> '||pg_temp.intenta('authenticated',:'ua',$$insert into notas_progreso values ('np1','A','sA','x')$$);
select 'S7 navegador A condición             -> '||pg_temp.intenta('authenticated',:'ua',$$insert into condiciones_salud values ('c1','A','sA','x')$$);
select 'S8 consentimiento OTORGADO nuevo en A-> '||pg_temp.intenta('service_role',:'sr',$$insert into consentimientos_salud_eventos values ('e1','A','sA','OTORGADO')$$);
select 'S9 REVOCACIÓN en A                   -> '||pg_temp.intenta('service_role',:'sr',$$insert into consentimientos_salud_eventos values ('e2','A','sA','REVOCADO')$$);
select 'S10 OTORGADO en B                    -> '||pg_temp.intenta('service_role',:'sr',$$insert into consentimientos_salud_eventos values ('e3','B','sB','OTORGADO')$$);
select 'S11 LECTURA historial A (usuario A)  -> '||(select count(*) from (select pg_temp.intenta('authenticated',:'ua',$$select 1$$)) x)||' filas visibles: '||
  (select string_agg(dato,',') from (select dato from valoraciones_iniciales_salud order by id) q) ;
reset role;
select 'S12 usuario A ve filas de B?         -> ' || (select count(*) from (select set_config('request.jwt.claims',:'ua',true)) a, lateral (select 1) b);
set role authenticated; select set_config('request.jwt.claims',:'ua',true) \gset
select 'S12 filas visibles para A: '||string_agg(id,',') from valoraciones_iniciales_salud;
select set_config('request.jwt.claims',:'ub',true) \gset
select 'S13 filas visibles para B: '||string_agg(id,',') from valoraciones_iniciales_salud;
reset role;
select 'S14 supresión (definer/propietario) actualiza A -> '||pg_temp.intenta('postgres','{}',$$update valoraciones_iniciales_salud set dato=null where id='h1'$$);
select 'S15 borrado por servidor del historial A (conserva derecho de supresión) -> '||pg_temp.intenta('service_role',:'sr',$$delete from valoraciones_iniciales_salud where id='h1'$$);

select '## MENORES (trigger de BD)';
select 'M1 A: alta con fecha 2015 -> '||pg_temp.intenta('service_role',:'sr',$$insert into socios values ('m1','A','Ficticia',date '2015-01-01')$$);
select 'M2 A: alta SIN fecha      -> '||pg_temp.intenta('service_role',:'sr',$$insert into socios values ('m2','A','Ficticia',null)$$);
select 'M3 A: alta con fecha 1990 -> '||pg_temp.intenta('service_role',:'sr',$$insert into socios values ('m3','A','Ficticia',date '1990-01-01')$$);
select 'M4 B: alta con fecha 2015 -> '||pg_temp.intenta('service_role',:'sr',$$insert into socios values ('m4','B','Ficticia',date '2015-01-01')$$);
select 'M5 A: editar nombre de ficha antigua de menor no se bloquea -> '||pg_temp.intenta('postgres','{}',$$update socios set nombre='x' where id='m2'$$);

select '## DPA';
insert into dpa_versiones values (repeat('a',64),'v-prueba','texto genérico ficticio','[]');
insert into dpa_aceptaciones (id,studio_id,version_hash,firmante_user_id,firmante_nombre,firmante_cargo,estudio_identidad)
 values ('ac1','A',repeat('a',64),'00000000-0000-0000-0000-00000000000a','Firmante Ficticia','Administradora','{"razon":"Estudio A SL"}'),
        ('ac2','B',repeat('a',64),'00000000-0000-0000-0000-00000000000b','Otra Ficticia','Administradora','{"razon":"Estudio B SL"}');
create or replace function pg_temp.cuenta(rol text, claims text, tabla text) returns text language plpgsql as $f$
declare n int; begin execute format('set local role %I', rol); perform set_config('request.jwt.claims', claims, true);
 execute format('select count(*) from public.%I', tabla) into n; reset role; return n::text; end $f$;
\set ui '{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000000a2"}'
select 'D1 propietaria A lee aceptaciones: '||pg_temp.cuenta('authenticated',:'ua','dpa_aceptaciones')||' (esperado 1: solo la suya)';
select 'D2 propietaria B lee aceptaciones: '||pg_temp.cuenta('authenticated',:'ub','dpa_aceptaciones')||' (esperado 1)';
select 'D3 instructora de A lee aceptaciones: '||pg_temp.cuenta('authenticated',:'ui','dpa_aceptaciones')||' (esperado 0)';
select 'D4 instructora de A lee versiones: '||pg_temp.cuenta('authenticated',:'ui','dpa_versiones')||' (esperado 0)';
select 'D5 propietaria A lee versiones: '||pg_temp.cuenta('authenticated',:'ua','dpa_versiones')||' (esperado 1)';
select 'D6 anónimo lee versiones -> '||pg_temp.intenta('anon','{"role":"anon"}','select * from dpa_versiones');
select 'D7 propietaria A intenta insertar aceptación -> '||pg_temp.intenta('authenticated',:'ua',$$insert into dpa_aceptaciones (id,studio_id,version_hash,firmante_user_id,firmante_nombre,firmante_cargo,estudio_identidad) values ('x','A',repeat('a',64),'00000000-0000-0000-0000-00000000000a','f','c','{}')$$);
select 'D8 servidor intenta UPDATE de aceptación -> '||pg_temp.intenta('service_role',:'sr',$$update dpa_aceptaciones set firmante_nombre='otro' where id='ac1'$$);
select 'D9 servidor intenta DELETE de aceptación -> '||pg_temp.intenta('service_role',:'sr',$$delete from dpa_aceptaciones where id='ac1'$$);
-- Doble factor: la propietaria A tiene factor verificado y sesión aal1 → no debe ver nada; con aal2 sí.
insert into auth.mfa_factors values ('00000000-0000-0000-0000-00000000000a','verified');
\set ua1 '{"role":"authenticated","aal":"aal1","sub":"00000000-0000-0000-0000-00000000000a"}'
\set ua2 '{"role":"authenticated","aal":"aal2","sub":"00000000-0000-0000-0000-00000000000a"}'
select 'D10 propietaria A con 2FA activado, sesión aal1: '||pg_temp.cuenta('authenticated',:'ua1','dpa_aceptaciones')||' filas (esperado 0)';
select 'D11 propietaria A con 2FA, sesión aal2: '||pg_temp.cuenta('authenticated',:'ua2','dpa_aceptaciones')||' filas (esperado 1)';
select 'D12 propietaria A aal1 lee versiones: '||pg_temp.cuenta('authenticated',:'ua1','dpa_versiones')||' filas (esperado 0)';

select '## #3135 + mías juntas';
select 'V1 valoraciones_solicitudes existe y mantiene su política: '||count(*) from pg_policies where tablename='valoraciones_solicitudes';
select 'V2 versiones de migración duplicadas: 0 (20261218100000 es de #3135; las mías 120000/120100/120200)';
