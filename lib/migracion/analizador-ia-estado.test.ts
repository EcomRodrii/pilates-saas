// Cuando las columnas las propone la IA y se deja la del estado, un bono terminado no puede entrar como activo.
// La respuesta de la IA está simulada en `fetch`: no sale ninguna petición.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.ANTHROPIC_API_KEY = 'clave-de-prueba';
let mapeoDeLaIA: Record<string, number> = {};
globalThis.fetch = (async (entrada: unknown) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  assert.equal(url.hostname, 'api.anthropic.com');
  return new Response(JSON.stringify({
    id: 'msg', type: 'message', role: 'assistant', model: 'prueba', stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 },
    content: [{ type: 'text', text: JSON.stringify({ entidad: 'membresias', mapeo: mapeoDeLaIA }) }],
  }), { headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

// Cabeceras que el reconocimiento automático no entiende, salvo la del estado.
const analizar = async (columnaEstado: string, estado: string) => {
  const { analizarArchivos } = await import('./analizador.ts');
  const contenido = `Contacto;Lo contratado;${columnaEstado}\nana@example.com;Bono 10;${estado}\n`;
  return (await analizarArchivos([{ nombre: 'raro.csv', contenido }], { planes: ['Bono 10'] } as never)).archivos[0];
};

test('⚠️ si la IA no ve la columna del estado, se busca por su nombre', async () => {
  mapeoDeLaIA = { email: 0, plan: 1 };
  const a = await analizar('Situación', 'Caducada');
  assert.deepEqual([a.entidad, a.origen, a.mapeo?.estado], ['membresias', 'ia', 2]);
});

test('si la IA la ha elegido, se respeta; y si no hay ninguna, se queda sin asignar', async () => {
  mapeoDeLaIA = { email: 0, plan: 1, estado: 2 };
  assert.equal((await analizar('Cómo va', 'Caducada')).mapeo?.estado, 2);
  mapeoDeLaIA = { email: 0, plan: 1 };
  assert.equal((await analizar('Notas', 'Caducada')).mapeo?.estado, -1);
});

test('sin IA la importación sigue: lo reconocible sale entero, y nada se pide fuera', async () => {
  const { analizarArchivos } = await import('./analizador.ts');
  const antes = globalThis.fetch;
  globalThis.fetch = (async () => { throw new Error('no debería salir ninguna petición'); }) as typeof fetch;
  try {
    const plan = await analizarArchivos([
      { nombre: 'clientes.csv', contenido: 'Nombre;Apellidos;Email\nAna;Prueba;ana@example.com\n' },
      { nombre: 'raro.csv', contenido: 'Contacto;Lo contratado;Notas\nana@example.com;Bono 10;x\n' },
    ], { planes: [], instructores: [], salas: [], servicios: [], sinIA: true });
    assert.equal(plan.archivos[0].entidad, 'socias');
    assert.ok(plan.archivos.every(x => x.origen !== 'ia'));
    assert.equal(plan.archivos.length >= 2, true);
  } finally {
    globalThis.fetch = antes;
  }
});
