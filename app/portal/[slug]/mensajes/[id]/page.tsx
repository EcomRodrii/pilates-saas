'use client';

import { useCallback, useState } from 'react';
import { useParams } from 'next/navigation';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import {
  bloquearChatAlumna, denunciarMensajeAlumna, fetchConversaciones, fetchMensajes, enviarMensaje,
  marcarConversacionLeida, useMiAuthUserId, type ConversacionPortal,
} from '@/lib/student/mensajeria';
import { AVISO_ESTUDIO_PUEDE_LEER, tituloConversacionAlumna } from '@/lib/mensajeria/presentacion';
import { HiloConversacion } from '@/components/student/domain/HiloConversacion';
import { invalidarNoLeidas } from '@/lib/student/no-leidas';

// Hilo de una conversación de la alumna. La pantalla es compartida con la de la
// instructora (`HiloConversacion`); aquí solo se decide el título —el estudio o
// el nombre de su instructora— y de dónde salen los datos.

export default function HiloMensajesPage() {
  const { id } = useParams<{ id: string }>();
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const miId = useMiAuthUserId();
  const [conv, setConv] = useState<ConversacionPortal | null>(null);

  const cargar = useCallback(async () => {
    const [mensajes, conversaciones] = await Promise.all([
      fetchMensajes(estudio.id, id),
      fetchConversaciones(estudio.id),
    ]);
    if (mensajes === null) throw new Error('mensajes');
    setConv(conversaciones?.find((c) => c.id === id) ?? null);
    return mensajes;
  }, [estudio.id, id]);
  const enviar = useCallback((cuerpo: string) => enviarMensaje(estudio.id, id, cuerpo), [estudio.id, id]);
  // Denunciar, en cualquier hilo suyo; bloquear, solo a su instructora (el hilo
  // con el estudio no se bloquea: el servidor también lo rechaza).
  const denunciar = useCallback((mensajeId: string) => denunciarMensajeAlumna(estudio.id, id, mensajeId), [estudio.id, id]);
  const bloquear = useCallback((b: boolean) => bloquearChatAlumna(estudio.id, id, b), [estudio.id, id]);
  // Abrir el hilo marca leídos también sus avisos (el servidor lo hace en el
  // mismo PATCH). La campana vive en un caché de 60 s, así que se relee solo si
  // el servidor lo confirmó: sin confirmación, seguir encendida es lo honesto.
  const marcarLeido = useCallback(async (hasta: string | null) => {
    if (await marcarConversacionLeida(estudio.id, id, hasta)) invalidarNoLeidas(estudio.id);
  }, [estudio.id, id]);

  return (
    <HiloConversacion
      titulo={conv ? tituloConversacionAlumna(conv, estudio.nombre) : 'Mensajes'}
      // Por defecto se avisa: si la lista tarda o falla, nadie escribe en un hilo
      // con su instructora sin haberlo visto. Solo se quita si es con el estudio.
      aviso={conv && conv.tipo !== 'ALUMNA_INSTRUCTORA' ? null : AVISO_ESTUDIO_PUEDE_LEER}
      cargar={cargar}
      enviar={enviar}
      marcarLeido={marcarLeido}
      miId={miId}
      denunciar={denunciar}
      bloquear={conv?.tipo === 'ALUMNA_INSTRUCTORA' ? bloquear : null}
      nombreOtraParte={conv?.interlocutor?.nombre ?? null}
      // «Ir al perfil» (menú «⋯», diseño nuevo): el del estudio, en su hilo con él.
      hrefIrAlPerfil={conv && conv.tipo !== 'ALUMNA_INSTRUCTORA' ? href('') : null}
    />
  );
}
