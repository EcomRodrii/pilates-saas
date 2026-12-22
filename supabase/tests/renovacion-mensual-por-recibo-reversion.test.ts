// Ensayo de la migración 20261221150000 y de su reversión, en la base DESECHABLE del job
// `calidad-rls` (nunca en producción). Todo va en UNA transacción que se deshace al final:
//
//   1. la migración ya aplicada (por `supabase db reset`) deja la función, la columna y los permisos;
//   2. `revertir.sql` + `revertir-columna.sql` las quitan sin error;
//   3. volver a aplicar la migración después funciona (ida, vuelta y otra vez ida);
//   4. la reversión de la columna se niega si queda una entrega pendiente.
//
// Las comprobaciones van en SQL (`raise exception`) para ejecutarse dentro de la misma
// transacción; el ensayo termina con `ENSAYO_OK`, que deshace todo lo hecho.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ddlSinBloquear, sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), 'utf8');
const MIGRACION = leer('../migrations/20261221150000_renovacion_mensual_por_recibo.sql');
const REVERTIR = leer('../verificacion/renovacion-mensual-por-recibo/revertir.sql');
// Su propio begin/commit se quita: aquí va dentro de la transacción del ensayo, que se deshace.
const REVERTIR_COLUMNA = leer('../verificacion/renovacion-mensual-por-recibo/revertir-columna.sql')
  .replace(/^\s*(begin|commit);\s*$/gim, '')
  // El SQL real fija lock_timeout = 5s. Aquí se quita para que ddlSinBloquear mantenga sus 250 ms
  // (cede antes que deadlock_timeout). El SQL de producción no se toca.
  .replace(/^\s*set\s+local\s+lock_timeout\s*=.*;\s*$/gim, '');

const existe = `
create or replace function pg_temp.objetos() returns text language sql as $f$
  select concat_ws(',',
    case when exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                       where n.nspname = 'public' and p.proname = 'extender_cuota_por_recibo') then 'funcion' end,
    case when exists (select 1 from pg_trigger where tgname = 'trg_suscripciones_entrega_pendiente'
                       and not tgisinternal) then 'trigger' end,
    case when exists (select 1 from information_schema.columns where table_schema = 'public'
                       and table_name = 'recibos' and column_name = 'entrega_pendiente_desde') then 'columna' end,
    case when exists (select 1 from pg_indexes where schemaname = 'public'
                       and indexname = 'recibos_entrega_pendiente_idx') then 'indice' end)
$f$;`;
const esperar = (valor: string, paso: string) => `
do $$ begin
  if pg_temp.objetos() is distinct from '${valor}' then
    raise exception '${paso}: esperaba [${valor}], hay [%]', pg_temp.objetos();
  end if;
end $$;`;

/** Ejecuta el guion entero en una transacción que acaba deshaciéndose con ENSAYO_OK. */
async function ensayar(guion: string): Promise<string> {
  const sql = sqlLocal();
  try {
    await ddlSinBloquear(sql, `${guion}\ndo $$ begin raise exception 'ENSAYO_OK'; end $$;`);
    return 'sin ENSAYO_OK';
  } catch (e) {
    return (e as Error).message;
  } finally {
    await sql.end();
  }
}

test('ida, vuelta y otra vez ida: la reversión quita todo y la migración se puede volver a aplicar', async () => {
  const resultado = await ensayar([
    existe,
    esperar('funcion,trigger,columna,indice', 'tras la migración'),
    // Sin entregas pendientes en ESTA transacción (otros tests pueden tener las suyas). El
    // bloqueo impide que otro fichero confirme una marca nueva entre el UPDATE y la comprobación.
    'lock table public.recibos in share row exclusive mode;',
    'update public.recibos set entrega_pendiente_desde = null where entrega_pendiente_desde is not null;',
    REVERTIR,
    esperar('columna,indice', 'tras revertir la función'),
    REVERTIR_COLUMNA,
    esperar('', 'tras revertir la columna'),
    MIGRACION,
    esperar('funcion,trigger,columna,indice', 'tras volver a aplicar'),
  ].join('\n'));
  assert.equal(resultado, 'ENSAYO_OK');
});

test('la reversión de la columna se niega mientras quede una entrega pendiente', async () => {
  const resultado = await ensayar([
    'insert into public.studios (id, nombre) values (\'studio-ensayo-reversion\', \'Ensayo\');',
    `insert into public.recibos (id, studio_id, concepto, importe, estado, fecha_vencimiento, entrega_pendiente_desde)
       values ('rec-ensayo-reversion', 'studio-ensayo-reversion', 'Ficticio', 1, 'COBRADO', current_date, now());`,
    REVERTIR,
    REVERTIR_COLUMNA,
  ].join('\n'));
  assert.match(resultado, /HAY_ENTREGAS_PENDIENTES/);
});

test('la migración solo añade: ni DROP, ni cambios de tipo, ni reescribe funciones existentes', () => {
  const sinComentarios = MIGRACION.replace(/--.*$/gm, '');
  assert.match(sinComentarios, /set lock_timeout/i, 'tabla con tráfico continuo: sin esperas indefinidas');
  assert.doesNotMatch(sinComentarios, /\bdrop\s+(table|column|function|index)\b/i);
  assert.doesNotMatch(sinComentarios, /\balter\s+column\b/i);
  const funciones = [...sinComentarios.matchAll(/create\s+or\s+replace\s+function\s+public\.(\w+)/gi)].map(m => m[1]);
  assert.deepEqual(funciones, ['extender_cuota_por_recibo', 'suscripciones_entrega_pendiente_trg']);
});
