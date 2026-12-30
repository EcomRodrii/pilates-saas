// Ensayo de aplicar y deshacer las cuatro migraciones de «Aprobar cada reserva a mano» (20261230093000 a …093300), en la base
// DESECHABLE del job `calidad-rls` (nunca en producción). Cada prueba va en UNA transacción que acaba en `ENSAYO_OK` y se deshace.
//
// Las huellas de `estado.sql` y `revertir.sql` son las de las funciones de PRODUCCIÓN: si la base que sale de las migraciones del
// repositorio no coincide con ellas, esto falla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ddlSinBloquear, sqlLocal } from '../../lib/db/rls-test-helpers.ts';

// El `set lock_timeout` de cada fichero se quita aquí para que mande el de `ddlSinBloquear` (cede antes que deadlock_timeout).
const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), 'utf8').replace(/^set lock_timeout = '5s';$/gm, '');
const MIGRACIONES = [
  '20261230093000_aprobar_a_mano_tambien_la_lista_de_espera',
  '20261230093100_bandeja_plazas_por_dar',
  '20261230093200_una_plaza_ofrecida_no_esta_libre',
  '20261230093300_pagada_y_aprobada_sin_plaza_va_delante',
].map((m) => leer(`../migrations/${m}.sql`));
const ESTADO = leer('../verificacion/aprobar-a-mano/estado.sql');
const REVERTIR = leer('../verificacion/aprobar-a-mano/revertir.sql');
const PUNTOS = ['NINGUNA APLICADA', 'APLICADAS 1 DE 4', 'APLICADAS 2 DE 4', 'APLICADAS 3 DE 4', 'LAS CUATRO APLICADAS'];

const PREPARAR = `
create function pg_temp.estado() returns table(orden int, que text, hay text) language sql as $estado$
${ESTADO.trim().replace(/;$/, '')}
$estado$;
-- Todo lo que tiene cada función: texto, dueño, permisos y comentario.
create function pg_temp.foto() returns text language sql as $foto$
  select string_agg(concat_ws('|', p.oid::regprocedure, md5(pg_get_functiondef(p.oid)), p.proowner::regrole, p.proacl, obj_description(p.oid, 'pg_proc')), E'\\n' order by p.oid::regprocedure::text)
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f'
$foto$;
create temp table fotos (punto text primary key, foto text) on commit drop;`;
const esperar = (estado: string, paso: string) => `
do $$ declare v text := (select hay from pg_temp.estado() where que = 'ESTADO'); begin
  if v is distinct from '${estado}' then
    raise exception '${paso}: esperaba [${estado}], hay [%]: %', v, (select string_agg(que || ' = ' || hay, '; ') from pg_temp.estado() where orden = 1);
  end if;
end $$;`;
/** La primera vez que se pasa por un punto se guarda cómo está todo; las siguientes tiene que estar idéntico. */
const mismaFoto = (punto: string) => `
insert into fotos values ('${punto}', pg_temp.foto()) on conflict do nothing;
do $$ begin
  if pg_temp.foto() is distinct from (select foto from fotos where punto = '${punto}') then raise exception 'no queda igual que antes en «${punto}»'; end if;
end $$;`;

async function ensayar(...pasos: string[]): Promise<string> {
  const sql = sqlLocal();
  try {
    await ddlSinBloquear(sql, [PREPARAR, ...pasos, `do $$ begin raise exception 'ENSAYO_OK'; end $$;`].join('\n'));
    return 'sin ENSAYO_OK';
  } catch (e) {
    return (e as Error).message;
  } finally {
    await sql.end();
  }
}
const punto = (n: number, paso: string) => esperar(PUNTOS[n], paso) + mismaFoto(PUNTOS[n]);

test('deshacer las cuatro deja las funciones como en producción antes de ellas, y se pueden volver a aplicar', async () => {
  assert.equal(await ensayar(
    punto(4, 'con las cuatro'),
    REVERTIR, punto(0, 'tras deshacer'),
    REVERTIR, punto(0, 'deshacer dos veces no hace nada más'),
    ...MIGRACIONES.flatMap((m, i) => [m, punto(i + 1, `tras aplicar la ${i + 1}`)]),
  ), 'ENSAYO_OK');
});

test('si la aplicación se queda a medias, deshacer también vuelve al principio', async () => {
  assert.equal(await ensayar(
    REVERTIR, punto(0, 'tras deshacer'),
    ...[1, 2, 3].flatMap((hasta) => [...MIGRACIONES.slice(0, hasta), punto(hasta, `aplicadas ${hasta}`), REVERTIR, punto(0, `deshechas ${hasta}`)]),
  ), 'ENSAYO_OK');
});

test('si otra migración ha cambiado después una de las funciones, se niega y no deshace ninguna', async () => {
  const PARAR = 'PARAR: NO ES NINGÚN PUNTO CONOCIDO';
  assert.equal(await ensayar(
    `do $$ declare v text := pg_get_functiondef('public.renumerar_lista_espera(text)'::regprocedure); begin
       execute regexp_replace(v, '\\mbegin\\M', E'begin\\n  -- un cambio posterior', 'i');
     end $$;`,
    esperar(PARAR, 'con un cambio posterior'), mismaFoto('cambiada'),
    `do $$ begin
       begin
         execute $revertir$${REVERTIR}$revertir$;
       exception when raise_exception then
         if sqlerrm <> 'REVERSION_NO_EXACTA: public.renumerar_lista_espera(text)' then raise; end if;
         return;
       end;
       raise exception 'no se ha negado';
     end $$;`,
    esperar(PARAR, 'después de negarse'), mismaFoto('cambiada'),
  ), 'ENSAYO_OK');
});
