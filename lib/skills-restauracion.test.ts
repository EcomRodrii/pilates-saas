// Guardia del restaurador de skills externas (scripts/restaurar-skills.mjs).
// No necesita las skills instaladas ni red: usa carpetas temporales.
// Lo que fija: el restaurador solo da por buena una carpeta que cuadra FICHERO A FICHERO con el
// manifiesto auditado (nada sobrante, nada distinto, nada que no sea un fichero normal), y que el
// lock y el manifiesto no se separan (subir una skill de versión exige auditarla y sellarla).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const mod = await import('../scripts/restaurar-skills.mjs');
const sha = (t: string) => createHash('sha256').update(t).digest('hex');

function carpeta(ficheros: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'skill-test-'));
  for (const [ruta, texto] of Object.entries(ficheros)) {
    mkdirSync(join(dir, ruta, '..'), { recursive: true });
    writeFileSync(join(dir, ruta), texto);
  }
  return dir;
}
const esperado = (ficheros: Record<string, string>) => ({
  commit: 'a'.repeat(40),
  hashes: new Map(Object.entries(ficheros).map(([r, t]) => [r, sha(t)])),
});

const BUENA = { 'SKILL.md': 'hola', 'references/a.md': 'a' };

test('una carpeta idéntica a lo auditado cuadra', () => {
  const dir = carpeta(BUENA);
  try { assert.deepEqual(mod.problemas(dir, esperado(BUENA)), []); } finally { rmSync(dir, { recursive: true }); }
});

test('un fichero distinto, uno que falta y uno sobrante se detectan', () => {
  const dir = carpeta({ 'SKILL.md': 'hola', 'references/a.md': 'CAMBIADO', 'extra.sh': 'rm -rf /' });
  try {
    const mal = mod.problemas(dir, esperado({ ...BUENA, 'references/b.md': 'b' })) as string[];
    assert.ok(mal.includes('distinto references/a.md'));
    assert.ok(mal.includes('falta references/b.md'));
    assert.ok(mal.includes('sobra extra.sh'));
  } finally { rmSync(dir, { recursive: true }); }
});

test('un enlace simbólico nunca cuadra, aunque apunte a algo con el mismo contenido', () => {
  const dir = carpeta(BUENA);
  const fuera = carpeta({ 'a.md': 'a' });
  try {
    rmSync(join(dir, 'references/a.md'));
    symlinkSync(join(fuera, 'a.md'), join(dir, 'references/a.md'));
    const mal = mod.problemas(dir, esperado(BUENA)) as string[];
    assert.ok(mal.some((m) => m.includes('no es un fichero normal')), mal.join(' | '));
  } finally { rmSync(dir, { recursive: true }); rmSync(fuera, { recursive: true }); }
});

test('sin SKILL.md no cuadra', () => {
  const dir = carpeta({ 'otro.md': 'x' });
  try { assert.deepEqual(mod.problemas(dir, esperado({ 'otro.md': 'x' })), ['falta SKILL.md']); } finally { rmSync(dir, { recursive: true }); }
});

test('el lock solo admite nombres, repos y commits bien formados', () => {
  const ok = { nombre: 'pricing', fuente: 'a/b', commit: 'a'.repeat(40), carpeta: 'skills/pricing' };
  assert.equal(mod.entradaValida(ok), true);
  for (const mala of [
    { ...ok, nombre: '../x' }, { ...ok, nombre: 'A b' }, { ...ok, fuente: 'a/b/c' }, { ...ok, fuente: '--upload-pack=x/y' },
    { ...ok, commit: 'main' }, { ...ok, commit: '-' + 'a'.repeat(39) }, { ...ok, carpeta: 'skills/../..' }, { ...ok, carpeta: '/etc' },
  ]) assert.equal(mod.entradaValida(mala), false, JSON.stringify(mala));
});

test('la skill con ruta Codex se restaura allí y Claude recibe un único puente relativo', () => {
  const raiz = '/repo/prueba';
  const impeccable = { nombre: 'impeccable', carpeta: '.agents/skills/impeccable' };
  const marketing = { nombre: 'pricing', carpeta: 'skills/pricing' };
  assert.equal(mod.directorioDestino(impeccable, raiz), '/repo/prueba/.agents/skills/impeccable');
  assert.deepEqual(mod.destinoPuenteClaude(impeccable, raiz), {
    enlace: '/repo/prueba/.claude/skills/impeccable',
    target: '../../.agents/skills/impeccable',
  });
  assert.equal(mod.destinoPuenteClaude(marketing, raiz), null);
  assert.equal(mod.directorioDestino(marketing, raiz), '/repo/prueba/.claude/skills/pricing');
});

test('el manifiesto ignora rutas con «..» y líneas ajenas a una skill declarada', () => {
  const h = 'b'.repeat(64);
  const m = mod.parsearManifiesto([`# skill s a/b ${'c'.repeat(40)}`, `${h}  s/ok.md`, `${h}  s/../fuera.md`, `${h}  otra/x.md`].join('\n'));
  assert.deepEqual([...m.get('s').hashes.keys()], ['ok.md']);
  assert.equal(m.has('otra'), false);
});

test('cada skill del lock con commit está en el manifiesto con ESE commit', () => {
  const lock = JSON.parse(readFileSync(join(process.cwd(), 'skills-lock.json'), 'utf8')).skills as Record<string, { commit?: string; sourceType: string }>;
  const manifiesto = mod.parsearManifiesto(readFileSync(join(process.cwd(), '.claude/skills-externas.sha256'), 'utf8'));
  const del = Object.entries(lock).filter(([, s]) => s.sourceType === 'github' && s.commit);
  assert.ok(del.length >= 18, 'se esperaban las 18 skills auditadas');
  for (const [nombre, s] of del) {
    const e = manifiesto.get(nombre);
    assert.ok(e, `${nombre}: falta en el manifiesto`);
    assert.equal(e.commit, s.commit, `${nombre}: el lock y el manifiesto apuntan a commits distintos; audita y sella la versión nueva`);
    assert.ok(e.hashes.size > 0, `${nombre}: manifiesto vacío`);
  }
});
