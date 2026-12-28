import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { emailValido } from '@/lib/csv';
import { escaparLike } from '@/lib/escapar-like';
import { camposObligatoriosAlta, comprobarEdadAlta, MENSAJE_MENOR } from '@/lib/politica-datos';
import { leerPoliticaEstudio } from '@/lib/politica-datos-servidor';
import { uid } from '@/lib/utils';
import { cambiosDeCliente, type DatosCliente } from '@/lib/gestion/clientes-reglas';

// Dar de alta y editar a un cliente desde Tentare Manager: nombre, correo, teléfono y, al editar, el género. Ni su bono o
// cuota, ni cobros, ni salud. El NIF va por su ruta de siempre (`/api/socios/[id]/nif`), que comprueba el rol.
//
// ⚠️ Service-role: aquí no frena la RLS. Quien llama ya ha comprobado `puedeGestionarClientas`, y todo va acotado al
// `studioId` de la sesión. Se repite a mano lo que en el panel hacen el formulario y la base: el trigger de «no admitir
// menores» no actúa con service-role, y cambiar el correo suelta la cuenta de acceso (`dbUpdateSocio`).

interface Quien { studioId: string; nombre: string }
export type Guardado = { ok: true } | { ok: false; status: 400 | 404 | 409; error: string };

const CORREO_MAL = { ok: false, status: 400, error: 'Ese correo no parece válido. Revísalo.' } as const;
const REPETIDO = '23505';

const admin = (): SupabaseClient => {
  const a = getSupabaseAdmin();
  if (!a) throw new Error('sin service-role');
  return a;
};

/** Qué pide este estudio al dar de alta: los apellidos (salvo «alta mínima») y si hay que declarar la mayoría de edad. */
export async function opcionesDeAlta(studioId: string): Promise<{ pideApellidos: boolean; pideMayoriaDeEdad: boolean }> {
  const politica = await leerPoliticaEstudio(studioId);
  return { pideApellidos: camposObligatoriosAlta(politica, 'panel').includes('apellidos'), pideMayoriaDeEdad: politica.bloquearMenores };
}

/** De quién es ya ese correo. Con su nombre se encuentra; sin él, habría que adivinar. */
async function correoOcupado(db: SupabaseClient, studioId: string, email: string | null | undefined): Promise<Guardado> {
  const { data } = email
    ? await db.from('socios').select('nombre, apellidos').eq('studio_id', studioId).is('borrado_en', null).ilike('email', escaparLike(email)).limit(1).maybeSingle()
    : { data: null };
  const de = data ? [data.nombre, data.apellidos].filter(Boolean).join(' ') : '';
  return { ok: false, status: 409, error: de ? `Ese correo ya está en la ficha de ${de}.` : 'Ese correo ya está en la ficha de otro cliente.' };
}

/** La actividad del estudio, como en el panel. Si falla no se deshace nada: lo importante ya está guardado. */
async function anotar(db: SupabaseClient, quien: Quien, tipo: 'NUEVA_SOCIA' | 'SOCIA_EDITADA', socioId: string, texto: string) {
  const { error } = await db.from('actividad_reciente').insert({
    id: `act-${uid()}`, studio_id: quien.studioId, tipo, texto: `${quien.nombre || 'Alguien'} ${texto}`,
    socio_id: socioId, enlace: `/clientas/${socioId}`, creado_en: new Date().toISOString(), actor_nombre: quien.nombre,
  });
  if (error) console.error('[gestion/cliente] no se pudo registrar la actividad', error.message);
}

export async function crearCliente(quien: Quien, c: { id: string; datos: DatosCliente; mayorDeEdad: boolean }): Promise<Guardado> {
  const db = admin();
  const { datos } = c;
  const politica = await leerPoliticaEstudio(quien.studioId);
  if (!datos.apellidos && camposObligatoriosAlta(politica, 'panel').includes('apellidos')) return { ok: false, status: 400, error: 'Escribe también sus apellidos.' };
  if (datos.email && !emailValido(datos.email)) return CORREO_MAL;
  const edad = comprobarEdadAlta(politica, c.mayorDeEdad ? { mayorDeEdad: true } : {}, new Date(), true);
  if (edad !== 'OK') return { ok: false, status: 400, error: edad === 'MENOR' ? MENSAJE_MENOR : 'Este estudio no admite menores: confirma que tiene 18 años o más.' };

  const { error } = await db.from('socios').insert({
    id: c.id, studio_id: quien.studioId, ...datos,
    fecha_alta: new Date().toISOString(), activo: true, metodo_pago_preferido: 'TARJETA', campos_extra: {},
  });
  if (error) {
    if (error.code !== REPETIDO) throw error;
    // El alta que se cortó antes de contestar sí había entrado: repetirla no es un fallo. Si entretanto se ha corregido
    // algo, se guarda: decir «creado» con el dato malo dentro sería mentir.
    const { data: ya } = await db.from('socios').select('id').eq('id', c.id).eq('studio_id', quien.studioId).maybeSingle();
    return ya ? editarCliente(quien, { id: c.id, datos }) : correoOcupado(db, quien.studioId, datos.email);
  }
  await anotar(db, quien, 'NUEVA_SOCIA', c.id, `dio de alta a ${[datos.nombre, datos.apellidos].filter(Boolean).join(' ')}`);
  return { ok: true };
}

export async function editarCliente(quien: Quien, c: { id: string; datos: Partial<DatosCliente> }): Promise<Guardado> {
  const db = admin();
  const noEsta = { ok: false, status: 404, error: 'No encontramos a esa persona en este estudio.' } as const;
  const { data: antes, error } = await db.from('socios').select('nombre, apellidos, email, telefono, genero')
    .eq('id', c.id).eq('studio_id', quien.studioId).is('borrado_en', null).maybeSingle();
  if (error) throw error;
  if (!antes) return noEsta;
  const cambios = cambiosDeCliente(antes, c.datos);
  if (Object.keys(cambios).length === 0) return { ok: true };
  if (cambios.email && !emailValido(cambios.email)) return CORREO_MAL;

  // Se piden las filas de vuelta: si entretanto se ha borrado, no se dice «guardado».
  const { data: hechas, error: errGuardar } = await db.from('socios').update(cambios)
    .eq('id', c.id).eq('studio_id', quien.studioId).is('borrado_en', null).select('id');
  if (errGuardar) {
    if (errGuardar.code !== REPETIDO) throw errGuardar;
    return correoOcupado(db, quien.studioId, cambios.email);
  }
  if (!hechas?.length) return noEsta;
  await anotar(db, quien, 'SOCIA_EDITADA', c.id, `editó los datos de ${[c.datos.nombre ?? antes.nombre, c.datos.apellidos ?? antes.apellidos].filter(Boolean).join(' ')}`);
  return { ok: true };
}
