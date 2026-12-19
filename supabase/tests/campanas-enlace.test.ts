// `campanas_enlace` (migración 20261219094103), contra Postgres de verdad (job
// `calidad-rls`):
//
//  · propietaria y manager del estudio crean, leen, cambian y borran;
//  · recepción, instructora y otro estudio no ven ni crean nada;
//  · la etiqueta y el estudio no se pueden cambiar (ya puede estar impresa);
//  · los CHECK aceptan lo que genera `etiquetaDeCampana` y rechazan lo demás;
//  · `anon` no tiene ningún permiso sobre la tabla.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearInstructora, crearStudioConPropietaria,
  limpiarFixtures, limpiarInstructora, sqlLocal, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';
import { etiquetaDeCampana } from '../../lib/crecimiento/campanas.ts';
import { normalizarOrigen } from '../../lib/reservar/origen-llegada.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
after(async () => { await sql.end(); });

test('campanas_enlace: solo propietaria y manager de su estudio; la etiqueta no cambia', async () => {
  const a: StudioFixture = await crearStudioConPropietaria(admin);
  const b: StudioFixture = await crearStudioConPropietaria(admin);
  const manager = await crearInstructora(admin, a.studioId, 'MANAGER');
  const recepcion = await crearInstructora(admin, a.studioId, 'RECEPCION');
  const instructora = await crearInstructora(admin, a.studioId, 'INSTRUCTOR');
  try {
    // Propietaria: crea con la etiqueta que genera el panel.
    const etiqueta = etiquetaDeCampana('Tardes de Reformer · martes y jueves', new Set());
    const { data: creada, error } = await a.comoPropietaria.from('campanas_enlace')
      .insert({ studio_id: a.studioId, nombre: 'Tardes de Reformer', canal: 'instagram', etiqueta, gasto: 49.9 })
      .select('id, etiqueta').single();
    assert.ok(!error, `insert propietaria: ${error?.message}`);
    assert.equal(creada.etiqueta, etiqueta);

    // Misma etiqueta en el mismo estudio: no.
    const { error: errDup } = await a.comoPropietaria.from('campanas_enlace')
      .insert({ studio_id: a.studioId, nombre: 'Otra', canal: 'flyer', etiqueta });
    assert.ok(errDup, 'la etiqueta debe ser única en el estudio');

    // Manager: la ve, crea otra, la cambia y la borra.
    const { data: vistas } = await manager.comoInstructora.from('campanas_enlace').select('id');
    assert.equal(vistas?.length, 1);
    const { data: deManager, error: errManager } = await manager.comoInstructora.from('campanas_enlace')
      .insert({ studio_id: a.studioId, nombre: 'Flyer gimnasio', canal: 'flyer', etiqueta: 'camp-flyer-gimnasio', inicio: '2027-01-01', fin: '2027-01-31' })
      .select('id').single();
    assert.ok(!errManager, `insert manager: ${errManager?.message}`);
    const { error: errUpd } = await manager.comoInstructora.from('campanas_enlace')
      .update({ nombre: 'Flyer gimnasio enero', gasto: 20 }).eq('id', deManager.id);
    assert.ok(!errUpd, `update manager: ${errUpd?.message}`);
    const { error: errDel } = await manager.comoInstructora.from('campanas_enlace').delete().eq('id', deManager.id);
    assert.ok(!errDel, `delete manager: ${errDel?.message}`);

    // La etiqueta y el estudio no se actualizan (permiso por columna).
    const { error: errEtiqueta } = await a.comoPropietaria.from('campanas_enlace')
      .update({ etiqueta: 'camp-otra' }).eq('id', creada.id);
    assert.ok(errEtiqueta, 'cambiar la etiqueta debe fallar');
    const { error: errStudio } = await a.comoPropietaria.from('campanas_enlace')
      .update({ studio_id: b.studioId }).eq('id', creada.id);
    assert.ok(errStudio, 'cambiar el estudio debe fallar');

    // CHECK: etiqueta fuera del alfabeto, fechas al revés, gasto negativo.
    for (const malo of [
      { etiqueta: 'instagram' }, { etiqueta: 'camp-Con-Mayus' }, { etiqueta: `camp-${'x'.repeat(36)}` },
      { etiqueta: 'camp-fechas', inicio: '2027-02-01', fin: '2027-01-01' },
      { etiqueta: 'camp-gasto', gasto: -1 },
      { etiqueta: 'camp-canal', canal: 'telepatia' },
      { etiqueta: 'camp-flyer-612-345-678' },
    ]) {
      const { error: e } = await a.comoPropietaria.from('campanas_enlace')
        .insert({ studio_id: a.studioId, nombre: 'Mala', canal: 'otro', ...malo });
      assert.ok(e, `debía rechazar ${JSON.stringify(malo)}`);
    }

    // Recepción e instructora: ni ven, ni crean, ni cambian, ni borran.
    for (const f of [recepcion, instructora]) {
      const { data } = await f.comoInstructora.from('campanas_enlace').select('id');
      assert.deepEqual(data, []);
      const { error: e } = await f.comoInstructora.from('campanas_enlace')
        .insert({ studio_id: a.studioId, nombre: 'X', canal: 'otro', etiqueta: 'camp-x' });
      assert.ok(e, 'recepción/instructora no deben poder crear');
      await f.comoInstructora.from('campanas_enlace').update({ nombre: 'Cambiada' }).eq('id', creada.id);
      await f.comoInstructora.from('campanas_enlace').delete().eq('id', creada.id);
    }
    const { data: trasRoles } = await admin.from('campanas_enlace').select('nombre').eq('id', creada.id).single();
    assert.equal(trasRoles?.nombre, 'Tardes de Reformer', 'recepción/instructora no deben cambiar ni borrar');

    // Otra propietaria: no ve las de A ni puede crear en A.
    const { data: deOtra } = await b.comoPropietaria.from('campanas_enlace').select('id');
    assert.deepEqual(deOtra, []);
    const { error: errOtra } = await b.comoPropietaria.from('campanas_enlace')
      .insert({ studio_id: a.studioId, nombre: 'X', canal: 'otro', etiqueta: 'camp-intrusa' });
    assert.ok(errOtra, 'otra propietaria no debe crear en este estudio');
    // Y sus intentos de cambiar o borrar la de A no tocan nada.
    await b.comoPropietaria.from('campanas_enlace').update({ nombre: 'Cambiada' }).eq('id', creada.id);
    await b.comoPropietaria.from('campanas_enlace').delete().eq('id', creada.id);
    const { data: intacta } = await admin.from('campanas_enlace').select('nombre').eq('id', creada.id).single();
    assert.equal(intacta?.nombre, 'Tardes de Reformer');

    // `anon`, ningún permiso.
    const [priv] = await sql`
      select has_table_privilege('anon', 'public.campanas_enlace', 'select') as sel,
             has_table_privilege('anon', 'public.campanas_enlace', 'insert') as ins`;
    assert.equal(priv.sel, false);
    assert.equal(priv.ins, false);
  } finally {
    await limpiarInstructora(admin, manager);
    await limpiarInstructora(admin, recepcion);
    await limpiarInstructora(admin, instructora);
    await limpiarFixtures(admin, [a, b]);
  }
});

// Lo que genera el panel cabe en el CHECK y llega a la medición sin cambios.
test('etiquetaDeCampana cumple el CHECK de la tabla y normalizarOrigen la deja igual', async () => {
  const ocupadas = new Set<string>();
  for (const nombre of ['Navidad · bono regalo', 'Año nuevo, ¡ñu!', '   ', 'x'.repeat(80), 'Colaboración con Café Lúa 2027']) {
    const e = etiquetaDeCampana(nombre, ocupadas);
    ocupadas.add(e);
    const [r] = await sql`select ${e}::text ~ '^camp-[a-z0-9-]{1,35}$' as cumple`;
    assert.equal(r.cumple, true, e);
    assert.equal(normalizarOrigen(e), e);
  }
});
