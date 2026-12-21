import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { ibanEnmascarado, puedeCambiarCuentaDeCobro, validarDatosSepa } from '@/lib/billing/cuenta-cobro';
import { cifrarIbanEstudio, clavesIbanDelEntorno, leerIbanEstudio, ultimos4 } from '@/lib/billing/iban-cifrado';
import { registrarAccesoBancario } from '@/lib/billing/acceso-bancario';
import { uid } from '@/lib/utils';

export const dynamic = 'force-dynamic';

// ─────────────────────────────────────────────────────────────────────────────
// Datos SEPA del estudio (Configuración → Cobros): identificador de acreedor,
// IBAN y titular con los que se genera la remesa del cuaderno 19.14.
//
// Antes los guardaba el navegador con un UPDATE directo de `studios`. Ahora esas
// columnas no son escribibles por `authenticated` (migr 20260913160100): el IBAN
// es la cuenta donde entra el dinero de las domiciliaciones y solo lo cambia la
// dueña. Se valida aquí (dígitos de control del IBAN y del identificador de
// acreedor) porque un error de copia no falla al guardar, falla en el banco con
// la remesa entera rechazada.
// ─────────────────────────────────────────────────────────────────────────────

export async function PUT(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  // El estudio de la sesión, nunca del body.
  const { data: studio, error: errLeer } = await admin
    .from('studios').select('id, owner_auth_user_id, sepa_acreedor_id, sepa_iban, sepa_iban_ultimos4, sepa_titular')
    .eq('id', sesion.studioId).maybeSingle();
  if (errLeer || !studio) {
    return errorInterno('estudio:sepa:leer', errLeer ?? new Error('sin estudio'),
      'No se ha podido leer tu estudio. Inténtalo de nuevo en unos segundos.');
  }

  const esDuena = studio.owner_auth_user_id === sesion.userId;
  if (!puedeCambiarCuentaDeCobro({ rol: sesion.rol, esDuena })) {
    return NextResponse.json(
      { error: 'Solo la dueña del estudio puede cambiar la cuenta donde se cobra la remesa.' },
      { status: 403 },
    );
  }

  // El IBAN de la cuenta acreedora se guarda CIFRADO (lib/billing/iban-cifrado.ts) y el panel solo conoce los 4 últimos
  // dígitos: el formulario manda `conservarIban: true` si no se ha tocado, y aquí se reutiliza el guardado.
  const claves = clavesIbanDelEntorno();
  const cuerpo = await req.json().catch(() => null) as Record<string, unknown> | null;
  const anotar = (operacion: 'DESCIFRADO' | 'ESCRITURA', finalidad: string) => registrarAccesoBancario(admin, {
    studioId: studio.id as string, userId: sesion.userId, rol: sesion.rol, operacion, objeto: 'CUENTA_ACREEDORA', objetoId: studio.id as string,
    cantidad: 1, finalidad, origen: 'api/estudio/sepa',
  });
  let ibanGuardado: string | null = null;
  // Fila antigua con el IBAN en claro (aún sin recifrar): al guardar se cifra, aunque no cambie el IBAN.
  const legado = !!studio.sepa_iban && !(studio.sepa_iban as string).startsWith('enc:v1:');
  if (studio.sepa_iban) {
    const leido = leerIbanEstudio(studio.sepa_iban as string, studio.id as string, claves);
    if (!leido) return errorInterno('estudio:sepa:descifrar', new Error('IBAN del estudio ilegible'), 'No se ha podido leer el IBAN guardado. Avísanos antes de cambiarlo.');
    ibanGuardado = leido.iban;
    await anotar('DESCIFRADO', 'comparar con el IBAN guardado antes de actualizar la cuenta acreedora');
  }
  if (cuerpo?.conservarIban === true) {
    if (!ibanGuardado) return NextResponse.json({ error: 'No hay un IBAN guardado que conservar.' }, { status: 400 });
    cuerpo.sepaIban = ibanGuardado;
  }
  const validado = validarDatosSepa(cuerpo);
  if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 });
  const { datos } = validado;
  const enmascarado = { ...datos, sepaIban: datos.sepaIban ? ibanEnmascarado(datos.sepaIban) : null };

  const sinCambios = datos.sepaAcreedorId === studio.sepa_acreedor_id
    && datos.sepaIban === ibanGuardado
    && datos.sepaTitular === studio.sepa_titular;
  if (sinCambios && !legado) {
    return NextResponse.json({ ok: true, datos: enmascarado, sinCambios: true });
  }

  const cambiaIban = datos.sepaIban !== ibanGuardado || legado;
  let cifrado: string | null = null;
  if (datos.sepaIban && cambiaIban) {
    cifrado = cifrarIbanEstudio(datos.sepaIban, studio.id as string, claves);
    if (!cifrado) {
      return NextResponse.json({ error: 'Las domiciliaciones aún no están disponibles: falta configurar el cifrado de los IBAN.' }, { status: 503 });
    }
  }
  const { error: errUpd } = await admin
    .from('studios')
    .update({
      sepa_acreedor_id: datos.sepaAcreedorId, sepa_titular: datos.sepaTitular,
      ...(cambiaIban ? { sepa_iban: datos.sepaIban ? cifrado : null, sepa_iban_ultimos4: datos.sepaIban ? ultimos4(datos.sepaIban) : null } : {}),
    })
    .eq('id', studio.id);
  if (errUpd) {
    return errorInterno('estudio:sepa:actualizar', errUpd,
      'No se han podido guardar los datos SEPA. Vuelve a intentarlo.');
  }
  await anotar('ESCRITURA', 'actualizar la cuenta acreedora de las remesas SEPA');

  // Constancia en Actividad, con el IBAN enmascarado. Si falla, no se deshace
  // el cambio: ya está guardado.
  const { error: errLog } = await admin.from('actividad_reciente').insert({
    id: uid(), studio_id: studio.id, tipo: 'CUENTA_COBRO_CAMBIADA',
    texto: `Datos SEPA de la remesa actualizados (${ibanEnmascarado(datos.sepaIban)})`,
    socio_id: null, enlace: '/configuracion?tab=estudio&sub=cobros', creado_en: new Date().toISOString(), actor_nombre: sesion.nombre,
  });
  if (errLog) console.error('[estudio:sepa] no se pudo registrar la actividad', errLog.message);

  return NextResponse.json({ ok: true, datos: enmascarado });
}
