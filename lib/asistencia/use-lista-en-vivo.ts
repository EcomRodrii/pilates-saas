'use client';

// La lista de una clase en pantalla: leer, marcar y seguirla en vivo. La comparten la app de la instructora
// (`/portal/[slug]/equipo/clase/[sesionId]/lista`) y Tentare Manager, que solo cambian la pantalla y a qué
// puerta del servidor llaman (Fase 2, 21-dic-2026; antes vivía dentro de la página de la instructora).
//
// - Nada optimista: cada toque espera al servidor y se pinta lo que él devuelve.
// - Lo que el servidor confirma en esta visita manda sobre una lectura pedida ANTES; una lectura posterior trae
//   lo de verdad (también lo que otra persona cambió después).
// - En vivo: el aviso `aforo:{estudio}` (Broadcast desde la base de datos, solo con el id de la clase) recarga
//   la lista cuando cambia algo de ESTA clase. Si el canal no conecta, se recarga cada 30 s mientras la lista
//   está abierta, y siempre al volver a la app.
// - Un toque distinto al quitar que al marcar: que un toque sin querer se note en la mano.

import { useCallback, useEffect, useState } from 'react';
import { useAsync } from '@/lib/student/useAsync';
import { useAforoEnVivo } from '@/lib/realtime/aforo-en-vivo';
import { supabase } from '@/lib/db/supabase';
import { vibrar } from '@/lib/nativo/puente';
import { contadoresLista, estadoFila, type ContadoresLista, type EstadoFila } from '@/lib/asistencia/lista-clase';
import type { AlumnaEnLista, EstadoEnLista, ListaDeClase } from '@/lib/student/agenda-instructora';
import type { AccionLista } from '@/lib/gestion/actor-reglas';

export const RESPALDO_MS = 30_000;

export type ResultadoToque =
  | { ok: true; estado: EstadoEnLista; aviso?: string }
  | { ok: false; error: string; sesionCaducada?: boolean };

/** Lo que el servidor ha confirmado en esta visita, con cuándo. */
type Confirmado = { estado: EstadoEnLista; en: number };
type Lista = ListaDeClase & { pedidaEn: number };
export type NotaFila = { id: string; texto: string; error: boolean };

export function useListaEnVivo({
  studioId, activo, leer, marcar, estaAbierta, alCaducar, auth,
}: {
  studioId: string;
  /** Sin quien mira confirmado, no se pide nada (la pantalla monta antes que su guardia). */
  activo: boolean;
  leer: () => Promise<ListaDeClase | null>;
  marcar: (reservaId: string, accion: AccionLista) => Promise<ResultadoToque>;
  /** ¿Se puede marcar ahora? Decide también si hace falta el respaldo de 30 s. */
  estaAbierta: (clase: ListaDeClase['clase']) => boolean;
  alCaducar: () => void;
  /** La sesión con la que escucha el canal: la del portal (instructora) o la del panel (Manager). */
  auth?: Parameters<typeof useAforoEnVivo>[1]['auth'];
}) {
  const [confirmados, setConfirmados] = useState<Record<string, Confirmado>>({});
  const [enCurso, setEnCurso] = useState<Record<string, true>>({});
  const [nota, setNota] = useState<NotaFila | null>(null);

  const confirmar = useCallback((reservaId: string, estado: EstadoEnLista) => {
    setConfirmados((p) => ({ ...p, [reservaId]: { estado, en: Date.now() } }));
  }, []);

  const cargar = useCallback((): Promise<Lista | null> => {
    if (!activo) return new Promise<never>(() => {});
    const pedidaEn = Date.now();
    return leer().then((d) => (d ? { ...d, pedidaEn } : null));
  }, [activo, leer]);
  const { data, estado, reintentar, refrescar } = useAsync(cargar, (d) => !d);

  const sesionId = data?.clase.id;
  const alCambiar = useCallback((ids: string[]) => {
    if (sesionId && ids.includes(sesionId)) void refrescar();
  }, [sesionId, refrescar]);
  const { conectado } = useAforoEnVivo(supabase, { studioId, alCambiar, activo, ...(auth ? { auth } : {}) });

  const abierta = data != null && estaAbierta(data.clase);

  // Respaldo del canal y vuelta a la app: lo que pasó mientras estaba en el bolsillo.
  useEffect(() => {
    if (!activo) return;
    const alVolver = () => { if (document.visibilityState === 'visible') void refrescar(); };
    document.addEventListener('visibilitychange', alVolver);
    const t = !conectado && abierta
      ? window.setInterval(() => { if (document.visibilityState === 'visible') void refrescar(); }, RESPALDO_MS)
      : null;
    return () => {
      document.removeEventListener('visibilitychange', alVolver);
      if (t) window.clearInterval(t);
    };
  }, [activo, conectado, abierta, refrescar]);

  const tocar = async (reservaId: string, accion: AccionLista) => {
    if (enCurso[reservaId]) return;
    setEnCurso((p) => ({ ...p, [reservaId]: true }));
    setNota(null);
    const r = await marcar(reservaId, accion);
    setEnCurso((p) => {
      const siguiente = { ...p };
      delete siguiente[reservaId];
      return siguiente;
    });
    if (!r.ok) {
      if (r.sesionCaducada) { alCaducar(); return; }
      setNota({ id: reservaId, texto: r.error, error: true });
      // Un 409 o lo que marcó otra persona: la fila enseña lo que hay de verdad.
      void refrescar();
      return;
    }
    confirmar(reservaId, r.estado);
    if (r.aviso) setNota({ id: reservaId, texto: r.aviso, error: false });
    void vibrar(r.estado === 'asistio' ? 'exito' : r.estado === 'no-vino' ? 'aviso' : 'suave');
  };

  // Lo confirmado después de pedir esta lectura manda. Sin cambio (un «Asistió» sobre un «Automático» que ya
  // estaba), se queda como venía. Lo que confirma quien toca lo ha marcado una persona.
  const alumnas: AlumnaEnLista[] = data
    ? data.alumnas.map((a) => {
      const c = confirmados[a.reservaId];
      if (!c || c.en <= data.pedidaEn || c.estado === a.estado) return a;
      return { ...a, estado: c.estado, origen: c.estado === 'por-marcar' ? null : 'PERSONA' as const };
    })
    : [];
  const filas: EstadoFila[] = alumnas.map((a) => estadoFila(a.estado, a.origen) ?? 'por-marcar');
  const cifras: ContadoresLista = contadoresLista(filas);

  return { data, estado, reintentar, refrescar, abierta, alumnas, filas, cifras, enCurso, nota, tocar, confirmar, conectado };
}
