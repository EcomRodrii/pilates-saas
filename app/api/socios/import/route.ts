import { NextRequest, NextResponse } from 'next/server';
import { altaBloqueadaPorMenor, comprobarEdadAlta } from '@/lib/politica-datos';
import { CLAVE_AUTORIZACION_TUTOR, decidirAltaDeMenor } from '@/lib/menores/autorizacion-tutor';
import { leerPoliticaEstudio } from '@/lib/politica-datos-servidor';
import { verificarSesionStaff } from '@/lib/auth-server';
import { errorInterno } from '@/lib/errores-servidor';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { claveNombre, emailValido, nombresExistentes, parsearFecha } from '@/lib/csv';
import { uid } from '@/lib/utils';
import { registrarIdsBatch, RE_BATCH_ID } from '@/lib/migracion/batches';
import { catalogo } from '@/lib/migracion/catalogo';
import { puedeGestionarClientas } from '@/lib/permisos-reglas';
import { enforceRateLimit } from '@/lib/rate-limit';

// Una importación con miles de filas hace varios lotes secuenciales de INSERT;
// damos margen sobre el default de Vercel para que no corte a medias.
export const maxDuration = 60;

// Importación masiva de socias desde CSV. Autenticada (JWT de staff), scopeada al
// estudio de la sesión (NO se fía del body para el studio_id), con dedup contra
// los emails ya existentes del estudio. Solo PROPIETARIO y RECEPCION.

const MAX_FILAS = 5000;
const LOTE = 500;

interface FilaEntrada {
  nombre?: string;
  apellidos?: string;
  email?: string;
  telefono?: string | null;
  nif?: string | null;
  tags?: string[];
  // Migración: 'YYYY-MM-DD' o null (el cliente ya parsea; el servidor revalida).
  fechaAlta?: string | null;
  direccion?: string | null;
  fechaNacimiento?: string | null;
  // Menores con autorización declarada (solo si el estudio lo activó): quién autoriza y su vínculo.
  tutorNombre?: string | null;
  tutorVinculo?: string | null;
}

const MENSAJE_IMPORT_EDAD = 'Hay clientes sin fecha de nacimiento y este estudio no admite menores: confirma que todos tienen 18 años o más para importarlos.';

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'socios-import', { max: 10, windowSeconds: 60 });
  if (limited) return limited;

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarClientas(sesion.rol)) {
    return NextResponse.json({ error: 'No tienes permiso para importar miembros' }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as { rows?: FilaEntrada[]; batchId?: string; confirmaMayoresDeEdad?: boolean } | null;
  const filas = body?.rows;
  // Migración Mágica: si viene batchId válido, los ids creados se registran en
  // migracion_batches para poder deshacer esta ejecución exacta con un clic.
  const batchId = typeof body?.batchId === 'string' && RE_BATCH_ID.test(body.batchId) ? body.batchId : null;
  if (!Array.isArray(filas)) {
    return NextResponse.json({ error: 'Formato inválido: falta el array "rows"' }, { status: 400 });
  }
  if (filas.length === 0) {
    return NextResponse.json({ error: 'No hay filas que importar' }, { status: 400 });
  }
  if (filas.length > MAX_FILAS) {
    return NextResponse.json({ error: `Máximo ${MAX_FILAS} filas por importación` }, { status: 413 });
  }

  // Emails ya existentes en el estudio (dedup case-insensitive).
  //
  // Paginado a propósito: sin `.range()` PostgREST corta en 1000 filas SIN
  // avisar, el catálogo llega incompleto y reimportar DUPLICA a las clientas
  // que no entraron en esas 1000. En un estudio de 850 no se nota; en uno de
  // 1200, la segunda pasada del CSV le crea 200 fichas repetidas.
  const { data: existentes, error: errLeer } = await catalogo<{ email: string | null; nombre: string; apellidos: string | null }>(
    (desde, hasta) =>
      admin.from('socios').select('email, nombre, apellidos').eq('studio_id', sesion.studioId).order('id').range(desde, hasta),
  );
  if (errLeer) {
    return NextResponse.json({ error: 'No se pudo leer la base de datos' }, { status: 500 });
  }
  const emailsBD = new Set((existentes ?? []).map((s) => (s.email ?? '').toLowerCase()));

  const errores: { fila: number; email: string; motivo: string }[] = [];
  const vistosEnLote = new Set<string>();
  const nombres = nombresExistentes(existentes ?? []);
  const nombresSinEmailEnLote = new Set<string>();
  const paraInsertar: Record<string, unknown>[] = [];
  const ahora = new Date().toISOString();
  const politica = await leerPoliticaEstudio(sesion.studioId);
  // Qué filas se omiten, no solo cuántas: sin eso la pantalla no sabe de quién hablar.
  const filasDuplicadas: number[] = [];
  // Opt-in del estudio: con el control de menores activo, toda fila sin fecha válida exige que quien importa
  // confirme que son personas de 18 años o más (declaración del estudio, no verificación). Sin ella no se
  // importa NADA (422 antes de insertar) para que la pantalla pida la confirmación y reenvíe.
  if (politica.bloquearMenores && body?.confirmaMayoresDeEdad !== true
    && filas.some((f) => comprobarEdadAlta(politica, { fechaNacimiento: parsearFecha(f.fechaNacimiento)?.slice(0, 10) }, new Date(ahora), true) === 'EDAD_NO_DECLARADA')) {
    return NextResponse.json({ error: MENSAJE_IMPORT_EDAD, codigo: 'CONFIRMA_MAYORES_DE_EDAD' }, { status: 422 });
  }

  filas.forEach((f, i) => {
    const numFila = i + 1;
    const nombre = (f.nombre ?? '').trim();
    const apellidos = (f.apellidos ?? '').trim();
    const emailRaw = (f.email ?? '').trim();
    const email = emailRaw.toLowerCase();

    if (!nombre) {
      errores.push({ fila: numFila, email: emailRaw, motivo: 'Falta el nombre' });
      return;
    }
    // Vacío se admite (se completa después en la ficha); mal escrito, no.
    if (emailRaw && !emailValido(emailRaw)) {
      errores.push({ fila: numFila, email: emailRaw, motivo: 'Email no válido' });
      return;
    }
    // Opt-in del estudio: los menores no se importan (la BD lo repite con un trigger).
    if (altaBloqueadaPorMenor(politica, parsearFecha(f.fechaNacimiento)?.slice(0, 10), new Date(ahora))) {
      errores.push({ fila: numFila, email: emailRaw, motivo: 'Menor de 18 años: no se puede dar de alta' });
      return;
    }
    // Opt-in: menor de 18 solo con la autorización DECLARADA de su madre, padre o tutor en la propia fila.
    const menor = decidirAltaDeMenor(politica, parsearFecha(f.fechaNacimiento)?.slice(0, 10), { nombre: f.tutorNombre, vinculo: f.tutorVinculo }, new Date(ahora));
    if (!menor.ok) {
      errores.push({ fila: numFila, email: emailRaw, motivo: 'Menor de 18 años: falta la autorización de su madre, padre o tutor (nombre y vínculo)' });
      return;
    }
    const clave = claveNombre(nombre, apellidos);
    if (email
      ? emailsBD.has(email) || vistosEnLote.has(email) || nombres.sinEmail.has(clave)
      : nombres.todos.has(clave) || nombresSinEmailEnLote.has(clave)) {
      filasDuplicadas.push(numFila);
      return;
    }
    if (email) vistosEnLote.add(email);
    else nombresSinEmailEnLote.add(clave);

    const tags = Array.isArray(f.tags) ? f.tags.map((t) => String(t).trim()).filter(Boolean) : [];
    // Migración: preserva la fecha de alta original (antigüedad) si viene y es
    // válida; si no, "ahora". El servidor revalida el formato (no se fía del cliente).
    const fechaAlta = parsearFecha(f.fechaAlta) ?? ahora;
    const direccion = (f.direccion ?? '').trim() || null;
    const fechaNacimiento = parsearFecha(f.fechaNacimiento);
    paraInsertar.push({
      id: `soc-${uid()}`,
      studio_id: sesion.studioId, // autoridad: el estudio del JWT, no el del body
      nombre,
      apellidos, // '' permitido (columna NOT NULL, no acepta null)
      // NULL y no '': el índice único de email solo deja fuera los NULL.
      email: email || null,
      telefono: (f.telefono ?? '') === '' ? null : String(f.telefono).trim(),
      nif: (f.nif ?? '') === '' ? null : String(f.nif).trim(),
      fecha_alta: fechaAlta,
      fecha_nacimiento: fechaNacimiento,
      direccion,
      activo: true,
      tags,
      // P2-5: sin esto, CAPTACION (lib/decision/especialistas/captacion.ts)
      // no tiene forma de saber que esta alta viene con historial real —
      // leadStage nulo la trata como si acabara de entrar por el embudo de
      // leads. Una migración desde otra plataforma trae socias ya
      // establecidas, no leads nuevos.
      lead_stage: 'ACTIVA',
      ...(menor.guardar ? { campos_extra: { [CLAVE_AUTORIZACION_TUTOR]: { tutor: menor.guardar.nombre, vinculo: menor.guardar.vinculo, tramo: menor.guardar.tramo, declaradaEn: menor.guardar.declaradaEn, origen: 'IMPORTACION' } } } : {}),
    });
  });

  // Sin tope del plan aquí: las importadas entran como «Inactiva» (vienen con
  // historial) y no cuentan como alumnas activas. El tope se enseña en
  // Suscripción y hoy no bloquea (`.claude/tentare-os.md`, 1-oct-2026).

  // Inserta por lotes para no exceder límites de payload.
  let importadas = 0;
  for (let i = 0; i < paraInsertar.length; i += LOTE) {
    const lote = paraInsertar.slice(i, i + LOTE);
    const { error } = await admin.from('socios').insert(lote);
    if (error) {
      // Lo YA insertado antes del fallo queda registrado igualmente: el
      // deshacer debe cubrir también una ejecución que se detuvo a medias.
      if (batchId && importadas > 0) {
        await registrarIdsBatch(admin, {
          studioId: sesion.studioId, batchId, entidad: 'socios',
          ids: paraInsertar.slice(0, importadas).map(r => r.id as string),
        });
      }
      // Se dice CUÁNTAS entraron: si no, la usuaria no sabe si repetir la
      // importación le va a duplicar media cartera de clientas.
      return errorInterno('socios:import', error,
        `Se han importado ${importadas} clientes y el proceso se ha detenido ahí. `
        + 'Suele deberse a un email repetido en el archivo. Revísalo y vuelve a subirlo: '
        + 'los que ya están importados se detectan y no se duplican.',
        500,
        { importadas, duplicadas: filasDuplicadas.length, filasDuplicadas, errores },
      );
    }
    importadas += lote.length;
  }

  // batchAviso ≠ null: la importación es válida pero NO quedó cubierta por el
  // deshacer — la UI debe decirlo, nunca prometer un undo que no existe.
  const batchAviso = batchId && importadas > 0
    ? (await registrarIdsBatch(admin, {
        studioId: sesion.studioId, batchId, entidad: 'socios',
        ids: paraInsertar.map(r => r.id as string),
      })) ? null : 'No se pudo registrar el lote para deshacer'
    : null;

  return NextResponse.json({
    batchAviso,
    total: filas.length,
    importadas,
    duplicadas: filasDuplicadas.length,
    filasDuplicadas,
    errores,
  });
}
