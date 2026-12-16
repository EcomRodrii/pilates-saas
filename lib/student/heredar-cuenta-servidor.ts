// Lo que la ficha de un estudio recibe de la CUENTA Tentare de la alumna al unirse a ella:
// su nombre, su usuario y su foto. Solo rellena huecos (nunca pisa lo que el estudio tenga
// escrito) y solo lee fichas vinculadas a ese mismo `authUserId`, que sale del JWT.
// Ni apellidos ni teléfono de otras fichas: esos puede haberlos escrito otro estudio.

interface Resultado<T> { data: T; error: { message: string } | null }

/* eslint-disable @typescript-eslint/no-explicit-any */
type Admin = { from: (t: string) => any; storage: { from: (b: string) => any }; auth: { admin: { getUserById: (id: string) => Promise<any> } } };
/* eslint-enable @typescript-eslint/no-explicit-any */

type Ficha = { id: string; nombre: string | null; usuario: string | null; foto_url: string | null };

const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Nunca lanza: entrar o darse de alta no puede fallar porque no se copiara una foto. Devuelve la foto nueva, si la hubo. */
export async function heredarDeLaCuenta(admin: Admin, authUserId: string, socioId: string): Promise<{ fotoUrl: string | null }> {
  let fotoUrl: string | null = null;
  try {
    const { data, error } = await admin.from('socios').select('id, nombre, usuario, foto_url')
      .eq('auth_user_id', authUserId).is('borrado_en', null) as Resultado<Ficha[] | null>;
    if (error) throw new Error(error.message);
    const suya = data?.find((f) => f.id === socioId);
    // Sin ficha viva unida a ESTA cuenta no se escribe nada.
    if (!data || !suya) return { fotoUrl };
    const otras = data.filter((f) => f.id !== socioId);
    // Cada escritura vuelve a exigir cuenta y hueco: si algo cambió entre medias, no pisa.
    const poner = (cambios: Record<string, string>) =>
      admin.from('socios').update(cambios).eq('id', socioId).eq('auth_user_id', authUserId);

    if (!texto(suya.nombre)) {
      const meta = (await admin.auth.admin.getUserById(authUserId)).data?.user?.user_metadata;
      const nombre = (texto(meta?.nombre) || texto(meta?.full_name)).slice(0, 80);
      if (nombre) await poner({ nombre }).or('nombre.is.null,nombre.eq.');
    }

    if (!suya.usuario) {
      const usuario = otras.map((f) => texto(f.usuario)).find(Boolean);
      // Si en este estudio ya lo tiene otra persona, el índice único lo rechaza y se queda sin él.
      if (usuario) await poner({ usuario }).is('usuario', null);
    }

    if (!suya.foto_url) {
      // Solo una foto suya del bucket privado: ahí la ruta es el id de la ficha.
      const origen = otras.find((f) => f.foto_url && f.foto_url === f.id);
      if (origen) {
        // Sin upsert: si ya hay un objeto con su id, no se toca.
        const copia = await admin.storage.from('avatars-privadas').copy(origen.id, socioId);
        if (!copia.error) {
          const r = await poner({ foto_url: socioId }).is('foto_url', null);
          if (!r.error) fotoUrl = socioId;
        }
      }
    }
  } catch (e) {
    console.error('[heredarDeLaCuenta]', e instanceof Error ? e.message : e);
  }
  return { fotoUrl };
}
