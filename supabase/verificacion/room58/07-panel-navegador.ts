// ROOM 58 — la MISMA pantalla que usará la propietaria (/configuracion/proteccion-datos), en un navegador real contra el
// servidor real (next dev) y un Supabase local real. Estudio ficticio con sus datos legales completos. Requiere que exista
// una versión de ensayo publicada (la deja 06-recorrido-dos-estudios.ts). No aprueba ningún acuerdo real.
// Uso: node --experimental-strip-types supabase/verificacion/room58/07-panel-navegador.ts <carpeta-capturas>
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';

const APP = process.env.APP_URL ?? 'http://localhost:3000';
const URL_SB = process.env.SUPABASE_LOCAL_URL!, ANON = process.env.SUPABASE_LOCAL_ANON_KEY!, SRV = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY!;
const carpeta = process.argv[2] ?? '.'; mkdirSync(carpeta, { recursive: true });
const admin = createClient(URL_SB, SRV, { auth: { persistSession: false } });
const sufijo = Date.now().toString(36);
let fallos = 0;
const ok = (c: boolean, t: string, extra = '') => { console.log(`${c ? 'OK   ' : 'FALLA'} ${t}${extra ? ` — ${extra}` : ''}`); if (!c) fallos++; };

const email = `duena-c-${sufijo}@ensayo.invalid`, password = `ensayo-${sufijo}-1234`;
const { data: u } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
await admin.from('studios').insert({ id: `ensayoC-${sufijo}`, nombre: 'Estudio Ficticio C', plan: 'ESTUDIO', owner_auth_user_id: u!.user!.id, email,
  onboarding_descartado_en: new Date().toISOString(), slug: `ensayo-c-${sufijo}`, razon_social: 'Estudio Ficticio C SL', nif: 'B22222222', direccion: 'Calle Inventada 3, Ciudad Ficticia' });
const cli = createClient(URL_SB, ANON, { auth: { persistSession: false } });
const { data: s0 } = await cli.auth.signInWithPassword({ email, password });
// Aceptar el acuerdo exige doble factor: la cuenta de ensayo activa un TOTP real y la sesión del navegador es aal2.
function base32(x: string): Buffer { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = ''; for (const ch of x.replace(/=+$/, '').toUpperCase()) bits += A.indexOf(ch).toString(2).padStart(5, '0'); const out: number[] = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); }
function totp(secreto: string): string { const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000))); const h = createHmac('sha1', base32(secreto)).update(c).digest(); const o = h[h.length - 1]! & 0xf; return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, '0'); }
const enr = await cli.auth.mfa.enroll({ factorType: 'totp', friendlyName: `ensayo-${sufijo}` });
if (enr.error || !enr.data) throw new Error(`enroll: ${enr.error?.message}`);
const ch = await cli.auth.mfa.challenge({ factorId: enr.data.id }); if (ch.error) throw new Error(`challenge: ${ch.error.message}`);
const ver = await cli.auth.mfa.verify({ factorId: enr.data.id, challengeId: ch.data.id, code: totp(enr.data.totp.secret) });
if (ver.error) throw new Error(`verify: ${ver.error.message}`);
const s = { session: (await cli.auth.getSession()).data.session ?? s0!.session };
const clave = `sb-${new URL(URL_SB).hostname.split('.')[0]}-auth-token`;

const b = await chromium.launch({ executablePath: process.env.CHROMIUM ?? undefined });
const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 1000 } });
await ctx.addInitScript(([k, v]) => { localStorage.setItem(k, v); }, [clave, JSON.stringify(s!.session)] as const);
const page = await ctx.newPage();
await page.goto(`${APP}/configuracion/proteccion-datos`, { waitUntil: 'networkidle', timeout: 120000 });
// Un estudio recién creado cae en el asistente de alta: se salta («Prefiero ir a mi panel») y se vuelve a la pantalla.
if (await page.getByText('Prefiero ir a mi panel').count()) {
  await page.getByText('Prefiero ir a mi panel').first().click(); await page.waitForLoadState('networkidle');
  await page.goto(`${APP}/configuracion/proteccion-datos`, { waitUntil: 'networkidle', timeout: 120000 });
}
await page.screenshot({ path: `${carpeta}/1-inicio.png`, fullPage: true });
const cuerpo = async () => (await page.locator('body').innerText());
ok((await cuerpo()).length > 200, 'la pantalla carga con la propietaria');
const t0 = await cuerpo();
ok(/menores/i.test(t0) && /salud/i.test(t0) && /IA|inteligencia/i.test(t0), 'muestra los tres controles (menores, salud, IA)');
const activar = page.getByRole('button', { name: 'Activar', exact: true });
ok(await activar.count() === 5, 'cinco controles (menores, salud, IA, evidencia SEPA, alta mínima), cada uno con su botón «Activar»', `${await activar.count()}`);
ok(await activar.nth(0).isDisabled(), 'menores: «Activar» deshabilitado hasta marcar la casilla de comprobación declarada');
await page.screenshot({ path: `${carpeta}/2-todo-apagado.png`, fullPage: true });
await activar.nth(1).click(); await page.waitForTimeout(1200);   // salud
await page.getByRole('button', { name: 'Activar', exact: true }).nth(1).click(); await page.waitForTimeout(1200); // IA (la lista se desplaza al desactivarse el anterior)
const { data: pol } = await admin.from('studios').select('politica_salud_desactivada, politica_ia_desactivada, politica_bloquear_menores').eq('id', `ensayoC-${sufijo}`).maybeSingle();
ok(pol?.politica_salud_desactivada === true && pol?.politica_ia_desactivada === true, 'activar salud e IA desde la pantalla lo guarda en la base', JSON.stringify(pol));
ok(pol?.politica_bloquear_menores === false, 'menores sigue apagado (no se tocó)');
await page.getByRole('checkbox').first().check();
ok(await page.getByRole('button', { name: 'Activar', exact: true }).first().isEnabled(), 'menores: marcada la casilla, «Activar» se habilita');
await page.getByRole('button', { name: 'Activar', exact: true }).first().click(); await page.waitForTimeout(1200);
const { data: pol2 } = await admin.from('studios').select('politica_bloquear_menores').eq('id', `ensayoC-${sufijo}`).maybeSingle();
ok(pol2?.politica_bloquear_menores === true, 'menores activado desde la pantalla (con la comprobación declarada confirmada)');
await page.screenshot({ path: `${carpeta}/3-controles-activos.png`, fullPage: true });

// Acuerdo
const t1 = await cuerpo();
ok(/ENSAYO|versi/i.test(t1), 'muestra la versión de ensayo publicada');
const campos = page.locator('input:not([type=checkbox])');
await campos.nth(await campos.count() - 2).fill('Carla Ficticia');
await campos.nth(await campos.count() - 1).fill('Administradora');
await page.getByRole('checkbox').nth(await page.getByRole('checkbox').count() - 2).check();
await page.getByRole('checkbox').last().check();
await page.screenshot({ path: `${carpeta}/4-acuerdo-relleno.png`, fullPage: true });
const botonAceptar = page.getByRole('button', { name: 'Aceptar el acuerdo' });
ok(await botonAceptar.isEnabled(), 'con nombre, cargo y lectura confirmada el botón de aceptar se habilita');
await botonAceptar.click(); await page.waitForTimeout(1500);
const { data: ac } = await admin.from('dpa_aceptaciones').select('id, firmante_nombre, firmante_cargo, estudio_identidad').eq('studio_id', `ensayoC-${sufijo}`).maybeSingle();
ok(ac?.firmante_nombre === 'Carla Ficticia' && (ac?.estudio_identidad as { nif?: string } | null)?.nif === 'B22222222', 'la aceptación quedó registrada con el firmante y la identidad del estudio', JSON.stringify(ac));
await page.screenshot({ path: `${carpeta}/5-aceptado.png`, fullPage: true });
const [descarga] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }).catch(() => null), page.getByRole('button', { name: /descarg/i }).or(page.getByRole('link', { name: /descarg/i })).first().click().catch(() => {})]);
if (descarga) {
  const ruta = `${carpeta}/${descarga.suggestedFilename()}`; await descarga.saveAs(ruta);
  const txt = readFileSync(ruta, 'utf8');
  ok(txt.includes('TEXTO DE ENSAYO') && txt.includes('Carla Ficticia') && txt.includes(ac?.id ?? '¿'), 'el fichero descargado desde el navegador lleva el texto de ensayo, la firmante y el identificador', `${descarga.suggestedFilename()} · ${txt.length} bytes`);
} else ok(false, 'descarga desde el navegador');
await b.close();
console.log(`\n${fallos === 0 ? 'TODO OK' : `${fallos} FALLO(S)`} · panel real, datos ficticios`);
process.exit(fallos === 0 ? 0 : 1);
