import { filtrarConservacion } from '@/lib/socios/conservacion-acceso';
import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { enforceRateLimit } from '@/lib/rate-limit';
import { puedeMoverDinero } from '@/lib/permisos-reglas';
import { clavesIbanDelEntorno, descifrarIban, leerIbanEstudio } from '@/lib/billing/iban-cifrado';
import { registrarAccesoBancario } from '@/lib/billing/acceso-bancario';
import { mandatosSinEvidencia, type FilaEvidencia } from '@/lib/billing/evidencia-mandato';
import { leerPoliticaEstudio } from '@/lib/politica-datos-servidor';

// Los IBAN de los mandatos VIGENTES, en claro, para montar el fichero de la
// remesa (components/cobros/boton-remesa-sepa.tsx). Es el ÚNICO sitio por el
// que un IBAN entero sale de la base de datos, y solo al generar la remesa: el
// panel, el resto del tiempo, solo conoce los 4 últimos dígitos.
//
// Todo o nada: si uno no se descifra, no se devuelve ninguno. Una lista a la
// que le faltara un mandato dejaría su recibo fuera de la remesa diciendo «sin
// domiciliar», que es mentira.
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'mandatos-sepa-remesa', { max: 10, windowSeconds: 60 });
  if (limited) return limited;
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeMoverDinero(sesion.rol)) return NextResponse.json({ error: 'No tienes permiso para generar remesas' }, { status: 403 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const { data, error } = await admin.from('mandatos_sepa')
    .select('id, socio_id, iban, ref_mandato, fecha_firma, evidencia_tipo, datos_version, evidencia_datos_version')
    .eq('studio_id', sesion.studioId).eq('estado', 'VIGENTE').order('id');
  if (error) return errorInterno('cobros/mandatos-sepa/remesa', error, 'No se han podido leer las domiciliaciones.');
  // Un mandato bloqueado no se descifra ni entra en el fichero.
  const filas = await filtrarConservacion(admin, sesion.studioId, 'mandatos_sepa', (data ?? []) as { id: string }[], sesion.rol) as unknown as NonNullable<typeof data>;

  // Estudio que ha optado por exigir evidencia: sin evidencia VIGENTE (ligada a los datos actuales del mandato)
  // no se genera el fichero. Todo o nada, igual que el descifrado: callar un mandato diría «sin domiciliar».
  const sin = mandatosSinEvidencia(filas as unknown as (FilaEvidencia & { socio_id: string })[], (await leerPoliticaEstudio(sesion.studioId)).exigirEvidenciaMandato);
  if (sin.length > 0) {
    return NextResponse.json({
      error: `${sin.length} domiciliación(es) sin evidencia vigente del mandato firmado. Registra la evidencia en la ficha de cada cliente (o cancela el mandato) antes de generar la remesa.`,
      codigo: 'MANDATOS_SIN_EVIDENCIA', socioIds: sin.map(m => m.socio_id),
    }, { status: 409 });
  }

  const claves = clavesIbanDelEntorno();
  const mandatos: { socioId: string; iban: string; refMandato: string; fechaFirma: string }[] = [];
  for (const m of filas) {
    const iban = descifrarIban(m.iban as string, sesion.studioId, m.id as string, claves);
    if (!iban) {
      return errorInterno('cobros/mandatos-sepa/remesa:descifrar', new Error(`mandato ${m.id as string} ilegible`),
        'No se ha podido leer el IBAN de una domiciliación. Avísanos y no generes la remesa todavía.');
    }
    mandatos.push({ socioId: m.socio_id as string, iban, refMandato: m.ref_mandato as string, fechaFirma: m.fecha_firma as string });
  }

  // La cuenta ACREEDORA del estudio también viaja solo ahora (cifrada en la base): el panel solo conoce sus 4 últimos dígitos.
  const { data: est, error: errEst } = await admin.from('studios').select('sepa_iban').eq('id', sesion.studioId).maybeSingle();
  if (errEst) return errorInterno('cobros/mandatos-sepa/remesa:acreedor', errEst, 'No se han podido leer los datos de la remesa.');
  let acreedorIban: string | null = null;
  if (est?.sepa_iban) {
    const l = leerIbanEstudio(est.sepa_iban as string, sesion.studioId, claves);
    if (!l) {
      return errorInterno('cobros/mandatos-sepa/remesa:acreedor', new Error('IBAN del estudio ilegible'),
        'No se ha podido leer el IBAN de tu cuenta. Avísanos y no generes la remesa todavía.');
    }
    acreedorIban = l.iban;
  }

  // Sin rastro no hay entrega: si no se puede anotar el acceso, no sale ningún IBAN de aquí.
  const base = { studioId: sesion.studioId, userId: sesion.userId, rol: sesion.rol, operacion: 'DESCIFRADO' as const, finalidad: 'generar el fichero de la remesa SEPA', origen: 'api/cobros/mandatos-sepa/remesa' };
  const anotado = await registrarAccesoBancario(admin, { ...base, objeto: 'MANDATO_SEPA', cantidad: mandatos.length })
    && (acreedorIban === null || await registrarAccesoBancario(admin, { ...base, objeto: 'CUENTA_ACREEDORA', objetoId: sesion.studioId, cantidad: 1 }));
  if (!anotado) return NextResponse.json({ error: 'No se ha podido registrar el acceso a los datos bancarios. Inténtalo de nuevo en unos minutos.' }, { status: 503 });
  return NextResponse.json({ mandatos, acreedorIban }, { headers: { 'Cache-Control': 'no-store' } });
}
