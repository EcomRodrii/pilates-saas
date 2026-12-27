'use client';

// La escritura de reservas: `confirmarReserva` del contrato del paquete,
// conectada al backend real.
//
// El paquete la declara como `confirmarReserva(claseId, outcome?)`, donde
// `outcome` es una ayuda de demo para forzar el resultado. Aquí NO existe: el
// desenlace lo decide el servidor y punto. La firma que queda es
// `confirmarReserva(slug, claseId, opciones)`, porque necesita el estudio (de
// la URL) y opcionalmente el sitio elegido.
//
// ⚠️ SERVER AUTHORITATIVE, en el sentido literal:
//   · La UI nunca decide si hay plaza. El aforo que pinta es orientativo — no
//     resta las máquinas averiadas, que no salen en ningún payload público— así
//     que el servidor puede rechazar una clase que la pantalla mostraba libre.
//     Eso NO es un fallo: es el estado `full`, y el diseño ya lo contempla.
//   · Nada se pinta como confirmado hasta que la respuesta lo dice. Ni con
//     optimismo, ni «mientras carga».
//   · El `socioId` no se manda: lo deriva el servidor del JWT. Mandarlo sería
//     dejar que el cliente diga de quién es la reserva.

import { fetchConCondiciones } from '@/lib/student/condiciones-pendientes';
import { invalidarCatalogo } from '@/lib/student/catalogo';
import { desenlaceDeRespuesta, esRechazoConocido, type DesenlaceReserva, type RespuestaReserva } from '@/lib/student/reserva-codigos';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { avisarFaltanPreguntas } from '@/lib/student/preguntas-alta';
import { avisarFaltaFirma } from '@/lib/student/firma-acuerdos';
// Diferido, como el resto de la app: ver `lib/sentry-cliente`.
import { capturarMensaje } from '@/lib/sentry-cliente';

export interface OpcionesReserva {
  /** El sitio (reformer) que ha elegido, si la sala los tiene. */
  spotId?: string | null;
  /** `false` cuando el navegador ya sabe que no hay red. */
  online?: boolean;
}

/**
 * Crea la reserva y devuelve el estado de la máquina del diseño.
 *
 * Nunca lanza: cualquier fallo se traduce a un estado que la pantalla sabe
 * pintar. Una excepción escapándose de aquí dejaría el sheet en `submitting`
 * para siempre, que es la peor pantalla posible — la alumna no sabe si tiene
 * plaza ni si le han cobrado.
 */
export async function confirmarReserva(
  slug: string, claseId: string, studioId: string, opts: OpcionesReserva = {},
): Promise<DesenlaceReserva> {
  if (opts.online === false) return { state: 'offline' };

  let respuesta: RespuestaReserva | null = null;
  try {
    // ⚠️ `portalAuthHeader()` es ASÍNCRONA: lee la sesión de gotrue. Sin el
    // `await`, el spread mete las claves de una Promise (ninguna) y la
    // petición sale SIN Authorization — o sea, toda reserva iría sin
    // autenticar y el servidor devolvería 401. Lo cazó el typecheck.
    const auth = await portalAuthHeader();
    const res = await fetchConCondiciones('/api/public/reserva', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({
        accion: 'crear',
        origen: 'app',
        studioId,
        sesionId: claseId,
        spotId: opts.spotId ?? null,
      }),
    });

    // 401 es «tu sesión ha caducado», y tiene copy propio en el diseño: dice
    // explícitamente que no se ha hecho ningún cargo. Colapsarlo en `error`
    // dejaría a la alumna sin saber que basta con volver a entrar.
    if (res.status === 401) return { state: 'session-expired' };

    respuesta = (await res.json().catch(() => null)) as RespuestaReserva | null;
  } catch {
    // Falló la red DURANTE la petición. No se sabe si el servidor llegó a
    // crearla, así que no se pinta ni éxito ni «no se ha hecho nada»: el copy
    // de `offline` es el honesto, e invita a reintentar.
    return { state: 'offline' };
  }

  const desenlace = desenlaceDeRespuesta(respuesta);

  const codigo = respuesta && 'codigo' in respuesta ? respuesta.codigo : undefined;
  // Le faltan las preguntas del estudio: se le abren encima de esta pantalla.
  if (codigo === 'faltan-preguntas') avisarFaltanPreguntas();
  // Falta firmar los acuerdos del estudio: se le abre la firma encima de esta pantalla.
  if (codigo === 'falta-firma') avisarFaltaFirma(claseId);

  // Los desenlaces de NEGOCIO (lleno, duplicada, conflicto) son normales y no
  // se reportan: son parte del producto, no averías. Lo que sí se reporta es
  // `error`, que significa que el servidor dijo algo que no sabemos traducir —
  // y sin contexto es indepurable, porque no deja rastro en ninguna pantalla.
  //
  // ⚠️ `state === 'error'` NO basta para saber que es una avería: varios
  // rechazos de negocio caen en ese estado a propósito porque la máquina del
  // diseño no tiene uno propio para ellos (`sin-plan`, `limite-semanal`…). Sin
  // mirar el `codigo`, cada alumna que intenta reservar sin bono levantaba un
  // evento de nivel `error` en Sentry.
  if (desenlace.state === 'error' && !esRechazoConocido(codigo)) {
    capturarMensaje('student-pwa: reserva sin desenlace conocido', 'error', {
      tags: { area: 'student-pwa', operacion: 'confirmar-reserva', estudio: slug },
      extra: {
        // El código del backend, que es el dato que permite arreglarlo. Sin
        // PII: ni socia, ni email, ni token.
        codigo,
        mensaje: desenlace.mensaje,
        claseId,
      },
    });
  }

  // El `mensaje` solo se le ENSEÑA a la alumna cuando el rechazo es de negocio
  // y lo hemos redactado nosotros («Necesitas un plan o bono activo…»). Para lo
  // desconocido, el servidor manda `{ error: error.message }`, que es el texto
  // crudo de Postgres/PostgREST («duplicate key value violates unique
  // constraint…»): filtrarlo a la pantalla sería exponer detalle interno y
  // además no le dice nada a nadie. Ahí vale más el copy genérico de la
  // máquina, y el texto real ya ha ido a Sentry en el bloque de arriba.
  //
  // Se recorta AQUÍ y no en `desenlaceDeRespuesta`: esa función es el mapa fiel
  // de lo que respondió el servidor (y sus tests lo fijan así); esta es la capa
  // que decide qué se pinta.
  const desenlaceParaPantalla: DesenlaceReserva =
    desenlace.state === 'error' && !esRechazoConocido(codigo)
      ? { ...desenlace, mensaje: undefined }
      : desenlace;

  // Si algo cambió de verdad, el catálogo en memoria ya no vale: la clase tiene
  // una plaza menos y la alumna una reserva más. Sin esto, volver al horario
  // enseña el aforo de antes y su propia reserva no aparece.
  if (desenlace.state === 'confirmed' || desenlace.state === 'waitlisted') {
    invalidarCatalogo(slug);
  }

  return desenlaceParaPantalla;
}
