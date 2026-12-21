\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
-- Datos ficticios. Dos estudios; el mandato de A se modifica de varias formas.
insert into studios values ('A','Estudio A'),('B','Estudio B');
insert into perfiles values ('00000000-0000-0000-0000-00000000000a','A','PROPIETARIO'),('00000000-0000-0000-0000-00000000000b','B','PROPIETARIO');
create or replace function pg_temp.est(p text) returns text language sql as $$
  select format('v%s evid=%s evid_v=%s vigente=%s', datos_version, coalesce(evidencia_tipo,'-'), coalesce(evidencia_datos_version::text,'-'),
         (evidencia_tipo is not null and evidencia_datos_version = datos_version)) from mandatos_sepa where id = p $$;

select '## 1. Alta con evidencia';
insert into mandatos_sepa (id,studio_id,socio_id,iban,iban_ultimos4,ref_mandato,fecha_firma,evidencia_tipo,evidencia_referencia,registrado_por,registrado_en)
 values ('m1','A','s1','enc:v1:AAA','1234','MND-1','2026-12-01','PAPEL_FIRMADO_ARCHIVADO','Archivador 2026/1','00000000-0000-0000-0000-00000000000a',now());
select 'T1 '||pg_temp.est('m1')||'  (esperado v1, vigente=true)';

select '## 2. Editar SIN cambiar los datos del mandato: conserva';
update mandatos_sepa set ref_mandato='MND-1', fecha_firma='2026-12-01' where id='m1';
select 'T2 '||pg_temp.est('m1')||'  (esperado v1 vigente=true)';

select '## 3. Cambiar el IBAN sin evidencia nueva: NO hereda';
update mandatos_sepa set iban='enc:v1:BBB', iban_ultimos4='9999' where id='m1';
select 'T3 '||pg_temp.est('m1')||'  (esperado v2, evid_v=1, vigente=false; la evidencia anterior se conserva como obsoleta)';
select 'T3b referencia de la evidencia obsoleta conservada: '||evidencia_referencia from mandatos_sepa where id='m1';

select '## 4. Registrar evidencia de un mandato existente SIN tocar el IBAN';
update mandatos_sepa set evidencia_tipo='ELECTRONICO_CONSERVADO', evidencia_referencia='Firma id F-77', registrado_por='00000000-0000-0000-0000-00000000000a', registrado_en=now() where id='m1';
select 'T4 '||pg_temp.est('m1')||'  (esperado v2, evid_v=2, vigente=true; datos_version no cambia)';
select 'T4b IBAN intacto: '||iban||' / '||iban_ultimos4 from mandatos_sepa where id='m1';

select '## 5. Cambiar referencia o fecha de firma invalida';
update mandatos_sepa set ref_mandato='MND-1B' where id='m1';
select 'T5a referencia '||pg_temp.est('m1')||'  (esperado v3 vigente=false)';
update mandatos_sepa set fecha_firma='2026-12-02' where id='m1';
select 'T5b fecha '||pg_temp.est('m1')||'  (esperado v4 vigente=false)';

select '## 6. Modificación acreditada en el mismo cambio';
update mandatos_sepa set iban='enc:v1:CCC', iban_ultimos4='5555', evidencia_tipo='PAPEL_FIRMADO_ARCHIVADO', evidencia_referencia='Anexo modificación 2026/2', registrado_por='00000000-0000-0000-0000-00000000000a', registrado_en=now() + interval '1 second' where id='m1';
select 'T6 '||pg_temp.est('m1')||'  (esperado v5 vigente=true)';

select '## 7. Intentar vaciar la evidencia: se conserva';
update mandatos_sepa set evidencia_tipo=null, evidencia_referencia=null, registrado_en=null, registrado_por=null where id='m1';
select 'T7 '||pg_temp.est('m1')||'  ref='||evidencia_referencia||'  (esperado igual que T6, no se borra)' from mandatos_sepa where id='m1';

select '## 8. Mandato sin evidencia (alta antigua) + cancelar';
insert into mandatos_sepa (id,studio_id,socio_id,iban,iban_ultimos4,ref_mandato,fecha_firma) values ('m2','A','s2','enc:v1:DDD','4321','MND-2','2026-11-01');
select 'T8a '||pg_temp.est('m2')||'  (esperado v1 evid=- vigente=false → bloquearía la remesa si el estudio exige evidencia)';
update mandatos_sepa set estado='CANCELADO' where id='m2';
select 'T8b '||pg_temp.est('m2')||'  (cancelar no cambia datos_version)';

select '## 9. Historial';
select 'H '||mandato_id||' '||evento||' v'||datos_version||' evid_v='||coalesce(evidencia_datos_version::text,'-')||' ibanFin='||coalesce(iban_ultimos4,'-') from mandatos_sepa_historial order by id;
select 'H-cols: columna con IBAN completo en el historial? '||exists(select 1 from information_schema.columns where table_name='mandatos_sepa_historial' and column_name='iban');
create or replace function pg_temp.intenta(rol text, claims text, sentencia text) returns text language plpgsql as $f$
begin execute format('set local role %I', rol); perform set_config('request.jwt.claims', claims, true);
  begin execute sentencia; reset role; return 'PERMITIDO'; exception when others then reset role; return 'RECHAZADO: '||sqlerrm; end; end $f$;
select 'H-UPDATE servidor -> '||pg_temp.intenta('service_role','{"role":"service_role"}',$$update mandatos_sepa_historial set evento='OTRO' where id=1$$);
select 'H-DELETE servidor -> '||pg_temp.intenta('service_role','{"role":"service_role"}',$$delete from mandatos_sepa_historial$$);
create or replace function pg_temp.cuenta(rol text, claims text) returns text language plpgsql as $f$
declare n int; begin execute format('set local role %I', rol); perform set_config('request.jwt.claims', claims, true);
 select count(*) into n from public.mandatos_sepa_historial; reset role; return n::text; end $f$;
select 'H-lectura propietaria A: '||pg_temp.cuenta('authenticated','{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000000a"}')||' filas';
select 'H-lectura propietaria B (otro estudio): '||pg_temp.cuenta('authenticated','{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000000b"}')||' filas (esperado 0)';
