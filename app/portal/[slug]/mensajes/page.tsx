'use client';

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { StudentShell } from '@/components/student/shell/StudentShell';
import { PageHeader } from '@/components/student/shell/PageHeader';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { useAsync } from '@/lib/student/useAsync';
import { fetchConversaciones, abrirConversacionConEstudio } from '@/lib/student/mensajeria';
import { colorPersona, selloLista, tituloConversacionAlumna, unaLinea } from '@/lib/mensajeria/presentacion';
import { AvatarSocia } from '@/components/student/domain/AvatarSocia';
import { Button } from '@/components/student/ui/Button';
import { EmptyState, ErrorState, ListSkeleton, OfflineState } from '@/components/student/ui/States';
import { useToast } from '@/components/student/ui/Toast';
import { Icono } from '@/components/student/ui/Icono';
import { useCapaNueva } from '@/lib/student/use-capa-nueva';

// Bandeja de la alumna. No estaba en la reconstrucción del portal (#1591/
// #1593) — el backend (RLS, RPC `abrir_conversacion`, resumen con
// previsualización/no-leído de lib/mensajeria/resumen.ts) llevaba semanas
// listo sin ninguna pantalla que lo llamara. Mismo idioma visual que
// Comunidad y Notificaciones: no hay página del paquete de diseño para esto.

export default function MensajesPage() {
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const router = useRouter();
  const { toast } = useToast();
  const [abriendo, setAbriendo] = useState(false);
  // Diseño nuevo: la fila vacía dice lo de la referencia (las filas planas ya las pone `student-nuevo.css`).
  const nueva = useCapaNueva();

  const cargar = useCallback(async () => {
    const conversaciones = await fetchConversaciones(estudio.id);
    if (conversaciones === null) throw new Error('conversaciones');
    return conversaciones;
  }, [estudio.id]);
  const { data, estado, reintentar } = useAsync(cargar);

  const escribirAlEstudio = async () => {
    if (abriendo) return;
    setAbriendo(true);
    const r = await abrirConversacionConEstudio(estudio.id);
    setAbriendo(false);
    if (!r.ok) { toast(r.error, { variant: 'error' }); return; }
    router.push(href(`/mensajes/${r.id}`));
  };

  return (
    <StudentShell>
      <PageHeader
        titulo="Mensajes"
        back
        accion={<Button size="sm" onClick={() => void escribirAlEstudio()} loading={abriendo}>Escribir</Button>}
      />
      <div className="px lista-chats" style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 560 }}>
        {estado === 'loading' && <ListSkeleton n={4} h={68} />}
        {estado === 'error' && <ErrorState onRetry={reintentar} />}
        {estado === 'offline' && <OfflineState cuerpo="Necesitas conexión para ver tus mensajes." />}
        {estado === 'empty' && (
          <EmptyState
            ilustracion="charla"
            titulo="Tu estudio, más cerca"
            cuerpo="Dudas, ideas o algo que quieras compartir: escribe a tu estudio por aquí."
            accion="Escribir al estudio"
            onAccion={() => void escribirAlEstudio()}
          />
        )}
        {estado === 'ready' && data!.map((c) => {
          // Lo calcula el servidor con SU marca de lectura (lib/mensajeria/resumen.ts):
          // aquí no hace falta saber «quién soy», y mientras eso no resolvía, su propio
          // mensaje encendía el punto.
          const sinLeer = c.sin_leer;
          const nombre = tituloConversacionAlumna(c, estudio.nombre);
          return (
            <Link
              key={c.id}
              href={href(`/mensajes/${c.id}`)}
              className="card card--tap a-up"
              style={{ display: 'flex', gap: 11, alignItems: 'center', padding: '12px 14px' }}
            >
              {c.tipo === 'ALUMNA_INSTRUCTORA' && c.interlocutor ? (
                <AvatarSocia nombre={c.interlocutor.nombre} fotoUrl={c.interlocutor.fotoUrl} size={40} />
              ) : (
                <span aria-hidden style={{ width: 40, height: 40, flexShrink: 0, borderRadius: 999, background: colorPersona(c.id), color: '#fff', fontSize: 'var(--t-body)', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {/* «Tu instructora» no es un nombre: su inicial era la T de «Tu». */}
                  {c.tipo === 'ALUMNA_INSTRUCTORA' ? <Icono nombre="perfil" tamano={20} /> : nombre.slice(0, 1).toUpperCase()}
                </span>
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <p style={{ margin: 0, fontSize: 'var(--t-body)', fontWeight: sinLeer ? 800 : 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nombre}</p>
                  <span className="t-num" style={{ fontSize: 'var(--t-micro)', fontWeight: 600, color: 'var(--subtle-foreground)', flexShrink: 0 }}>{selloLista(c.ultimo_mensaje_en ?? c.creado_en)}</span>
                </div>
                <p style={{ margin: '2px 0 0', fontSize: 'var(--t-small)', color: sinLeer ? 'var(--foreground)' : 'var(--muted-foreground)', fontWeight: sinLeer ? 700 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {unaLinea(c.ultimo_cuerpo) || (nueva ? 'Aún no hay mensajes' : 'Sin mensajes todavía')}
                </p>
              </div>
              {sinLeer && <span aria-label="Sin leer" style={{ width: 9, height: 9, flexShrink: 0, borderRadius: 99, background: 'var(--accent)' }} />}
            </Link>
          );
        })}
      </div>
    </StudentShell>
  );
}
