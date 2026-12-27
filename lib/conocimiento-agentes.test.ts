import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const sections = JSON.parse(read('docs/agent-knowledge/sections.json')) as {
  original_lines: number;
  sections: Array<{ title: string; path: string; start_line: number; end_line: number; sha256: string; domains: string[] }>;
};
const digest = (content: string) => createHash('sha256').update(content).digest('hex');
const knowledgeIndexPath = join(root, 'docs/agent-knowledge/INDEX.md');
const knowledgeIndex = readFileSync(knowledgeIndexPath, 'utf8');

test('las 39 secciones del OS original están completas, ordenadas y con hash íntegro', () => {
  assert.equal(sections.sections.length, 56);
  let nextLine = 1;
  for (const section of sections.sections) {
    assert.equal(section.start_line, nextLine, `${section.title}: hueco o solapamiento en el origen`);
    const stored = read(section.path);
    const bodyStart = stored.indexOf('\n') + 1;
    const notesStart = stored.indexOf('<!-- verified-notes -->', bodyStart);
    assert.ok(notesStart >= bodyStart, `${section.title}: falta el espacio de notas verificadas`);
    const content = stored.slice(bodyStart, notesStart);
    assert.equal(digest(content), section.sha256, `${section.title}: cambió el contenido preservado`);
    assert.ok(section.domains.length, `${section.title}: sin dominio recuperable`);
    const relativeLink = `./sections/${section.path.split('/').at(-1)}`;
    assert.ok(knowledgeIndex.includes(`${relativeLink})`), `${section.title}: no aparece en el índice`);
    assert.ok(existsSync(resolve(dirname(knowledgeIndexPath), relativeLink)), `${section.title}: enlace roto en el índice`);
    nextLine = section.end_line + 1;
  }
  assert.equal(nextLine - 1, sections.original_lines);
  for (const [, target] of knowledgeIndex.matchAll(/\]\((\.[^)]+)\)/g)) {
    assert.ok(existsSync(resolve(dirname(knowledgeIndexPath), target)), `Enlace del índice roto: ${target}`);
  }
});

// Eran 138: el alta nueva (27-dic-2026) borró tres pruebas que la citaban y las sustituyen dos.
test('las 137 referencias detectadas antes del cambio siguen existiendo y apuntan al índice compatible', () => {
  const baseline = JSON.parse(read('docs/agent-knowledge/references-v1.json')) as { files: string[] };
  assert.equal(baseline.files.length, 137);
  for (const path of baseline.files) {
    const content = read(path);
    assert.match(content, /tentare-os\.md|CLAUDE\.md|AGENTS\.md|\.claude\/agents|\.claude\/skills|skills-lock/, `${path}: referencia previa desaparecida`);
  }
  assert.match(read('.claude/tentare-os.md'), /docs\/agent-knowledge\/INDEX\.md/);
});

test('el contexto permanente tiene presupuesto y no importa el archivo completo', () => {
  const agents = read('AGENTS.md');
  const claude = read('CLAUDE.md');
  assert.ok(Buffer.byteLength(agents) + Buffer.byteLength(claude) <= 8192, 'AGENTS.md + CLAUDE.md superan 8 KiB');
  assert.match(claude, /^@AGENTS\.md/m);
  assert.doesNotMatch(claude, /@\.claude\/tentare-os\.md/);
});

test('cada skill Tentare tiene una fuente canónica Codex y un puente Claude funcional', () => {
  const names = ['context7', 'tentare-reservas', 'tentare-pagos', 'tentare-supabase', 'tentare-frontend', 'tentare-integraciones', 'tentare-producto', 'tentare-calidad', 'tentare-seo-growth'];
  let descriptions = 0;
  for (const name of names) {
    const canonical = `.agents/skills/${name}/SKILL.md`;
    const alias = `.claude/skills/${name}`;
    const stat = lstatSync(join(root, alias));
    assert.ok(stat.isSymbolicLink(), `${alias}: no es un symlink al contenido compartido`);
    assert.equal(readlinkSync(join(root, alias)), `../../.agents/skills/${name}`);
    const skill = read(canonical);
    const description = skill.match(/^description: (.+)$/m)?.[1];
    assert.ok(description, `${name}: falta disparador para descubrimiento automático`);
    assert.ok(description!.length <= 1000, `${name}: descripción demasiado larga`);
    descriptions += description!.length;
  }
  assert.ok(descriptions < 8000, 'las descripciones superan el presupuesto documentado por Codex');
});

test('los subagentes Claude delegan el conocimiento a las mismas skills, no a reglas/MCP obsoletos', () => {
  const files = ['tentare-arquitecto', 'tentare-performance', 'tentare-producto', 'tentare-qa', 'tentare-refactor', 'tentare-seguridad', 'tentare-stripe', 'tentare-supabase', 'tentare-ux'];
  for (const name of files) {
    const body = read(`.claude/agents/${name}.md`);
    assert.match(body, /^skills:\n/m, `${name}: no carga una skill compartida`);
    assert.doesNotMatch(body, /mcp__[\w-]+__/, `${name}: conserva un ID MCP ligado a otro host`);
    for (const skill of body.matchAll(/^  - (tentare-[\w-]+)$/gm)) assert.ok(read(`.agents/skills/${skill[1]}/SKILL.md`), `${name}: skill ausente`);
  }
});

test('ambos clientes tienen hooks de intención y de edición por ruta', () => {
  const codex = JSON.parse(read('.codex/hooks.json'));
  const claude = JSON.parse(read('.claude/settings.json')).hooks;
  for (const hooks of [codex.hooks, claude]) {
    assert.ok(hooks.UserPromptSubmit?.length);
    assert.ok(hooks.PreToolUse?.length);
    assert.match(JSON.stringify(hooks.UserPromptSubmit), /agent-context\.mjs.*hook-intent/);
    assert.match(JSON.stringify(hooks.PreToolUse), /agent-context\.mjs.*hook-path/);
  }
  assert.match(JSON.stringify(codex.hooks.SessionStart), /--skills=impeccable/);
  assert.match(read('.claude/hooks/session-start.sh'), /reloadSkills/);
});

test('el clasificador une intención y rutas para tareas multi-dominio', async () => {
  const mod = await import('../scripts/agent-context.mjs');
  const result = mod.clasificar({
    prompt: 'corrige el reintento de la devolución de una reserva y su aislamiento',
    paths: ['supabase/migrations/20261213000000_fix.sql', 'lib/billing/devolucion.ts', 'components/reservas/pago.tsx'],
  });
  assert.deepEqual(result.domains, ['reservas', 'pagos', 'supabase-seguridad', 'frontend']);
  assert.ok(result.skills.includes('tentare-reservas'));
  assert.ok(result.skills.includes('tentare-pagos'));
  assert.ok(result.skills.includes('tentare-supabase'));
  assert.ok(result.sections.length > 0);
  assert.ok(result.verifications.some((item: string) => item.includes('supabase/tests')));
});

test('los 56 fragmentos son recuperables por el clasificador y las convenciones comunes se añaden condicionalmente', async () => {
  const { clasificar } = await import('../scripts/agent-context.mjs');
  const prompts: Record<string, string> = { reservas: 'reserva', pagos: 'pago', 'supabase-seguridad': 'supabase', frontend: 'componente', 'integraciones-producto': 'webhook', producto: 'funcionalidad', calidad: 'bug' };
  for (const section of sections.sections) {
    const selectable = section.domains.filter((domain) => prompts[domain]);
    assert.ok(selectable.length || section.domains.includes('core'), `${section.path}: etiquetas desconocidas ${section.domains}`);
    const result = clasificar({ prompt: prompts[selectable[0]] ?? 'reserva' });
    assert.ok(result.sections.some((candidate: { path: string }) => candidate.path === section.path), `${section.path}: no recuperable`);
  }
  const result = clasificar({ prompt: 'reserva' });
  for (const section of sections.sections.slice(0, 3)) assert.ok(result.sections.some((candidate: { path: string }) => candidate.path === section.path));
});

test('la recuperación sigue dependencias locales indirectas y conserva tareas ambiguas por ruta', async () => {
  const { clasificar } = await import('../scripts/agent-context.mjs');
  const result = clasificar({ prompt: 'arregla esta ruta', paths: ['app/api/reservas/crear/route.ts'] });
  assert.ok(result.domains.includes('reservas'));
  assert.ok(result.domains.includes('supabase-seguridad'), 'la ruta importa helpers de Supabase');
  assert.ok(result.skills.includes('tentare-supabase'));
});

test('los hooks reciben contexto condicional y no devuelven el texto privado de entrada', () => {
  const stdout = execFileSync(process.execPath, ['scripts/agent-context.mjs', '--hook-intent'], {
    cwd: root,
    input: JSON.stringify({ prompt: 'revisa RLS y webhooks de pagos' }),
    encoding: 'utf8',
  });
  const payload = JSON.parse(stdout);
  assert.equal(payload.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.match(payload.hookSpecificOutput.additionalContext, /tentare-pagos/);
  assert.match(payload.hookSpecificOutput.additionalContext, /tentare-supabase/);
  assert.match(payload.hookSpecificOutput.additionalContext, /docs\/agent-knowledge\/sections\//);
  assert.doesNotMatch(payload.hookSpecificOutput.additionalContext, /revisa RLS y webhooks/);
});

test('el hook PreToolUse entiende patch de Codex y recupera varios dominios antes de editar', () => {
  const patch = '*** Begin Patch\n*** Update File: supabase/migrations/facturacion.sql\n*** Update File: lib/billing/webhook.ts\n*** End Patch';
  const stdout = execFileSync(process.execPath, ['scripts/agent-context.mjs', '--hook-path'], {
    cwd: root, input: JSON.stringify({ tool_name: 'apply_patch', tool_input: patch }), encoding: 'utf8',
  });
  const payload = JSON.parse(stdout);
  assert.equal(payload.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.match(payload.hookSpecificOutput.additionalContext, /supabase-seguridad/);
  assert.match(payload.hookSpecificOutput.additionalContext, /pagos/);
  assert.ok(Buffer.byteLength(payload.hookSpecificOutput.additionalContext) < 400, 'el hook repetido debe ser compacto');
});


test('los 16 agentes Claude tienen modelos, herramientas y límites explícitos', () => {
  const groups = {
    haiku: ['Explore'],
    opus: ['tentare-arquitecto', 'tentare-seguridad', 'tentare-stripe', 'tentare-supabase'],
    sonnet: [
      'tentare-backend', 'tentare-frontend', 'tentare-ios',
      'tentare-reservas', 'tentare-integraciones', 'tentare-qa',
      'tentare-performance', 'tentare-refactor', 'tentare-producto',
      'tentare-ux', 'tentare-devops',
    ],
  };

  const writers = new Set([
    'tentare-backend', 'tentare-frontend',
    'tentare-ios', 'tentare-refactor',
  ]);

  for (const [model, names] of Object.entries(groups)) {
    for (const name of names) {
      const body = read(`.claude/agents/${name}.md`);
      const front = body.split('---')[1] ?? '';

      assert.match(front, new RegExp(`^name: ${name}$`, 'm'));
      assert.match(front, new RegExp(`^model: ${model}$`, 'm'));
      assert.match(front, /^effort: (low|medium|high)$/m);

      const turns = Number(front.match(/^maxTurns: (\d+)$/m)?.[1]);
      assert.ok(turns >= 1 && turns <= 35, `${name}: límite inválido`);

      const tools = front.match(/^tools: (.+)$/m)?.[1]
        .split(',').map(tool => tool.trim()) ?? [];

      const expected = writers.has(name)
        ? ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash']
        : ['Read', 'Grep', 'Glob'];

      assert.deepEqual(tools.sort(), expected.sort(), `${name}: herramientas incorrectas`);
      assert.doesNotMatch(front, /^permissionMode: bypassPermissions$/m);
      assert.doesNotMatch(front, /^isolation:/m);
      assert.doesNotMatch(front, /^memory:/m);

      for (const skill of front.matchAll(/^  - (tentare-[\w-]+)$/gm)) {
        assert.ok(existsSync(join(root, `.agents/skills/${skill[1]}/SKILL.md`)));
      }
    }
  }
});


test('Claude compacta el contexto sin alterar el comportamiento de Codex', () => {
  const input = JSON.stringify({
    prompt: 'Revisa reservas, Stripe, webhooks y permisos RLS',
  });

  const run = (args: string[]) => JSON.parse(execFileSync(
    process.execPath,
    ['scripts/agent-context.mjs', '--hook-intent', ...args],
    { cwd: root, input, encoding: 'utf8' },
  )).hookSpecificOutput.additionalContext;

  const original = run([]);
  const compact = run(['--compact']);

  assert.ok(Buffer.byteLength(compact) < Buffer.byteLength(original) * 0.5);

  for (const domain of ['reservas', 'pagos', 'supabase-seguridad']) {
    assert.ok(original.includes(domain));
    assert.ok(compact.includes(domain));
  }

  assert.ok(compact.includes('docs/agent-knowledge/INDEX.md'));

  assert.match(read('.claude/settings.json'), /--hook-intent --compact/);
  assert.doesNotMatch(read('.codex/hooks.json'), /--compact/);
});
