#!/usr/bin/env node
// Clasificador local y determinista de intención/rutas para orientar recuperación.
// No registra prompts; lee solo imports locales acotados para recuperar dependencias indirectas.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DOMAINS = {
  reservas: { skill: 'tentare-reservas', words: ['reserva', 'booking', 'plaza', 'clase', 'aforo', 'asistencia', 'cancelacion', 'lista de espera', 'bono'] },
  pagos: { skill: 'tentare-pagos', words: ['stripe', 'connect', 'cobro', 'pago', 'recibo', 'devolucion', 'refund', 'factura', 'facturacion', 'liquidacion', 'saldo', 'billing', 'checkout'] },
  'supabase-seguridad': { skill: 'tentare-supabase', words: ['supabase', 'postgres', 'migracion', 'rls', 'multi tenant', 'tenant', 'rol', 'permiso', 'auth', 'aislamiento', 'privacidad', 'rgpd', 'sql'] },
  frontend: { skill: 'tentare-frontend', words: ['frontend', 'pantalla', 'componente', 'interfaz', 'diseno', 'accesibilidad', 'css', 'tailwind', 'marca', 'visual', 'responsive', 'ux', 'ui'] },
  'integraciones-producto': { skill: 'tentare-integraciones', words: ['webhook', 'api', 'integracion', 'cron', 'correo', 'email', 'asistente', 'mcp', 'vercel', 'sentry', 'resend', 'external'] },
  producto: { skill: 'tentare-producto', words: ['funcionalidad', 'producto', 'plan', 'precio', 'pricing', 'onboarding', 'copy', 'landing', 'competencia', 'comercial', 'decision', 'comunidad', 'amigas', 'amigos', 'social'] },
  calidad: { skill: 'tentare-calidad', words: ['bug', 'error', 'fallo', 'regresion', 'test', 'prueba', 'ci', 'lint', 'typecheck', 'build', 'refactor', 'rendimiento', 'performance', 'arquitectura', 'graphify', 'rtk', 'context mode'] },
};

const normalizar = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const manifest = JSON.parse(readFileSync(join(ROOT, 'docs/agent-knowledge/sections.json'), 'utf8'));

function dominiosDeRutas(paths) {
  const found = new Set();
  for (const raw of paths) {
    const path = normalizar(raw).replaceAll('\\', '/');
    if (/^(supabase\/|lib\/(db|permisos)|.*migraciones?\/)/.test(path)) found.add('supabase-seguridad');
    if (/billing|stripe|connect|checkout|recibo|factur|liquidacion|bono/.test(path)) found.add('pagos');
    if (/reserv|booking|clase|asistencia|lista.?espera/.test(path)) found.add('reservas');
    if (/^(components\/|app\/|brand\/)|\.(css|scss)$|theme|design-token/.test(path)) found.add('frontend');
    if (/webhook|integracion|correo|email|cron|api\/|sentry|resend/.test(path)) found.add('integraciones-producto');
    if (/landing|pricing|precios|producto|marketing|(?:^|\/)(?:social|comunidad)(?:\/|-)|(?:^|\/)(?:amigas?|amigos?|companeras?|ranking)(?:[.\/-]|$)/.test(path)) found.add('producto');
    if (/\.github\/|scripts\/|\.claude\/|\.agents\/|AGENTS\.md|CLAUDE\.md|package(-lock)?\.json/.test(path)) found.add('calidad');
  }
  return found;
}

function expandirDependencias(paths) {
  const found = new Set(paths);
  let frontier = [...paths];
  // Dos saltos bastan para rutas -> helper -> capa de persistencia y limitan coste/ruido.
  for (let depth = 0; depth < 2 && frontier.length; depth++) {
    const next = [];
    for (const raw of frontier) {
      const source = resolve(ROOT, raw);
      if (!source.startsWith(`${ROOT}/`) || !/\.(?:[cm]?[jt]sx?)$/.test(source) || !existsSync(source)) continue;
      const body = readFileSync(source, 'utf8');
      for (const [, , specifier] of body.matchAll(/(?:from\s*|import\s*\()(['"])([^'"]+)\1/g)) {
        if (!specifier.startsWith('.') && !specifier.startsWith('@/')) continue;
        const base = specifier.startsWith('@/') ? resolve(ROOT, specifier.slice(2)) : resolve(dirname(source), specifier);
        const candidates = /\.[cm]?[jt]sx?$/.test(base)
          ? [base]
          : ['.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx'].map((suffix) => `${base}${suffix}`);
        const target = candidates.find((candidate) => existsSync(candidate) && candidate.startsWith(`${ROOT}/`));
        if (target && !found.has(target)) { found.add(target); next.push(target); }
        if (found.size >= 40) break;
      }
    }
    frontier = next;
  }
  return [...found].map((path) => path.startsWith(`${ROOT}/`) ? path.slice(ROOT.length + 1) : path);
}

export function clasificar({ prompt = '', paths = [] } = {}) {
  const text = normalizar(prompt);
  const expandedPaths = expandirDependencias(paths);
  const domains = dominiosDeRutas(expandedPaths);
  for (const [domain, config] of Object.entries(DOMAINS)) {
    if (config.words.some((word) => word.length <= 3
      ? new RegExp(`(^|[^a-z0-9])${word}([^a-z0-9]|$)`).test(text)
      : text.includes(word))) domains.add(domain);
  }
  const ordered = Object.keys(DOMAINS).filter((domain) => domains.has(domain));
  // Las tres convenciones iniciales son globales; se cargan solo cuando hay una tarea clasificada.
  if (domains.size) domains.add('core');
  const sections = manifest.sections.filter((section) => section.domains.some((domain) => domains.has(domain)));
  const verifications = [];
  if (domains.has('reservas')) verifications.push('npm test; E2E de la ruta relevante si el entorno lo permite');
  if (domains.has('pagos')) verifications.push('npm test; verifica fallo parcial, reintento e idempotencia; no declares cobro real sin sandbox/producción autorizada');
  if (domains.has('supabase-seguridad')) verifications.push('npm test; tests SQL/RLS: node --import ./scripts/register-test-hooks.mjs --test --experimental-strip-types "supabase/tests/**/*.test.ts"');
  if (domains.has('frontend')) verifications.push('npm run lint; npm run typecheck; E2E/inspección visual pertinente cuando sea posible');
  if (domains.has('calidad')) verifications.push('elige el test más cercano y añade gates del CI si cambia el alcance; no equipares escrito con ejecutado');
  return {
    domains: ordered,
    skills: ordered.map((domain) => DOMAINS[domain].skill),
    sections: sections.map(({ title, path }) => ({ title, path })),
    verifications: [...new Set(verifications)],
    reasons: { prompt: prompt ? ordered.filter((domain) => DOMAINS[domain].words.some((word) => text.includes(word))) : [], paths: [...dominiosDeRutas(expandedPaths)] },
  };
}

async function stdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

function contexto(result) {
  if (!result.domains.length) return '';
  const list = (items) => items.join(', ');
  const sections = result.sections.map(({ path }) => path);
  return `Tentare: la intención/ruta detecta los dominios ${list(result.domains)}. Skills candidatas: ${list(result.skills)}. Abre solo las secciones pertinentes: ${list(sections)}. Si falta contexto, usa docs/agent-knowledge/INDEX.md como respaldo. Combina dominios en cambios cruzados. Verificaciones a considerar: ${list(result.verifications)}. El clasificador orienta; inspecciona el cambio completo y no omitas gates críticos si clasifica incompleto.`;
}

function contextoCompacto(result) {
  if (!result.domains.length) return '';
  return `Tentare: dominios ${result.domains.join(', ')}. Skills: ${result.skills.join(', ')}. Consulta docs/agent-knowledge/INDEX.md y abre solo las secciones pertinentes de docs/agent-knowledge/sections/. Combina dominios y aplica las verificaciones de AGENTS.md según el riesgo.`;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log('Uso: node scripts/agent-context.mjs [--prompt texto] [--path archivo...] [--json] | --hook-intent | --hook-path');
    return;
  }
  let prompt = '';
  const paths = [];
  let hookEvent = null;
  if (args.includes('--hook-intent') || args.includes('--hook-path')) {
    const payload = JSON.parse(await stdin() || '{}');
    hookEvent = args.includes('--hook-intent') ? 'UserPromptSubmit' : 'PreToolUse';
    if (hookEvent === 'UserPromptSubmit') prompt = payload.prompt ?? '';
    else {
      const input = payload.tool_input ?? {};
      if (typeof input === 'string') {
        for (const match of input.matchAll(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm)) paths.push(match[1].trim());
        for (const match of input.matchAll(/^\+\+\+ b\/(.+)$/gm)) paths.push(match[1].trim());
      }
      for (const key of ['file_path', 'path', 'notebook_path']) if (typeof input[key] === 'string') paths.push(input[key]);
      const patch = typeof input === 'string' ? '' : typeof input.patch === 'string' ? input.patch : typeof input.command === 'string' ? input.command : '';
      for (const match of patch.matchAll(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm)) paths.push(match[1].trim());
      for (const match of patch.matchAll(/^\+\+\+ b\/(.+)$/gm)) paths.push(match[1].trim());
    }
  } else {
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--prompt') prompt = args[++i] ?? '';
      else if (args[i] === '--path') paths.push(args[++i] ?? '');
    }
  }
  const result = clasificar({ prompt, paths });
  if (hookEvent) {
    const additionalContext = hookEvent === 'PreToolUse'
      ? (result.domains.length ? `Rutas afectadas: ${result.domains.join(', ')}; combina estas áreas con el contexto ya recuperado para la tarea.` : '')
      : (args.includes('--compact') ? contextoCompacto(result) : contexto(result));
    if (!additionalContext) return;
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: hookEvent, additionalContext } }));
  } else console.log(args.includes('--json') ? JSON.stringify(result, null, 2) : contexto(result) || 'Sin dominio detectado; continúa con AGENTS.md y la evidencia del código.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
