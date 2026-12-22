#!/usr/bin/env node
// Restaura las skills externas de .claude/skills/ en un contenedor nuevo.
//
// Por qué existe: las skills de terceros NO se versionan (.gitignore; el repo es
// público), así que un contenedor nuevo arranca sin ellas. Aquí se reinstalan
// EXACTAMENTE las que se auditaron, nunca «la última versión».
//
// Cómo (solo librería estándar de Node + git; no ejecuta nada de las skills):
//   1. `skills-lock.json` dice de qué repo y de qué commit sale cada skill.
//   2. `.claude/skills-externas.sha256` (versionado: solo hashes) guarda el SHA-256
//      de cada fichero auditado y el commit auditado de cada skill.
//   3. Si todo lo que hay en disco ya cuadra con el manifiesto, no hace nada ni
//      toca la red. Si no, trae SOLO ese commit con `git fetch`, comprueba que
//      el commit es el esperado y que cada fichero cuadra, y solo entonces instala.
//   4. Cualquier discrepancia (lock cambiado a otro commit, fichero distinto,
//      fichero sobrante) aborta esa skill sin instalar nada: una versión nueva
//      se audita y se regenera el manifiesto a propósito (--generar-manifiesto).
//
// Uso:  node scripts/restaurar-skills.mjs [--verificar] [--generar-manifiesto]
//   (sin flags)            restaura lo que falte o no cuadre
//   --verificar            solo comprueba; sale con 1 si algo falta o no cuadra
//   --generar-manifiesto   escribe el manifiesto desde lo instalado. Solo tras
//                          auditar a mano esas versiones: es el sello de «auditado».
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  readlinkSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LOCK = join(RAIZ, 'skills-lock.json');
const MANIFIESTO = join(RAIZ, '.claude', 'skills-externas.sha256');
const DESTINO_CLAUDE = join(RAIZ, '.claude', 'skills');
const args = new Set(process.argv.slice(2));
const log = (...values) => { if (!args.has('--quiet')) console.log(...values); };

const sha = (ruta) => createHash('sha256').update(readFileSync(ruta)).digest('hex');

/** Rutas de ficheros regulares. Un enlace simbólico u otro tipo se marca con «!» para que NUNCA cuadre. */
export function ficheros(dir, base = dir) {
  const salida = [];
  for (const nombre of readdirSync(dir).sort()) {
    const ruta = join(dir, nombre);
    if (nombre === '.git') continue;
    const st = lstatSync(ruta);
    const rel = relative(base, ruta).split('\\').join('/');
    if (st.isDirectory()) salida.push(...ficheros(ruta, base));
    else if (st.isFile()) salida.push(rel);
    else salida.push(`!${rel}`);
  }
  return salida;
}

/** Lo que viene del lock se valida antes de tocar disco o de pasarlo a git. */
export function entradaValida({ nombre, fuente, commit, carpeta }) {
  return /^[a-z0-9][a-z0-9-]*$/.test(nombre)
    && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(fuente)
    && /^[0-9a-f]{40}$/.test(commit)
    && !carpeta.split('/').some((t) => t === '..' || t === '' || t.startsWith('-'));
}

/** Skills del lock que son de terceros y llevan commit (context7 va versionada). */
export function skillsDelLock() {
  const { skills } = JSON.parse(readFileSync(LOCK, 'utf8'));
  const res = [];
  for (const [nombre, s] of Object.entries(skills)) {
    if (s.sourceType !== 'github' || !s.commit) continue;
    const e = { nombre, fuente: s.source, commit: s.commit, carpeta: dirname(s.skillPath) };
    if (!entradaValida(e)) throw new Error(`skills-lock.json: entrada no válida para «${nombre}»`);
    res.push(e);
  }
  return res.sort((a, b) => a.nombre.localeCompare(b.nombre));
}

/** Respeta el destino declarado por el lock; `skills/...` mantiene compatibilidad Claude. */
export function directorioDestino(e, raiz = RAIZ) {
  if (e.carpeta.startsWith('.agents/skills/')) return resolve(raiz, e.carpeta);
  return join(raiz, '.claude', 'skills', e.nombre);
}

/** Ruta relativa del puente para que Claude descubra una skill compartida con Codex. */
export function destinoPuenteClaude(e, raiz = RAIZ) {
  if (!e.carpeta.startsWith('.agents/skills/')) return null;
  const destino = directorioDestino(e, raiz);
  const enlace = join(raiz, '.claude', 'skills', e.nombre);
  return { enlace, target: relative(dirname(enlace), destino) };
}

function problemasPuenteClaude(e) {
  const puente = destinoPuenteClaude(e);
  if (!puente) return [];
  if (!existsSync(puente.enlace)) return ['falta enlace de descubrimiento Claude'];
  try {
    if (!lstatSync(puente.enlace).isSymbolicLink() || readlinkSync(puente.enlace) !== puente.target) {
      return ['enlace de descubrimiento Claude incorrecto'];
    }
  } catch { return ['no se pudo leer el enlace de descubrimiento Claude']; }
  return [];
}

function asegurarPuenteClaude(e, esperado) {
  const puente = destinoPuenteClaude(e);
  if (!puente || !problemasPuenteClaude(e).length) return;
  mkdirSync(dirname(puente.enlace), { recursive: true });
  if (existsSync(puente.enlace) || (() => { try { lstatSync(puente.enlace); return true; } catch { return false; } })()) {
    let st;
    try { st = lstatSync(puente.enlace); } catch { st = null; }
    if (!st?.isSymbolicLink()) {
      const mal = problemas(puente.enlace, esperado);
      if (mal.length) throw new Error(`Claude ya tiene contenido local distinto; no se sustituye (${mal.slice(0, 2).join(', ')})`);
      rmSync(puente.enlace, { recursive: true, force: true });
    } else rmSync(puente.enlace, { force: true });
  }
  symlinkSync(puente.target, puente.enlace, 'dir');
}

export function parsearManifiesto(texto) {
  const skills = new Map(); // nombre -> { commit, hashes: Map(ruta -> sha) }
  for (const linea of texto.split('\n')) {
    if (!linea || linea.startsWith('#') && !linea.startsWith('# skill ')) continue;
    if (linea.startsWith('# skill ')) {
      const [, , nombre, , commit] = linea.split(' ');
      skills.set(nombre, { commit, hashes: new Map() });
      continue;
    }
    const m = /^([0-9a-f]{64}) {2}([^/]+)\/(.+)$/.exec(linea);
    if (m && skills.has(m[2]) && !m[3].split('/').includes('..')) skills.get(m[2]).hashes.set(m[3], m[1]);
  }
  return skills;
}

function leerManifiesto() {
  return existsSync(MANIFIESTO) ? parsearManifiesto(readFileSync(MANIFIESTO, 'utf8')) : null;
}

/** Devuelve la lista de problemas de una carpeta frente al manifiesto ([] = cuadra). */
export function problemas(dir, esperado) {
  if (!existsSync(join(dir, 'SKILL.md'))) return ['falta SKILL.md'];
  const reales = ficheros(dir);
  const out = [];
  for (const [ruta, hash] of esperado.hashes) {
    if (!reales.includes(ruta)) out.push(`falta ${ruta}`);
    else if (sha(join(dir, ruta)) !== hash) out.push(`distinto ${ruta}`);
  }
  for (const ruta of reales) if (!esperado.hashes.has(ruta)) out.push(ruta.startsWith('!') ? `no es un fichero normal ${ruta.slice(1)}` : `sobra ${ruta}`);
  return out;
}

function generarManifiesto() {
  const lineas = [
    '# SHA-256 de las skills externas AUDITADAS (12-dic-2026). Solo hashes: sin contenido de terceros.',
    '# Lo lee scripts/restaurar-skills.mjs. Para subir una skill de versión: auditarla a mano y regenerar',
    '# con `node scripts/restaurar-skills.mjs --generar-manifiesto` EN EL MISMO commit que el lock.',
  ];
  for (const s of skillsDelLock()) {
    const dir = directorioDestino(s);
    if (!existsSync(dir)) throw new Error(`${s.nombre}: no está instalada, no se puede sellar`);
    lineas.push(`# skill ${s.nombre} ${s.fuente} ${s.commit}`);
    for (const f of ficheros(dir)) lineas.push(`${sha(join(dir, f))}  ${s.nombre}/${f}`);
  }
  writeFileSync(MANIFIESTO, lineas.join('\n') + '\n');
  log(`Manifiesto escrito: ${skillsDelLock().length} skills.`);
}

function traerCommit(fuente, commit, tmp) {
  const repo = join(tmp, fuente.replace('/', '__'));
  if (existsSync(join(repo, '.git'))) return repo;
  mkdirSync(repo, { recursive: true });
  const git = (...a) => execFileSync('git', a, { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-q');
  git('fetch', '-q', '--depth', '1', `https://github.com/${fuente}.git`, commit);
  git('-c', 'advice.detachedHead=false', 'checkout', '-q', 'FETCH_HEAD');
  const real = git('rev-parse', 'HEAD').toString().trim();
  if (real !== commit) throw new Error(`${fuente}: el commit traído (${real}) no es el auditado (${commit})`);
  return repo;
}

function main() {
  if (args.has('--generar-manifiesto')) return generarManifiesto();

  const manifiesto = leerManifiesto();
  if (!manifiesto) {
    console.error('Falta .claude/skills-externas.sha256: no hay versión auditada que restaurar.');
    process.exit(1);
  }
  const pendientes = [];
  let fallos = 0;
  const seleccion = [...args].find((arg) => arg.startsWith('--skills='))?.slice('--skills='.length).split(',').filter(Boolean);
  const candidatas = skillsDelLock().filter((skill) => !seleccion || seleccion.includes(skill.nombre));
  for (const s of candidatas) {
    const esperado = manifiesto.get(s.nombre);
    if (!esperado || esperado.commit !== s.commit) {
      console.error(`✗ ${s.nombre}: el lock apunta a ${s.commit.slice(0, 7)} y lo auditado es ${esperado ? esperado.commit.slice(0, 7) : 'nada'}. No se instala una versión sin auditar.`);
      fallos++;
      continue;
    }
    const dir = directorioDestino(s);
    const mal = existsSync(dir) ? problemas(dir, esperado) : ['no instalada'];
    const malPuente = problemasPuenteClaude(s);
    if (mal.length || malPuente.length) pendientes.push({ ...s, esperado, mal, malPuente });
  }

  // Carpetas en .claude/skills que ni están auditadas ni versionadas: Claude las cargaría igual.
  const desconocidas = [];
  for (const [dir, prefijo] of [[DESTINO_CLAUDE, '.claude/skills'], [join(RAIZ, '.agents', 'skills'), '.agents/skills']]) {
    if (!existsSync(dir)) continue;
    for (const d of readdirSync(dir)) {
      if (manifiesto.has(d)) continue;
      try {
        if (!execFileSync('git', ['ls-files', '--', `${prefijo}/${d}`], { cwd: RAIZ }).toString().trim()) desconocidas.push(`${prefijo}/${d}`);
      } catch { desconocidas.push(`${prefijo}/${d}`); }
    }
  }
  for (const d of desconocidas) console.error(`⚠ ${d}: no está en el manifiesto auditado ni versionada. Revísala o bórrala.`);
  if (desconocidas.length && args.has('--verificar')) fallos++;

  if (!pendientes.length && !fallos) {
    log('Skills externas al día (nada que instalar).');
    return;
  }
  if (args.has('--verificar')) {
    for (const p of pendientes) console.error(`✗ ${p.nombre}: ${[...p.mal, ...p.malPuente].slice(0, 3).join(', ')}`);
    process.exit(1);
  }

  const tmp = mkdtempSync(join(tmpdir(), 'skills-restaurar-'));
  try {
    for (const p of pendientes) {
      try {
        const destino = directorioDestino(p);
        mkdirSync(dirname(destino), { recursive: true });
        const erroresLocales = existsSync(destino) ? problemas(destino, p.esperado) : ['no instalada'];
        if (!erroresLocales.length) {
          asegurarPuenteClaude(p, p.esperado);
          log(`✓ ${p.nombre}: enlace Claude verificado.`);
          continue;
        }
        const repo = traerCommit(p.fuente, p.commit, tmp);
        const origen = join(repo, p.carpeta);
        const mal = problemas(origen, p.esperado);
        if (mal.length) throw new Error(`no cuadra con lo auditado (${mal.slice(0, 3).join(', ')})`);
        rmSync(destino, { recursive: true, force: true });
        cpSync(origen, destino, { recursive: true, preserveTimestamps: true });
        asegurarPuenteClaude(p, p.esperado);
        log(`✓ ${p.nombre} restaurada (${p.commit.slice(0, 7)}).`);
      } catch (e) {
        fallos++;
        console.error(`✗ ${p.nombre}: ${e.message.split('\n')[0]}`);
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (fallos) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
