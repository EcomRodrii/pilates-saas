// ROOM 58 — la fila «Protección de datos y acuerdo de encargo» en Configuración, en escritorio y en móvil, y que la
// pantalla no desborda en 390 px. Chromium real contra el servidor real (next dev) y un Supabase local; estudio ficticio.
// Uso: CHROMIUM=<ruta> node --experimental-strip-types supabase/verificacion/room58/10-menu-escritorio-movil.ts <carpeta-capturas>
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const APP = process.env.APP_URL ?? 'http://localhost:3000';
const URL_SB = process.env.SUPABASE_LOCAL_URL!, ANON = process.env.SUPABASE_LOCAL_ANON_KEY!, SRV = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY!;
const carpeta = process.argv[2] ?? '.'; mkdirSync(carpeta, { recursive: true });
const admin = createClient(URL_SB, SRV, { auth: { persistSession: false } });
const sufijo = Date.now().toString(36);
let fallos = 0;
const ok = (c: boolean, t: string, extra = '') => { console.log(`${c ? 'OK   ' : 'FALLA'} ${t}${extra ? ` — ${extra}` : ''}`); if (!c) fallos++; };
const email = `duena-m-${sufijo}@ensayo.invalid`, password = `ensayo-${sufijo}-1234`;
const { data: u } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
await admin.from('studios').insert({ id: `ensayoM-${sufijo}`, nombre: 'Estudio Ficticio M', plan: 'ESTUDIO', owner_auth_user_id: u!.user!.id, email, onboarding_descartado_en: new Date().toISOString(), slug: `ensayo-m-${sufijo}` });
const cli = createClient(URL_SB, ANON, { auth: { persistSession: false } });
const { data: s } = await cli.auth.signInWithPassword({ email, password });
const clave = `sb-${new URL(URL_SB).hostname.split('.')[0]}-auth-token`;
const b = await chromium.launch({ executablePath: process.env.CHROMIUM ?? undefined });

for (const [nombre, vp] of [['escritorio', { width: 1280, height: 900 }], ['movil', { width: 390, height: 844 }]] as const) {
  const ctx = await b.newContext({ viewport: vp, isMobile: nombre === 'movil', hasTouch: nombre === 'movil' });
  await ctx.addInitScript(([k, v]) => { localStorage.setItem(k, v); }, [clave, JSON.stringify(s!.session)] as const);
  const page = await ctx.newPage();
  await page.goto(`${APP}/configuracion`, { waitUntil: 'networkidle', timeout: 120000 });
  if (await page.getByText('Prefiero ir a mi panel').count()) { await page.getByText('Prefiero ir a mi panel').first().click(); await page.waitForLoadState('networkidle'); await page.goto(`${APP}/configuracion`, { waitUntil: 'networkidle', timeout: 120000 }); }
  const fila = page.getByText('Protección de datos y acuerdo de encargo').first();
  await fila.waitFor({ timeout: 30000 }).catch(() => {});
  ok(await fila.isVisible().catch(() => false), `${nombre}: la fila «Protección de datos y acuerdo de encargo» está en Configuración`);
  await page.screenshot({ path: `${carpeta}/menu-${nombre}.png`, fullPage: true });
  await fila.click().catch(() => {}); await page.waitForURL('**/configuracion/proteccion-datos', { timeout: 30000 }).catch(() => {});
  ok(page.url().endsWith('/configuracion/proteccion-datos'), `${nombre}: la fila lleva a la pantalla`, page.url());
  await page.waitForLoadState('networkidle');
  const ancho = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  ok(ancho.sw <= ancho.cw + 1, `${nombre}: la pantalla no desborda horizontalmente`, `${ancho.sw} ≤ ${ancho.cw}`);
  await page.getByRole('button', { name: 'Activar', exact: true }).first().waitFor({ timeout: 20000 }).catch(() => {}); const nAct = await page.getByRole('button', { name: 'Activar', exact: true }).count(); ok(nAct === 5, `${nombre}: los cinco controles son accesibles`, `${nAct}`);
  await page.screenshot({ path: `${carpeta}/pantalla-${nombre}.png`, fullPage: true });
  await ctx.close();
}
await b.close();
console.log(`\n${fallos === 0 ? 'TODO OK' : `${fallos} FALLO(S)`} · datos ficticios`);
process.exit(fallos === 0 ? 0 : 1);
