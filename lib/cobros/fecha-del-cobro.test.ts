import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fechaCobroMinima, fechaDeCobroPedida } from './fecha-del-cobro.ts';
import { parsearPeticionMarcarCobrado } from './marcar-cobrado.ts';

const HOY = '2027-01-05';

test('hoy o nada = sin fecha; una anterior dentro del plazo vale', () => {
  for (const v of [undefined, null, '', HOY]) assert.equal(fechaDeCobroPedida(v, HOY), undefined, String(v));
  assert.equal(fechaDeCobroPedida('2026-12-15', HOY), '2026-12-15');
  assert.equal(fechaDeCobroPedida(fechaCobroMinima(HOY), HOY), '2026-10-07');
});

test('ni futura, ni más vieja que el plazo, ni un día que no existe, ni otra cosa', () => {
  for (const v of ['2027-01-06', '2026-10-06', '2026-11-31', '15/12/2026', '2026-12-15T10:00:00Z', 20261215, {}]) {
    assert.equal(fechaDeCobroPedida(v, HOY), null, JSON.stringify(v));
  }
});

test('la petición lleva la fecha solo si es anterior, y la del banco no la admite', () => {
  const base = { reciboIds: ['rec-1'], metodo: 'BIZUM' };
  const con = parsearPeticionMarcarCobrado({ ...base, fechaCobro: '2026-12-15' }, HOY);
  assert.equal(con.ok && con.peticion.fechaCobro, '2026-12-15');
  const deHoy = parsearPeticionMarcarCobrado({ ...base, fechaCobro: HOY }, HOY);
  assert.equal(deHoy.ok && 'fechaCobro' in deHoy.peticion, false);
  assert.equal(parsearPeticionMarcarCobrado({ ...base, fechaCobro: '2027-02-01' }, HOY).ok, false);
  assert.equal(parsearPeticionMarcarCobrado({ reciboIds: ['rec-1'], canal: 'banco', fechaCobro: '2026-12-15' }, HOY).ok, false);
});

// El diálogo enseña «Fecha del cobro» a todos los que no la apaguen: si un botón la recibe y no la pasa,
// quien cobra cree haber puesto diciembre y queda con la fecha de hoy.
test('todo botón que pregunta el método pasa la fecha elegida', () => {
  const ficheros = [
    'app/(dashboard)/dashboard/page.tsx', 'components/clientas/ficha-clienta.tsx', 'components/clientas/boton-marcar-pagado.tsx',
    'components/cobros/ficha-deudora.tsx', 'components/cobros/use-acciones-recibo.tsx',
  ];
  for (const f of ficheros) {
    const codigo = readFileSync(join(process.cwd(), f), 'utf8');
    const botones = codigo.split(/<(?:DialogoMetodoCobro|BotonCobrarConMetodo)\b/).slice(1);
    assert.ok(botones.length > 0, f);
    for (const boton of botones) {
      const trozo = boton.slice(0, 900);
      if (trozo.includes('conFecha={false}')) continue;
      assert.match(trozo, /on(?:Elegir|Cobrar)=\{\([^)]*\bfecha\)/, `${f}: no recibe la fecha`);
    }
  }
});
