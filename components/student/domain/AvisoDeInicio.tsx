'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Icono, type NombreIcono } from '@/components/student/ui/Icono';
import { getAmigas, type Invitacion } from '@/lib/student/amigas';
import type { AvisoInicio } from '@/lib/student/aviso-inicio';

/** Las invitaciones a clase se piden aparte: no retrasan Inicio. */
export function useInvitaciones(studioId: string): Invitacion[] {
  const [lista, setLista] = useState<Invitacion[]>([]);
  useEffect(() => {
    let vivo = true;
    void getAmigas(studioId).then((a) => { if (vivo && a.activo) setLista(a.invitaciones ?? []); }).catch(() => {});
    return () => { vivo = false; };
  }, [studioId]);
  return lista;
}

function textos(a: Exclude<AvisoInicio, { tipo: 'pago' }>, href: (ruta: string) => string): { icono: NombreIcono; titulo: string; sub: string; a: string } {
  if (a.tipo === 'plaza') return { icono: 'plaza', titulo: 'Tienes una plaza', sub: 'Acéptala antes de que caduque.', a: href('/mis-reservas') };
  if (a.tipo === 'qr') return { icono: 'calendario', titulo: 'Tu clase es en un rato', sub: 'Ten a mano tu QR de acceso.', a: href('/perfil/qr') };
  if (a.tipo === 'espera' && a.porAprobar) return { icono: 'plaza', titulo: 'Tu reserva está pendiente', sub: 'Todavía no tienes la plaza: falta que el estudio la confirme.', a: href('/mis-reservas') };
  if (a.tipo === 'espera') return { icono: 'plaza', titulo: 'Estás en lista de espera', sub: 'Apuntarte no garantiza la plaza.', a: href('/mis-reservas') };
  if (a.tipo === 'recuperacion') {
    const c = a.dias === 0 ? 'hoy' : a.dias === 1 ? 'mañana' : `en ${a.dias} días`;
    return { icono: 'racha', titulo: `Una recuperación caduca ${c}`, sub: a.cuantas === 1 ? 'Úsala reservando una clase.' : `Tienes ${a.cuantas} por usar.`, a: href('/reservar') };
  }
  if (a.tipo === 'invitacion') return { icono: 'personas', titulo: `${a.nombre.split(' ')[0]} te propone una clase`, sub: 'Ver la clase', a: href(`/reservar/${a.claseId}`) };
  const cuando = a.dias === 0 ? 'hoy' : a.dias === 1 ? 'mañana' : `en ${a.dias} días`;
  return { icono: 'bono', titulo: `Tu bono caduca ${cuando}`, sub: `Te ${a.quedan === 1 ? 'queda 1 clase' : `quedan ${a.quedan} clases`}.`, a: href('/reservar') };
}

/** El pago no pasa por aquí: Inicio sube su tarjeta «Lo tuyo». */
export function AvisoDeInicio({ aviso, href }: { aviso: Exclude<AvisoInicio, { tipo: 'pago' }>; href: (ruta: string) => string }) {
  const t = textos(aviso, href);
  return (
    <Link href={t.a} className="card tap a-up" data-testid="aviso-inicio" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px', color: 'var(--foreground)' }}>
      <span aria-hidden style={{ width: 36, height: 36, borderRadius: 12, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--accent-soft)', color: 'var(--accent-soft-foreground)' }}>
        <Icono nombre={t.icono} tamano={19} />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="t-card-title" style={{ display: 'block' }}>{t.titulo}</span>
        <span className="t-meta" style={{ display: 'block' }}>{t.sub}</span>
      </span>
      <Icono nombre="chevron-derecha" tamano={18} />
    </Link>
  );
}
