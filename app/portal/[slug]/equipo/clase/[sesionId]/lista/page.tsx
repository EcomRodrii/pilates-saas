'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { StudentShell } from '@/components/student/shell/StudentShell';
import { PageHeader } from '@/components/student/shell/PageHeader';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { useSesionInstructora } from '@/lib/student/sesion-instructora';
import { useAsync } from '@/lib/student/useAsync';
import { useAhoraMs } from '@/lib/student/use-ahora';
import { useOnline } from '@/lib/student/useOnline';
import { getListaClase, marcarAsistenciaEnLista } from '@/lib/student/datos-instructora';
import {
  horaEnZona, puedePasarLista, ventanaLista,
  type AlumnaEnLista, type EstadoEnLista, type ListaDeClase,
} from '@/lib/student/agenda-instructora';
import {
  contadoresLista, DETALLE_AUTOMATICO, ETIQUETA_FILA, estadoFila, instructoraPuedeTocar, textosExtra, textoVinieron, vino,
  type EstadoFila,
} from '@/lib/asistencia/lista-clase';
import { DETALLE_SIN_COMPROBAR } from '@/lib/asistencia/sin-comprobar';
import { etiquetaDia } from '@/lib/student/formato';
import { useAforoEnVivo } from '@/lib/realtime/aforo-en-vivo';
import { supabase } from '@/lib/db/supabase';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { vibrar } from '@/lib/nativo/puente';
import { Icono } from '@/components/student/ui/Icono';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/student/ui/States';
import { Button } from '@/components/student/ui/Button';
import { Sheet } from '@/components/student/ui/Sheet';
import { EscanerQrClase } from '@/components/student/domain/EscanerQrClase';

// Pasar lista de una clase que imparte la instructora (Fase 1 de Manager, 21-dic-2026).
//
// Una sola jerarquía: la clase arriba, una línea con las cifras y la lista plana. Se toca la fila
// entera para marcar «Asistió» y se vuelve a tocar para quitarlo: ese es el «deshacer», sin diálogo
// ni aviso flotante que tape la lista mientras se marca deprisa en la puerta.
//
// ⚠️ Solo «Asistió» (decisión del 14-sep-2026). «No vino» y «sin comprobar» abren o cierran una
// falta, y eso lo decide el estudio: se ven, pero no se tocan (`instructoraPuedeTocar`).
//
// Nada optimista: cada toque espera al servidor, y lo que se pinta es lo que él devuelve.
//
// En vivo: el aviso `aforo:{estudio}` (Broadcast desde la base de datos, solo con el id de la clase)
// recarga la lista cuando cambia algo de ESTA clase — una reserva de última hora, recepción que marca
// a la vez. Si el canal no conecta (proxy, varios estudios), se recarga cada 30 s mientras la lista
// está abierta, y siempre al volver a la app.
//
// «Escanear QR» (control de acceso, 28-sep): el servidor mira su reserva real para ESTA clase y, si
// entra, la marca con el mismo «Asistió».

const RESPALDO_MS = 30_000;

/** Lo que el servidor ha confirmado en esta visita, con cuándo: manda sobre una lectura pedida antes. */
type Confirmado = { estado: EstadoEnLista; en: number };
type Lista = ListaDeClase & { pedidaEn: number };

export default function PasarListaPage() {
  const { sesionId } = useParams<{ sesionId: string }>();
  const router = useRouter();
  const href = usePortalHref();
  const { estudio } = useEstudio();
  const { online } = useOnline();
  const { instructora } = useSesionInstructora(estudio.slug, true, true);
  const esInstructora = Boolean(instructora);
  const ahoraMs = useAhoraMs();

  const [confirmados, setConfirmados] = useState<Record<string, Confirmado>>({});
  const [enCurso, setEnCurso] = useState<Record<string, true>>({});
  const [notaFila, setNotaFila] = useState<{ id: string; texto: string; error: boolean } | null>(null);
  const [escaner, setEscaner] = useState(false);

  const confirmar = useCallback((reservaId: string, estado: EstadoEnLista) => {
    setConfirmados((p) => ({ ...p, [reservaId]: { estado, en: Date.now() } }));
  }, []);
  const asistioPorQr = useCallback((reservaId: string) => confirmar(reservaId, 'asistio'), [confirmar]);
  const sesionCaducada = useCallback(() => router.push(href('/acceso/login')), [router, href]);

  const cargar = useCallback(
    // Monta antes que su guardia (es su padre): sin confirmar, no se pide nada.
    (): Promise<Lista | null> => {
      if (!esInstructora) return new Promise<never>(() => {});
      const pedidaEn = Date.now();
      return getListaClase(estudio.slug, sesionId).then((d) => (d ? { ...d, pedidaEn } : null));
    },
    [esInstructora, estudio.slug, sesionId],
  );
  const { data, estado, reintentar, refrescar } = useAsync(cargar, (d) => !d);

  const alCambiar = useCallback((ids: string[]) => {
    if (ids.includes(sesionId)) void refrescar();
  }, [sesionId, refrescar]);
  const { conectado } = useAforoEnVivo(supabase, {
    studioId: estudio.id, alCambiar, activo: esInstructora, auth: supabasePortal.auth,
  });

  const abierta = data != null && ahoraMs != null && puedePasarLista(data.clase, ahoraMs);

  // Respaldo del canal y vuelta a la app: lo que pasó mientras estaba en el bolsillo.
  useEffect(() => {
    if (!esInstructora) return;
    const alVolver = () => { if (document.visibilityState === 'visible') void refrescar(); };
    document.addEventListener('visibilitychange', alVolver);
    const t = !conectado && abierta
      ? window.setInterval(() => { if (document.visibilityState === 'visible') void refrescar(); }, RESPALDO_MS)
      : null;
    return () => {
      document.removeEventListener('visibilitychange', alVolver);
      if (t) window.clearInterval(t);
    };
  }, [esInstructora, conectado, abierta, refrescar]);

  const alternar = async (alumna: AlumnaEnLista, fila: EstadoFila) => {
    if (enCurso[alumna.reservaId] || !instructoraPuedeTocar(fila)) return;
    const accion = vino(fila) ? 'deshacer' : 'asistio';
    setEnCurso((p) => ({ ...p, [alumna.reservaId]: true }));
    setNotaFila(null);
    const r = await marcarAsistenciaEnLista(estudio.slug, sesionId, alumna.reservaId, accion);
    setEnCurso((p) => {
      const siguiente = { ...p };
      delete siguiente[alumna.reservaId];
      return siguiente;
    });
    if (!r.ok) {
      if (r.sesionCaducada) { router.push(href('/acceso/login')); return; }
      setNotaFila({ id: alumna.reservaId, texto: r.error, error: true });
      // Un 409 o lo que marcó otra persona: la fila enseña lo que hay de verdad.
      void refrescar();
      return;
    }
    confirmar(alumna.reservaId, r.estado);
    if (r.aviso) setNotaFila({ id: alumna.reservaId, texto: r.aviso, error: false });
    // Un toque distinto para quitarlo: que un segundo toque sin querer se note en la mano.
    void vibrar(r.estado === 'asistio' ? 'exito' : 'suave');
  };

  if (estado === 'loading') {
    return (
      <StudentShell modo="instructora">
        <PageHeader back titulo="Pasar lista" />
        <div className="px" style={{ marginTop: 14 }}><ListSkeleton n={4} h={56} /></div>
      </StudentShell>
    );
  }

  if (estado === 'error' || estado === 'empty' || !data) {
    return (
      <StudentShell modo="instructora">
        <PageHeader back titulo="Pasar lista" />
        <div className="px" style={{ paddingTop: 12 }}>
          <ErrorState
            titulo="No encontramos esta clase"
            cuerpo="Puede que ya no esté a tu nombre."
            onRetry={reintentar}
          />
        </div>
      </StudentShell>
    );
  }

  const { clase } = data;
  // Lo confirmado después de pedir esta lectura manda; si la lectura es posterior, ya lo trae (o trae
  // lo que otra persona cambió después, que es lo bueno).
  const alumnas = data.alumnas.map((a) => {
    const c = confirmados[a.reservaId];
    // Sin cambio (un «Asistió» sobre un «Automático» que ya estaba): se queda como venía.
    if (!c || c.en <= data.pedidaEn || c.estado === a.estado) return a;
    // Lo que confirma la instructora lo ha marcado una persona.
    return { ...a, estado: c.estado, origen: c.estado === 'asistio' ? 'PERSONA' as const : null };
  });
  const filas = alumnas.map((a) => estadoFila(a.estado, a.origen) ?? 'por-marcar');
  const cifras = contadoresLista(filas);
  const terminada = ahoraMs != null && ahoraMs > Date.parse(clase.fin);
  const puedeMarcar = abierta && online;
  const aviso = ahoraMs == null || abierta ? null
    : clase.cancelada ? 'Esta clase está cancelada.'
    : ahoraMs < ventanaLista(clase).abreMs
      ? `La lista se abre a las ${horaEnZona(new Date(ventanaLista(clase).abreMs).toISOString())}, una hora antes de la clase.`
      : 'La lista ya está cerrada. Si falta alguien por marcar, díselo al estudio.';
  const hayQueCorrigeElEstudio = filas.some((f) => !instructoraPuedeTocar(f));

  const botonQr = abierta && estudio.qrAcceso && online ? (
    <button
      type="button"
      aria-label="Escanear QR"
      onClick={() => setEscaner(true)}
      className="tap tap--icono"
      style={{ width: 44, height: 44, borderRadius: 999, border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--foreground)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
    >
      <Icono nombre="qr" tamano={20} />
    </button>
  ) : null;

  return (
    <StudentShell modo="instructora">
      <PageHeader back titulo={clase.tipo} sub={`${etiquetaDia(clase.fecha)} · ${clase.hora}–${clase.horaFin}`} accion={botonQr} />
      <div className="px" style={{ marginTop: 18, paddingBottom: 24 }}>
        {cifras.reservas === 0 ? (
          <EmptyState
            ilustracion="calendario"
            titulo="Nadie ha reservado esta clase"
            cuerpo="Si llega alguien sin reserva, díselo al estudio."
          />
        ) : (
          <section aria-label={`Lista de ${clase.tipo}`} data-testid="cabecera-lista">
            {/* Las cifras van en la cabecera de la lista, no en una tarjeta: es lo que mira de un vistazo. */}
            <p style={{ margin: '0 0 8px', fontSize: 'var(--t-meta)', fontWeight: 600, color: 'var(--subtle-foreground)' }}>
              <span aria-live="polite" data-testid="resumen-lista" className="t-num" style={{ color: 'var(--foreground)' }}>
                {textoVinieron(cifras, terminada)}
              </span>
              {textosExtra(cifras).map((t) => <span key={t}> · {t}</span>)}
            </p>
            {(aviso || !online) && (
              <p role="status" data-testid="aviso-lista" className="t-meta" style={{ margin: '0 0 10px' }}>
                {!online ? 'Sin conexión: para marcar necesitas red.' : aviso}
              </p>
            )}

            <ul style={{ listStyle: 'none', margin: 0, padding: 0, borderBottom: '1px solid var(--border)' }}>
              {alumnas.map((a, i) => {
                const fila = filas[i];
                const marcada = vino(fila);
                const esperando = Boolean(enCurso[a.reservaId]);
                const tocable = puedeMarcar && instructoraPuedeTocar(fila);
                const nota = notaFila?.id === a.reservaId ? notaFila : null;
                const detalle = [a.maquina, fila === 'vino-auto' ? ETIQUETA_FILA['vino-auto'] : null].filter(Boolean).join(' · ');
                const contenido = (
                  <>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span className="trunc" style={{ display: 'block', fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--foreground)' }}>
                        {a.nombre}
                      </span>
                      {detalle && (
                        <span className="t-meta trunc" style={{ display: 'block', marginTop: 1 }} title={fila === 'vino-auto' ? DETALLE_AUTOMATICO : undefined}>
                          {detalle}
                        </span>
                      )}
                    </span>
                    {fila === 'no-vino' || fila === 'sin-comprobar' ? (
                      <span className="t-meta" style={{ flexShrink: 0 }} title={fila === 'sin-comprobar' ? DETALLE_SIN_COMPROBAR : undefined}>
                        {ETIQUETA_FILA[fila]}
                      </span>
                    ) : (
                      <Marca marcada={marcada} esperando={esperando} tenue={!tocable} />
                    )}
                  </>
                );
                const estiloFila = {
                  display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 56, padding: '8px 0',
                } as const;
                return (
                  <li key={a.reservaId} data-testid="alumna-en-lista" data-fila={fila} style={{ borderTop: '1px solid var(--border)' }}>
                    {tocable ? (
                      <button
                        type="button"
                        aria-pressed={marcada}
                        aria-busy={esperando || undefined}
                        onClick={() => void alternar(a, fila)}
                        className="tap"
                        style={{ ...estiloFila, border: 'none', background: 'none', font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer' }}
                      >
                        {contenido}
                      </button>
                    ) : (
                      <div style={estiloFila}>{contenido}</div>
                    )}
                    {nota && (
                      <p
                        role={nota.error ? 'alert' : 'status'}
                        className="t-small"
                        style={{ margin: '0 0 8px', fontWeight: 600, color: nota.error ? 'var(--destructive-foreground)' : 'var(--subtle-foreground)' }}
                      >
                        {nota.texto}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
            {hayQueCorrigeElEstudio && (
              <p className="t-meta" style={{ margin: '10px 0 0' }}>«No vino» y «Sin comprobar» los corrige el estudio.</p>
            )}
          </section>
        )}
      </div>

      <Sheet open={escaner} onClose={() => setEscaner(false)} label="Escanear QR">
        <div style={{ padding: '6px 16px 18px', maxHeight: '88vh', overflowY: 'auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
            <div>
              <p className="t-h2" style={{ margin: 0 }}>Escanear QR</p>
              <p className="t-meta" style={{ margin: '2px 0 0' }}>{clase.tipo} · {clase.hora}</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setEscaner(false)}>Cerrar</Button>
          </div>
          {escaner && (
            <EscanerQrClase slug={estudio.slug} sesionId={sesionId} onAsistio={asistioPorQr} onSesionCaducada={sesionCaducada} />
          )}
        </div>
      </Sheet>
    </StudentShell>
  );
}

/** El círculo de la derecha: vacío por marcar, lleno con su marca cuando ha venido. */
function Marca({ marcada, esperando, tenue }: { marcada: boolean; esperando: boolean; tenue: boolean }) {
  return (
    <span
      aria-hidden
      style={{
        width: 28, height: 28, borderRadius: 999, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
        border: `2px solid ${marcada ? 'var(--primary)' : 'var(--border-strong)'}`,
        background: marcada ? 'var(--primary)' : 'transparent',
        color: 'var(--primary-foreground)',
        opacity: esperando ? 0.45 : tenue ? 0.55 : 1,
        transition: 'background .15s, border-color .15s, opacity .15s',
      }}
    >
      {marcada && <Icono nombre="hecho" tamano={16} />}
    </span>
  );
}
