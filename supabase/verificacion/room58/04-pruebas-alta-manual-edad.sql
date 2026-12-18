\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
-- Datos ficticios. A tiene «no admitir menores» activado; B no. Aplicar antes la migración 20261218120300.
insert into studios values ('A','Estudio A'),('B','Estudio B');
update studios set politica_bloquear_menores=true where id='A';
insert into perfiles values ('00000000-0000-0000-0000-00000000000a','A','PROPIETARIO'),('00000000-0000-0000-0000-00000000000b','B','PROPIETARIO');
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

select '## ALTA MANUAL (equipo, navegador) con la política ACTIVA (estudio A)';
select 'A1 sin fecha y sin confirmación -> '||pg_temp.intenta('authenticated',:'ua',$$insert into socios (id,studio_id,nombre,fecha_nacimiento) values ('a1','A','Ficticia',null)$$);
select 'A2 sin fecha, equipo dice «menor» -> '||pg_temp.intenta('authenticated',:'ua',$$insert into socios (id,studio_id,nombre,fecha_nacimiento,campos_extra) values ('a2','A','Ficticia',null,'{"__edad_declarada_equipo":false}')$$);
select 'A3 sin fecha, equipo confirma 18+ -> '||pg_temp.intenta('authenticated',:'ua',$$insert into socios (id,studio_id,nombre,fecha_nacimiento,campos_extra) values ('a3','A','Ficticia',null,'{"__edad_declarada_equipo":true,"color":"azul"}')$$);
select 'A4 fecha de menor (2015) aunque confirme -> '||pg_temp.intenta('authenticated',:'ua',$$insert into socios (id,studio_id,nombre,fecha_nacimiento,campos_extra) values ('a4','A','Ficticia',date '2015-01-01','{"__edad_declarada_equipo":true}')$$);
select 'A5 fecha de mayor (1990), sin confirmación -> '||pg_temp.intenta('authenticated',:'ua',$$insert into socios (id,studio_id,nombre,fecha_nacimiento) values ('a5','A','Ficticia',date '1990-01-01')$$);
select 'A6 la confirmación NO se guarda: fichas con la clave en campos_extra = '||(select count(*) from socios where campos_extra ? '__edad_declarada_equipo')||'; campos_extra de a3 = '||(select campos_extra::text from socios where id='a3');
select 'A7 fichas creadas en A (esperado a3 y a5): '||coalesce(string_agg(id,',' order by id),'-') from socios where studio_id='A';

select '## Política APAGADA (estudio B): sin cambios';
select 'B1 sin fecha y sin confirmación -> '||pg_temp.intenta('authenticated',:'ub',$$insert into socios (id,studio_id,nombre,fecha_nacimiento) values ('b1','B','Ficticia',null)$$);
select 'B2 fecha 2015 -> '||pg_temp.intenta('authenticated',:'ub',$$insert into socios (id,studio_id,nombre,fecha_nacimiento) values ('b2','B','Ficticia',date '2015-01-01')$$);
select 'B3 confirmación enviada de más -> '||pg_temp.intenta('authenticated',:'ub',$$insert into socios (id,studio_id,nombre,fecha_nacimiento,campos_extra) values ('b3','B','Ficticia',null,'{"__edad_declarada_equipo":false}')$$);

select '## Servidor (service_role) en A: la regla la aplica el código de la ruta, no este trigger';
select 'S1 sin fecha -> '||pg_temp.intenta('service_role',:'sr',$$insert into socios (id,studio_id,nombre,fecha_nacimiento) values ('s1','A','Ficticia',null)$$);
select 'S2 fecha 2015 -> '||pg_temp.intenta('service_role',:'sr',$$insert into socios (id,studio_id,nombre,fecha_nacimiento) values ('s2','A','Ficticia',date '2015-01-01')$$);
select 'E1 editar nombre de ficha antigua en A (sin fecha) -> '||pg_temp.intenta('authenticated',:'ua',$$update socios set nombre='x' where id='s1'$$);
