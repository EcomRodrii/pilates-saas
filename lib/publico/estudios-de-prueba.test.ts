import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sinLosOcultos } from '../descubrir/modelo.ts';

type Fila = {
  id: string; slug: string | null; nombre: string; subscription_status: string;
  pagina_publica_oculta: boolean | null; visible_en_app: boolean | null;
  es_demo: boolean | null; excluir_de_metricas: boolean | null;
};
const fila = (id: string, cambios: Partial<Fila> = {}): Fila => ({
  id, slug: id, nombre: id, subscription_status: 'trialing',
  pagina_publica_oculta: false, visible_en_app: true, es_demo: false, excluir_de_metricas: false, ...cambios,
});
function visibles(filas: Fila[]): string[] {
  let resultado = filas;
  const consulta = {
    not(columna: string, operador: string, valor: unknown) {
      assert.equal(operador, 'is');
      resultado = resultado.filter((f) => Reflect.get(f, columna) !== valor);
      return consulta;
    },
  };
  sinLosOcultos(consulta);
  return resultado.map((f) => f.id);
}

test('una marca oficial de demo o prueba interna basta aunque tenga plan activo', () => {
  assert.deepEqual(visibles([
    fila('demo', { es_demo: true, subscription_status: 'active' }),
    fila('interno', { excluir_de_metricas: true, subscription_status: 'active' }),
    fila('real'),
  ]), ['real']);
});

test('la prueba gratuita real y el nombre no se usan para inferir que un estudio es interno', () => {
  assert.deepEqual(visibles([
    fila('prueba-gratuita'), fila('nombre-ambiguo', { nombre: 'Centro Test Pilates' }),
  ]), ['prueba-gratuita', 'nombre-ambiguo']);
});

test('las marcas NULL de una fila antigua no se convierten en una exclusión', () => {
  assert.deepEqual(visibles([fila('antiguo', { es_demo: null, excluir_de_metricas: null })]), ['antiguo']);
});

test('se conservan las exclusiones previas por página oculta, app y slug ausente', () => {
  assert.deepEqual(visibles([
    fila('oculto', { pagina_publica_oculta: true }), fila('fuera-app', { visible_en_app: false }),
    fila('sin-url', { slug: null }), fila('real'),
  ]), ['real']);
});
