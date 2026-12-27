#!/usr/bin/env node
/**
 * Construye e2e/.duration-profile.json a partir de los tiempos REALES que la CI
 * mide en cada shard.
 *
 * El perfil anterior era un stub inventado —lo decía su propio campo `note`— con
 * 30 duraciones a ojo, y 28 de esos nombres ya no existían en el repo. Un perfil
 * falso reparte peor que no tener perfil, así que este script existe para que
 * los números salgan siempre de una ejecución real.
 *
 * De dónde vienen los ficheros de entrada: cada shard de CI corre Playwright con
 * el reporter `json` además de `blob`, y sube ese JSON como artefacto SIEMPRE
 * (no solo cuando falla, que es lo que hacía el blob). Se bajan con:
 *
 *   gh run download <run-id> --pattern 'timings-*' --dir /tmp/timings
 *   node scripts/perfil-duraciones-e2e.js /tmp/timings
 *
 * Suma la duración de TODOS los tests de un mismo fichero (todos los proyectos y
 * reintentos incluidos): lo que se reparte son ficheros, así que lo que importa
 * es lo que cuesta el fichero entero, no un test suelto.
 */

import { readFileSync, readdirSync, writeFileSync, statSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const entrada = process.argv[2];

if (!entrada) {
  console.error('uso: node scripts/perfil-duraciones-e2e.js <carpeta-con-timings-*.json>');
  process.exit(1);
}

/** Recorre la estructura del reporter json y suma duraciones por fichero. */
function acumular(nodo, porFichero, ficheroActual = null) {
  if (!nodo || typeof nodo !== 'object') return;
  const fichero = ficheroActual ?? (typeof nodo.file === 'string' && nodo.file.endsWith('.spec.ts') ? basename(nodo.file) : null);

  for (const test of nodo.tests ?? []) {
    for (const res of test.results ?? []) {
      if (fichero && Number.isFinite(res.duration)) {
        porFichero[fichero] = (porFichero[fichero] ?? 0) + res.duration;
      }
    }
  }
  for (const hijo of nodo.suites ?? []) acumular(hijo, porFichero, fichero);
  for (const spec of nodo.specs ?? []) acumular(spec, porFichero, fichero);
}

const manifest = JSON.parse(readFileSync(join(entrada, 'provenance.json'), 'utf8'));
if (!Number.isSafeInteger(manifest.runId) || !/^[a-f0-9]{40}$/.test(manifest.headSha) || manifest.artifacts?.length !== 12) throw new Error('Procedencia inválida');
const nombres = new Set();
const ficheros = manifest.artifacts.map(a => {
  if (!/^timings-(?:[1-9]|1[0-2])$/.test(a.name) || nombres.has(a.name) || a.runId !== manifest.runId || a.headSha !== manifest.headSha || a.file !== `${a.name}/${a.name}.json`) throw new Error('Artefactos con procedencia incompatible');
  nombres.add(a.name);
  const ruta = join(entrada, a.file);
  if (createHash('sha256').update(readFileSync(ruta)).digest('hex') !== a.sha256) throw new Error('JSON modificado después de verificar procedencia');
  return ruta;
});

if (ficheros.length === 0) {
  console.error(`no hay JSON de timings en ${entrada}`);
  process.exit(1);
}

const porFichero = {};
if (ficheros.length !== 12) throw new Error('Se requieren los 12 artefactos de un solo run completo');
const vistos = new Set();
const proyectos = {};
function sumarProyectos(nodo) {
  for (const test of nodo.tests ?? []) for (const r of test.results ?? []) {
    if (!Number.isFinite(r.duration) || r.duration < 0) throw new Error('Duración inválida');
    proyectos[test.projectName] = (proyectos[test.projectName] ?? 0) + r.duration;
  }
  for (const n of [...(nodo.suites ?? []), ...(nodo.specs ?? [])]) sumarProyectos(n);
}
for (const f of ficheros) {
  try {
    const datos = JSON.parse(readFileSync(f, 'utf8'));
    if (!Array.isArray(datos.suites) || !datos.stats || !Number.isFinite(datos.stats.duration)) throw new Error('Artefacto sin estructura de reporter válida');
    if (datos.stats?.unexpected > 0) throw new Error('run con fallos inesperados');
    const parcial = {};
    acumular(datos, parcial);
    for (const spec of Object.keys(parcial)) {
      if (vistos.has(spec)) throw new Error(`spec duplicado entre shards: ${spec}`);
      vistos.add(spec);
    }
    acumular(datos, porFichero);
    sumarProyectos(datos);
  } catch (e) {
    throw new Error(`${f}: ${e.message}`);
  }
}

const actuales = new Set(readdirSync(join(RAIZ, 'e2e')).filter(f => f.endsWith('.spec.ts')));
const profiles = Object.entries(porFichero).filter(([file]) => actuales.has(file))
  .map(([file, duration]) => ({ file, duration: Math.round(duration), seconds: Math.round(duration / 1000) }))
  .sort((a, b) => b.duration - a.duration);

if (profiles.length === 0) {
  console.error('los JSON no traían ninguna duración: ¿corrió Playwright con --reporter=json?');
  process.exit(1);
}

if (Object.values(proyectos).reduce((s, v) => s + v, 0) !== Object.values(porFichero).reduce((s, v) => s + v, 0)) throw new Error('Suma por proyecto incoherente');
const salida = {
  profiles,
  sourceProjectsMs: proyectos,
  sourceTotalTime: Object.values(proyectos).reduce((s, v) => s + v, 0),
  obsoleteExcluded: Object.keys(porFichero).filter(f => !actuales.has(f)).sort(),
  totalTime: profiles.reduce((s, p) => s + p.duration, 0),
  timestamp: new Date().toISOString(),
  origen: `medido en CI, ${ficheros.length} shards; spec raíz, todos los proyectos e intentos`,
  sourceRun: manifest.runId,
  sourceSha: manifest.headSha,
  sourceArtifacts: manifest.artifacts,
  fallback: [...actuales].filter(f => !(porFichero[f] > 0)).sort(),
};

writeFileSync(join(RAIZ, 'e2e/.duration-profile.json'), JSON.stringify(salida, null, 2) + '\n');
console.log(`✅ ${profiles.length} specs medidos · total ${(salida.totalTime / 1000 / 60).toFixed(1)} min`);
console.log(`   más lento: ${profiles[0].file} (${profiles[0].seconds}s)`);
