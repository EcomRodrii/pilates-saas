import { NextRequest, NextResponse } from 'next/server';
import { usuarioSupabaseConPaso } from '@/lib/auth-server';
import { CODIGO_SEGUNDO_PASO } from '@/lib/auth/doble-factor-reglas';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { ESTADOS_CLASE_COMPARTIDA } from '@/lib/social-companeras-reglas';
import { errorInterno } from '@/lib/errores-servidor';
import { escaparLike } from '@/lib/escapar-like';
import { marcaDelEstudio } from '@/lib/app-nativa/icono-estudio';
import { imagenDeEstudio } from '@/lib/imagenes-por-defecto';
import {
  estudiosComoAlumna, estudiosDeLaCuenta, nombreDePila, type FilaEstudioCuenta,
} from '@/lib/app-nativa/mis-estudios';
import { proximasDe, type ReservaConSesion } from '@/lib/app-nativa/capa-global';
import { novedadesDe } from '@/lib/descubrir/servidor';
import { bandejaDeLaCuenta } from '@/lib/mensajeria/bandeja-global';

export const dynamic = 'force-dynamic';

const SIN_CACHE = { 'Cache-Control': 'no-store' };

// GET /api/app/mis-estudios — la entrada de la app de iOS (`/app`): con la sesión
// de la persona, en qué estudios está y cómo (alumna o instructora), para llevarla
// a la app de SU estudio. Solo los estudios de quien pregunta (identidad del JWT,
// nunca un id que llegue en la petición) y solo lo que se enseña en la lista:
// nombre, ciudad, dirección de su app, icono y su nombre de pila para saludarla.
//
// Es una ruta de ARRANQUE: a una sesión a la que le falta el segundo paso le
// contesta `doble_factor_requerido` (y ningún dato) en vez de un 401, que la
// entrada leería como «sin sesión» y la mandaría a entrar otra vez, en bucle.
//
// Cuenta también las fichas con su email que aún no son suyas (la dio de alta el
// estudio, o vino importada, y nunca ha entrado): el email del JWT lo verificó
// Supabase, y la app del estudio las vincula al entrar con ese mismo criterio
// (`resolverSociaAutenticada`). Sin esto, a esa socia le decíamos «tu cuenta no
// está en ningún estudio».
export async function GET(req: NextRequest) {
  const r = await usuarioSupabaseConPaso(req);
  if (!r) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  if (r.paso === 'doble_factor') return NextResponse.json({ error: CODIGO_SEGUNDO_PASO }, { status: 403, headers: SIN_CACHE });
  const { userId, email } = r.usuario;
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'sin service-role' }, { status: 500 });

  try {
    const [suyas, porEmail, equipo] = await Promise.all([
      admin.from('socios').select('id, studio_id, nombre').eq('auth_user_id', userId).is('borrado_en', null).order('studio_id'),
      admin.from('socios').select('studio_id, nombre')
        .ilike('email', escaparLike(email.trim())).is('auth_user_id', null).is('borrado_en', null).order('studio_id'),
      admin.from('instructores').select('studio_id, nombre').eq('auth_user_id', userId).neq('activo', false).order('studio_id'),
    ]);
    if (suyas.error) throw suyas.error;
    if (porEmail.error) throw porEmail.error;
    if (equipo.error) throw equipo.error;
    const comoAlumna = estudiosComoAlumna(suyas.data ?? [], porEmail.data ?? []);
    const comoInstructora = new Set((equipo.data ?? []).map((f) => f.studio_id as string));
    const ids = [...new Set([...comoAlumna, ...comoInstructora])];
    // Respaldo para una cuenta sin nombre propio (el cliente prefiere el de la cuenta). Orden fijo: que no cambie solo.
    const nombre = nombreDePila([...(suyas.data ?? []), ...(equipo.data ?? []), ...(porEmail.data ?? [])].map((f) => f.nombre as string | null));
    // `?capa=1` (el camino nuevo de la app) añade lo que administra y sus próximas clases: todo de su cuenta.
    const capaGlobal = req.nextUrl.searchParams.get('capa') === '1';
    let propios: FilaEstudioCuenta[] = [];
    if (capaGlobal) {
      const r = await admin.from('studios').select('id, slug, nombre, ciudad, logo_url, color_primario').eq('owner_auth_user_id', userId);
      if (r.error) throw r.error;
      propios = (r.data ?? []) as FilaEstudioCuenta[];
    }

    let studios: (FilaEstudioCuenta & { imagen_bienvenida_url?: string | null })[] = [];
    if (ids.length > 0) {
      const r = await admin.from('studios')
        .select('id, slug, nombre, ciudad, logo_url, color_primario, imagen_bienvenida_url').in('id', ids);
      if (r.error) throw r.error;
      studios = r.data ?? [];
    }

    const fotos = new Map(studios.map((f) => [f.id, f.imagen_bienvenida_url ?? null]));
    const porSlug = new Map(studios.map((f) => [f.slug, f]));
    const estudios = await Promise.all(estudiosDeLaCuenta(studios, comoAlumna, comoInstructora).map(async ({ logo, color, ...e }) => {
      const fila = porSlug.get(e.slug)!;
      const portada = imagenDeEstudio('portada', fotos.get(fila.id) ?? null, e.slug);
      return { ...e, foto: portada, ...await marcaDelEstudio({ id: fila.id, nombre: e.nombre, logo_url: logo, color_primario: color }) };
    }));
    if (!capaGlobal) return NextResponse.json({ estudios, nombre }, { headers: SIN_CACHE });

    const propias = await Promise.all(estudiosDeLaCuenta(propios, new Set(), new Set()).map(async ({ slug, nombre: n, ciudad, logo, color }) => {
      const id = propios.find((p) => p.slug === slug)!.id;
      return { slug, nombre: n, ciudad, ...await marcaDelEstudio({ id, nombre: n, logo_url: logo, color_primario: color }) };
    }));
    // Solo las de las fichas que ya son suyas: una ficha unida por el email aún no enseña nada aquí.
    const proximas = await proximasClases(admin, (suyas.data ?? []).map((f) => f.id as string), new Map(studios.map((f) => [f.id, f.slug ?? ''])));
    // De los estudios a los que va y de los que sigue. Seguir no le da nada al estudio.
    const seguidos = await admin.from('estudios_seguidos').select('studio_id').eq('auth_user_id', userId).limit(200);
    // Miembro de verdad: su ficha ya enlazada o su equipo (una ficha unida solo por el email aún no).
    const miembroDe = [...new Set([...(suyas.data ?? []).map((f) => f.studio_id as string), ...comoInstructora])];
    const novedades = await novedadesDe([...new Set([...ids, ...(seguidos.data ?? []).map((f) => f.studio_id as string)])], 20, miembroDe);
    const completadas = await clasesCompletadas(admin, (suyas.data ?? []).map((f) => f.id as string));
    // Solo para la Bandeja (`&mensajes=1`), y solo de las fichas que ya son suyas. Si falla, la
    // Bandeja se queda en la lista de estudios sin previsualización.
    const mensajes = req.nextUrl.searchParams.get('mensajes') === '1'
      ? await bandejaDeLaCuenta(admin, userId, (suyas.data ?? []) as { id: string; studio_id: string }[], new Map(studios.map((f) => [f.id, f.slug])))
        .catch((e) => { console.error('app/mis-estudios:GET:mensajes', e); return []; })
      : undefined;
    return NextResponse.json({ estudios, nombre, propias, proximas, novedades, completadas, mensajes }, { headers: SIN_CACHE });
  } catch (err) {
    return errorInterno('app/mis-estudios:GET', err, 'No se han podido cargar tus estudios.');
  }
}

/** Cuántas clases ha asistido: solo un número, y solo de las fichas que ya son suyas. */
async function clasesCompletadas(admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>, socioIds: string[]) {
  if (socioIds.length === 0) return 0;
  const r = await admin.from('reservas').select('id', { count: 'exact', head: true }).in('socio_id', socioIds).eq('estado', 'ASISTIDA');
  if (r.error) throw r.error;
  return r.count ?? 0;
}

async function proximasClases(admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>, socioIds: string[], slugs: Map<string, string>) {
  if (socioIds.length === 0) return [];
  const ahora = new Date();
  const r = await admin.from('reservas')
    .select('studio_id, sesiones!inner(inicio, tipo_clase_id, instructor_id, cancelada)')
    .in('socio_id', socioIds).in('estado', ESTADOS_CLASE_COMPARTIDA).gt('sesiones.inicio', ahora.toISOString()).limit(500);
  if (r.error) throw r.error;
  const filas = proximasDe((r.data ?? []) as unknown as ReservaConSesion[], ahora);
  const unicos = (v: (string | null)[]) => [...new Set(v.filter((x): x is string => !!x))];
  const [tipos, quien] = await Promise.all([
    admin.from('tipos_clase').select('id, nombre').in('id', unicos(filas.map((f) => f.sesiones.tipo_clase_id))),
    admin.from('instructores').select('id, nombre').in('id', unicos(filas.map((f) => f.sesiones.instructor_id))),
  ]);
  if (tipos.error) throw tipos.error;
  if (quien.error) throw quien.error;
  const clase = new Map((tipos.data ?? []).map((t) => [t.id as string, t.nombre as string]));
  const instructora = new Map((quien.data ?? []).map((t) => [t.id as string, nombreDePila([t.nombre as string])]));
  return filas.map((f) => ({
    slug: slugs.get(f.studio_id) ?? '',
    inicio: f.sesiones.inicio,
    clase: clase.get(f.sesiones.tipo_clase_id ?? '') ?? 'Clase',
    instructora: instructora.get(f.sesiones.instructor_id ?? '') ?? null,
  }));
}
