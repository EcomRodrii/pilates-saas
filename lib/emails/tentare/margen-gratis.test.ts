import test from 'node:test';
import assert from 'node:assert/strict';
import { correoMargenGratis } from './margen-gratis.ts';
import { COLORES_TENTARE } from './plantilla.ts';

const base = {
  estudioNombre: 'Estudio Aurora', cierraEl: '2026-12-14', diasRestantes: 14,
  urlPlan: 'https://app.example.com/suscripcion',
};
const COMPLEMENTOS = 'Con ese plan, las oportunidades y el Autopilot de Rendimiento, las sustituciones automáticas y la redacción con IA van aparte, como complementos.';

test('el primero dice lo aprobado: límite, fecha, precio, complementos y cómo se quita el plazo', () => {
  const c = correoMargenGratis({ ...base, tipo: 'inicio' });
  assert.equal(c.asunto, 'Estudio Aurora: tienes hasta el 14 de diciembre para elegir plan');
  for (const frase of [
    'Tu estudio está creciendo',
    'Estudio Aurora ha pasado de 150 reservas en los últimos 30 días, el límite de Founding Studio gratis.',
    'Hasta el 14 de diciembre todo sigue igual. Ese día el panel se cierra hasta que te pases a Founding Studio de pago: 29 €/mes, sin tope de reservas.',
    COMPLEMENTOS,
    'La app de tus clientes sigue funcionando. Si vuelves a 150 o menos, entra en el panel antes de ese día para que lo contemos de nuevo y el plazo se quite.',
    'Ver mi plan',
    'Te escribimos porque eres el propietario de Estudio Aurora en Tentare.',
  ]) assert.ok(c.html.includes(frase), frase);
  assert.ok(c.html.includes('href="https://app.example.com/suscripcion"'));
});

test('el último dice lo aprobado, con los días que quedan', () => {
  const c = correoMargenGratis({ ...base, tipo: 'ultimo', diasRestantes: 2 });
  assert.equal(c.asunto, 'Estudio Aurora: tu panel se cierra el 14 de diciembre');
  for (const frase of [
    'Quedan 2 días',
    'En la última cuenta, Estudio Aurora seguía por encima de 150 reservas en 30 días.',
    'El 14 de diciembre se cierra el panel si no te has pasado a Founding Studio de pago: 29 €/mes, sin tope de reservas.',
    COMPLEMENTOS,
    'No se borra nada y la app de tus clientes sigue funcionando. Si ya has bajado a 150 o menos, entra en el panel antes de ese día para que lo contemos de nuevo.',
  ]) assert.ok(c.html.includes(frase), frase);
  assert.ok(correoMargenGratis({ ...base, tipo: 'ultimo', diasRestantes: 1 }).html.includes('Queda 1 día'));
});

test('el nombre del estudio va escapado y solo con los colores de la marca de Tentare', () => {
  const c = correoMargenGratis({ ...base, tipo: 'inicio', estudioNombre: '<img src=x onerror=1>' });
  assert.ok(!c.html.includes('<img src=x'));
  const kit = new Set(COLORES_TENTARE.map(x => x.toUpperCase()));
  assert.deepEqual([...c.html.matchAll(/#[0-9A-Fa-f]{6}\b/g)].map(m => m[0].toUpperCase()).filter(h => !kit.has(h)), []);
});
