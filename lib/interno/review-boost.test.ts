import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enlaceDeEvidencia } from '../growth/resenas-plataformas.ts';
import { leerRecuento, resumirResenas, soloTitularesReales } from './review-boost.ts';
import type { FilaInvitacion } from '../growth/invitacion-resena.ts';

const AHORA = new Date('2027-03-01T10:00:00Z');
type Fila = FilaInvitacion & { titular_id: string | null; studio_id: string | null };
const fila = (n: string, f: Partial<FilaInvitacion> = {}): Fila => ({
  titular_id: `t-${n}`, studio_id: `s-${n}`, elegible_en: '2027-01-01T00:00:00Z', mostrada_en: null, recordatorio_en: null,
  pospuesta_en: null, baja_en: null, clic_en: null, clic_plataforma: null, clic_origen: null, ...f,
});
const V = '2027-01-02T00:00:00Z';
const clic = (plataforma: string, origen: string) => ({ clic_en: V, clic_plataforma: plataforma, clic_origen: origen });
const FILAS = [
  fila('nueva'),
  fila('g2', { mostrada_en: V, ...clic('g2', 'invitacion') }),
  fila('baja', { mostrada_en: V, baja_en: V }),
  fila('ignora', { mostrada_en: V, recordatorio_en: '2027-02-02T00:00:00Z' }),
  fila('ayuda', { elegible_en: null, ...clic('capterra', 'ayuda') }),
];
const resumir = (invitaciones: Fila[], recuentos: Parameters<typeof resumirResenas>[0]['recuentos'] = []) =>
  resumirResenas({ invitaciones, recuentos, opiniones: [{ rating: 1 }, { rating: 5 }], descuentos: [{ canjeada_en: null }, { canjeada_en: V }] }, AHORA);

test('el embudo cuadra: cada elegible está en un solo estado', () => {
  const r = resumir(FILAS);
  assert.equal(r.elegibles, 4);
  assert.equal(r.mostradas, 3);
  assert.equal(r.clicsInvitacion, 1);
  assert.equal(Object.values(r.estados).reduce((a, b) => a + b, 0), r.elegibles);
  assert.deepEqual([r.estados.POR_MOSTRAR, r.estados.CLIC, r.estados.BAJA, r.estados.IGNORADA], [1, 1, 1, 1]);
  // El clic de la Ayuda se ve aparte: no infla la conversión de la invitación.
  const capterra = r.plataformas.find(p => p.id === 'capterra')!;
  assert.deepEqual([capterra.clicsInvitacion, capterra.clicsAyuda], [0, 1]);
});

test('un clic nunca es una publicada: sin recuento, «sin comprobar»; con recuento, el visto', () => {
  assert.equal(resumir(FILAS).plataformas.find(p => p.id === 'g2')!.publicadas, null);
  const visto = (total: number, en: string) => ({ plataforma: 'g2', total, nota: 4.7, evidencia_url: 'https://www.g2.com/products/tentare/reviews', comprobado_en: en });
  const g2 = (r: ReturnType<typeof resumir>) => r.plataformas.find(p => p.id === 'g2')!.publicadas;
  assert.equal(g2(resumir(FILAS, [visto(3, '2027-01-01')]))!.desdeElPrimero, null);
  const dos = g2(resumir(FILAS, [visto(5, '2027-02-01'), visto(3, '2027-01-01')]))!;
  assert.deepEqual([dos.total, dos.desdeElPrimero], [5, 2]);
  // Una errata se corrige apuntando otro el mismo día.
  const corregido = g2(resumir(FILAS, [visto(33, '2027-01-01T09:00:00Z'), visto(3, '2027-01-01T09:05:00Z'), visto(4, '2027-02-01T09:00:00Z')]))!;
  assert.deepEqual([corregido.total, corregido.desdeElPrimero], [4, 1]);
});

test('dos titulares de prueba (una demo y alguien del equipo) no mueven ninguna cifra', () => {
  const prueba = [
    { ...fila('demo', { mostrada_en: V, ...clic('g2', 'invitacion') }) },
    { ...fila('equipo', { mostrada_en: V, baja_en: V }) },
  ];
  const con = soloTitularesReales([...FILAS, ...prueba], ['s-demo'], ['t-equipo', null]);
  assert.deepEqual(resumir(con), resumir(FILAS));
  // Un titular que borró su cuenta sigue contando.
  assert.equal(soloTitularesReales([{ ...fila('x'), titular_id: null, studio_id: null }], ['s-demo'], [null]).length, 1);
});

test('un recuento sin número o con un enlace de otra web no se guarda', () => {
  const bueno = { plataforma: 'g2', total: 3, nota: 4.7, evidenciaUrl: ' https://www.g2.com/products/tentare/reviews ' };
  assert.deepEqual(leerRecuento(bueno, enlaceDeEvidencia), { plataforma: 'g2', total: 3, nota: 4.7, evidencia_url: 'https://www.g2.com/products/tentare/reviews' });
  for (const malo of [null, {}, { ...bueno, total: null }, { ...bueno, total: 1.5 }, { ...bueno, total: -1 }, { ...bueno, nota: 6 }, { ...bueno, nota: Number.NaN },
    { ...bueno, plataforma: 'google' }, { ...bueno, evidenciaUrl: '' }, { ...bueno, evidenciaUrl: 'https://ejemplo.com' }]) {
    assert.ok('error' in leerRecuento(malo, enlaceDeEvidencia), JSON.stringify(malo));
  }
});
