import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';

type Fila = Record<string, unknown>;
type Respuesta = { data: Fila[] | Fila | null; count: number; error: { message: string } | null };
const estado = { filas: [] as Fila[], pausados: new Set<string>(), errorRpc: false, datoRpcInvalido: false, rpcParcial: false, consultas: [] as string[], rpc: [] as (string | undefined)[] };
class Consulta implements PromiseLike<Respuesta> {
  filtros: ((f: Fila) => boolean)[] = [];
  max = Infinity; uno = false; head = false;
  readonly tabla: string;
  constructor(tabla: string) { this.tabla = tabla; estado.consultas.push(tabla); }
  select(_columnas: string, opciones?: { head?: boolean }) { this.head = opciones?.head === true; return this; }
  not(col: string, op: string, valor: unknown) {
    if (op === 'in') {
      const ids = JSON.parse(`[${String(valor).slice(1, -1)}]`) as string[];
      this.filtros.push((f) => !ids.includes(String(f[col])));
    } else { assert.equal(op, 'is'); this.filtros.push((f) => f[col] !== valor); }
    return this;
  }
  eq(col: string, valor: unknown) { this.filtros.push((f) => f[col] === valor); return this; }
  is(col: string, valor: unknown) { return this.eq(col, valor); }
  in(col: string, valores: unknown[]) { this.filtros.push((f) => valores.includes(f[col])); return this; }
  gt(col: string, valor: string) { this.filtros.push((f) => String(f[col]) > valor); return this; }
  gte(col: string, valor: string) { this.filtros.push((f) => String(f[col]) >= valor); return this; }
  lt(col: string, valor: string) { this.filtros.push((f) => String(f[col]) < valor); return this; }
  ilike(col: string, valor: string) {
    const re = new RegExp(`^${valor.replaceAll('%', '.*').replaceAll('_', '.')}$`, 'iu');
    this.filtros.push((f) => re.test(String(f[col]))); return this;
  }
  or() { return this; }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  range() { return this; }
  maybeSingle() { this.uno = true; return this; }
  respuesta(): Respuesta {
    let filas = this.tabla === 'studios' ? estado.filas : [];
    if (['sesiones', 'reservas', 'socios'].includes(this.tabla)) filas = estado.filas.flatMap((f) =>
      Array.from({ length: this.tabla === 'socios' ? 3 : 1 }, (_, n) => ({
        id: String(n), studio_id: f.id, inicio: '2099-01-01T10:00:00Z', creado_en: new Date().toISOString(), borrado_en: null, cancelada: false,
      })));
    const data = filas.filter((f) => this.filtros.every((predicado) => predicado(f))).slice(0, this.max);
    return { data: this.head ? null : this.uno ? data[0] ?? null : data, count: data.length, error: null };
  }
  then<T = Respuesta, E = never>(ok?: ((v: Respuesta) => T | PromiseLike<T>) | null, mal?: ((e: unknown) => E | PromiseLike<E>) | null): Promise<T | E> {
    return Promise.resolve(this.respuesta()).then(ok, mal);
  }
}
const adminFalso = {
  from: (tabla: string) => new Consulta(tabla),
  rpc: async (_nombre: string, args: { p_studio_id?: string }, opciones: { count: string }) => {
    assert.equal(opciones.count, 'exact');
    assert.equal(_nombre, 'estudios_en_pausa'); estado.rpc.push(args.p_studio_id);
    const data = [...estado.pausados].filter((id) => !args.p_studio_id || id === args.p_studio_id)
      .map((studio_id) => ({ studio_id, en_pausa: true })).concat([{ studio_id: 'aviso-21', en_pausa: false }]);
    return { data: estado.datoRpcInvalido ? null : data, count: data.length + (estado.rpcParcial ? 1 : 0), error: estado.errorRpc ? { message: 'fallo sintético' } : null };
  },
};
Object.assign(globalThis, { pausaVistaAdmin: adminFalso, pausaVistaIds: () => estado.pausados });
const falso = (codigo: string) => `data:text/javascript,${encodeURIComponent(codigo)}`;
const DOBLES: Record<string, string> = {
  '@/lib/db/supabase-admin': falso('export const getSupabaseAdmin = () => globalThis.pausaVistaAdmin;'),
  '@/lib/rate-limit': falso('export const enforceRateLimit = async () => null;'),
  '@/lib/errores-servidor': falso('export const errorInterno = () => Response.json({ error: "lectura" }, { status: 500 });'),
  '@/lib/app-nativa/icono-estudio': falso('export const marcaDelEstudio = async () => ({ icono: "ficticio", color: null });'),
  '@/lib/publico/estudio-en-pausa': falso('export const estudiosEnPausa = async () => globalThis.pausaVistaIds();'),
  '@/lib/db/supabase-data-admin': falso('export const aforoApartadasDe = async () => []; export const fetchPublicStudioData = async () => ({ studio: {}, sesiones: [], tiposClase: [], salas: [], instructores: [], aforoReservas: [], aforoApartadas: [], spots: [], sustitucionesConfirmadas: [], planesTarifa: [] });'),
  '@/lib/supabase-data': falso('export const fetchAllRows = async (_a, _b, leer) => { const r = await leer(0,999); return { data: r.data ?? [], error: r.error }; };'),
  '@/lib/panel-marca': falso('export const MARCA_DE_FABRICA = { primary: "#111111" };'),
  '@/lib/booking-logic': falso('export const apartadasPorSesion = () => new Map(); export const plazasLibresParaReservar = () => 1;'),
  '@/lib/reservar/construir-slots': falso('export const construirSlots = () => [];'),
  '@/lib/auth/admin-host': falso('export const debeRedirigirPanelAAdmin = () => false;'),
  '@/lib/seo/paginas': falso('export const PAGINAS = []; export const BASE_URL = "https://ficticio.invalid"; export const urlDe = p => BASE_URL + p;'),
  '@/lib/network/publico': falso('export const ciudadesIndexables = async () => []; export const slugCiudadUrl = x => x;'),
  '@/lib/ayuda/registro': falso('export const ARTICULOS = []; export const CATEGORIAS = []; export const ultimaActualizacion = () => null; export const urlArticulo = () => "/ayuda";'),
  '@/lib/recursos/schema': falso('export const imagenesSitemap = () => [];'),
  '@/lib/seo/imagenes-web': falso('export const imagenesDePagina = () => [];'),
  '@/lib/editions/publicacion': falso('export const VARIABLE_APROBADAS = "TEST_EDICIONES"; export const aprobadasDe = () => []; export const enlazable = () => true;'),
};
const fichaFalsa = falso('export const tarifasPublicas = () => [];');
const portalFalso = falso('export const categoriasDe = () => [];');
registerHooks({ resolve: (e, contexto, sig) => {
  const url = DOBLES[e] ?? (contexto.parentURL?.endsWith('/lib/descubrir/servidor.ts') ? e === './ficha-google' ? fichaFalsa : e === './portal' ? portalFalso : undefined : undefined);
  return url ? { url, shortCircuit: true } : sig(e, contexto);
} });
const { NextRequest } = await import('next/server');
const { GET: buscarIOS } = await import('../../app/api/public/app/estudios/route.ts');
const { GET: descubrirAPI } = await import('../../app/api/public/app/descubrir/route.ts');
const { buscarEstudiosPublicos, obtenerEstudioPublicoPorSlug } = await import('../network/publico-estudios.ts');
const { estudioIndexable, slugsEstudiosIndexables } = await import('../seo/estudio-indexable-servidor.ts');
const { directorioDeEstudios, fichaDeEstudio } = await import('../descubrir/servidor.ts');
const { sinPausados } = await import('../descubrir/pausa-publica.ts');
const { default: sitemap } = await import('../../app/sitemap.ts');
const admin = adminFalso as unknown as SupabaseClient;
const fila = (id: string, resto: Fila = {}): Fila => ({
  id, slug: id, nombre: `Centro ${id}`, direccion: 'Dirección ficticia', ciudad: 'Ficticia', codigo_postal: null,
  es_demo: false, excluir_de_metricas: false, pagina_publica_oculta: false, visible_en_app: true,
  visible_en_network: true, subscription_status: 'active', suspendido_en: null,
  'instructores.activo': true, 'sesiones.inicio': '2099-01-01T10:00:00Z', ...resto,
});
const pedir = () => new NextRequest('https://ficticio.invalid/api/public/app/estudios?q=centro');
beforeEach(() => {
  estado.filas = [fila('pausado'), fila('real'), fila('aviso-21')]; estado.pausados = new Set(['pausado']);
  estado.errorRpc = false; estado.datoRpcInvalido = false; estado.rpcParcial = false; estado.consultas = []; estado.rpc = [];
});

test('búsqueda iOS: fuera el pausado, sigue el aviso de 21 días, una RPC por listado', async () => {
  const respuesta = await buscarIOS(pedir()); assert.equal(respuesta.status, 200);
  const json = await respuesta.json(); assert.deepEqual(json.estudios.map((e: { slug: string }) => e.slug), ['real', 'aviso-21']);
  assert.equal(estado.rpc.length, 1); assert.equal(respuesta.headers.get('cache-control'), 'no-store');
});
test('iOS excluye antes de limit(40): los pausados no desplazan al estudio real', async () => {
  estado.filas = [...Array.from({ length: 41 }, (_, n) => fila(`pausa-${n}`)), fila('real')];
  estado.pausados = new Set(estado.filas.slice(0, 41).map((f) => String(f.id)));
  assert.deepEqual((await (await buscarIOS(pedir())).json()).estudios.map((e: { slug: string }) => e.slug), ['real']);
  assert.equal(estado.rpc.length, 1);
});
test('iOS no anuncia resultados ni inventa éxito si falla o falta la lectura de pausa', async () => {
  for (const fallo of ['errorRpc', 'datoRpcInvalido'] as const) {
    estado[fallo] = true; assert.equal((await buscarIOS(pedir())).status, 500); estado[fallo] = false;
  }
  assert.deepEqual(estado.consultas, []);
});
test('Network listado respeta su opt-in propio: página de reservas oculta no equivale a Network oculto', async () => {
  estado.filas.push(fila('solo-network', { pagina_publica_oculta: true }), fila('fuera-network', { visible_en_network: false }));
  const r = await buscarEstudiosPublicos(admin, { q: null, ciudad: null }); assert.ok('estudios' in r);
  assert.deepEqual(r.estudios.map((e) => e.slug), ['real', 'aviso-21', 'solo-network']); assert.equal(estado.rpc.length, 1);
});
test('Network ficha no anuncia el pausado ni consulta sus instructoras; conserva al activo', async () => {
  assert.equal(await obtenerEstudioPublicoPorSlug(admin, 'pausado'), null); assert.deepEqual(estado.consultas, ['studios']);
  const r = await obtenerEstudioPublicoPorSlug(admin, 'real'); assert.equal(r?.estudio.slug, 'real');
});
test('Network: error de listado explícito y error de ficha propagado, nunca un 404 falso por pausa incierta', async () => {
  estado.errorRpc = true; assert.ok('error' in await buscarEstudiosPublicos(admin, { q: null, ciudad: null }));
  await assert.rejects(obtenerEstudioPublicoPorSlug(admin, 'real'), /verificar la pausa/);
});
test('metadata SEO: pausado noindex sin contar actividad; activo con señal válida sí indexa', async () => {
  assert.equal(await estudioIndexable('pausado'), false); assert.deepEqual(estado.consultas, []);
  assert.equal(await estudioIndexable('real'), true);
});
test('índice SEO: una sola lectura de pausa para todas las candidatas', async () => {
  assert.deepEqual(await slugsEstudiosIndexables(admin), ['real', 'aviso-21']); assert.equal(estado.rpc.length, 1);
});
test('SEO ante error de pausa: noindex y ninguna URL de estudio en el índice', async () => {
  estado.errorRpc = true; assert.equal(await estudioIndexable('real'), false); assert.deepEqual(await slugsEstudiosIndexables(admin), []);
});
test('Descubrir y directorio no anuncian pausados, sin RPC por resultado', async () => {
  assert.deepEqual((await directorioDeEstudios()).map((e) => e.slug), ['real', 'aviso-21']); assert.equal(estado.rpc.length, 1);
  estado.rpc = []; const r = await descubrirAPI(pedir()); assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).estudios.map((e: { slug: string }) => e.slug), ['real', 'aviso-21']); assert.equal(estado.rpc.length, 1);
});
test('ficha compartida de Descubrir conserva aviso de pausa y noindex; la ficha pública de app queda fuera', async () => {
  assert.equal(await fichaDeEstudio('pausado'), null);
  const compartida = await fichaDeEstudio('pausado', new Date(), { conPausa: true }); assert.equal(compartida?.estudio.enPausa, true);
  assert.equal(await estudioIndexable('pausado'), false);
});
test('Descubrir ante error: no devuelve anuncios como si la pausa fuera conocida', async () => {
  estado.errorRpc = true; await assert.rejects(directorioDeEstudios(), /verificar la pausa/);
  assert.equal((await descubrirAPI(pedir())).status, 500);
});
test('sitemap real comparte una lectura entre índice SEO y directorio y excluye ambos enlaces del pausado', async () => {
  const urls = (await sitemap()).map((e) => e.url); assert.equal(estado.rpc.length, 1);
  for (const prefijo of ['estudios', 'reservar']) {
    assert.ok(urls.includes(`https://ficticio.invalid/${prefijo}/real`));
    assert.ok(!urls.includes(`https://ficticio.invalid/${prefijo}/pausado`));
  }
});
test('sitemap ante lectura incierta: sin URLs de estudios ni RPC por candidata', async () => {
  estado.errorRpc = true; assert.deepEqual(await sitemap(), []); assert.equal(estado.rpc.length, 1);
});
test('IDs reservados se mantienen como literales, sin ampliar el filtro PostgREST', () => {
  const ids = ['normal', 'con,coma', 'comilla"barra\\', 'paréntesis()']; let filtro = '';
  sinPausados({ not: (_c: string, _o: string, valor: string) => { filtro = valor; } }, new Set(ids));
  assert.deepEqual(JSON.parse(`[${filtro.slice(1, -1)}]`), ids);
});

test('una respuesta de pausa recortada no se toma por una lista completa', async () => {
  estado.rpcParcial = true; assert.equal((await buscarIOS(pedir())).status, 500);
  assert.deepEqual(await slugsEstudiosIndexables(admin), []); assert.deepEqual(estado.consultas, []);
});

// Evaluar la función de metadata real sin montar React/JSX ni arrancar Next.
test('metadata de la ficha web real devuelve noindex para un pausado compartido', async () => {
  const fuente = readFileSync(new URL('../../app/estudios/[slug]/page.tsx', import.meta.url), 'utf8');
  const principio = fuente.indexOf('export async function generateMetadata');
  const fin = fuente.indexOf('export default async function FichaPublica');
  assert.ok(principio >= 0 && fin > principio);
  const funcion = stripTypeScriptTypes(fuente.slice(principio, fin).replace('export ', ''));
  type Generar = (p: { params: Promise<{ slug: string }> }) => Promise<{ robots: { index: boolean } }>;
  const crear = new Function('cargar', 'tituloFicha', 'resumenFicha', 'BASE_URL', 'estudioIndexable', `${funcion}; return generateMetadata;`);
  const generar = crear(async () => ({ ficha: { estudio: {} }, estudio: { id: 'pausado' }, datos: {} }),
    () => 'Estudio ficticio', () => 'Resumen ficticio', 'https://ficticio.invalid', estudioIndexable) as Generar;
  const metadata = await generar({ params: Promise.resolve({ slug: 'pausado' }) });
  assert.equal(metadata.robots.index, false);
});
