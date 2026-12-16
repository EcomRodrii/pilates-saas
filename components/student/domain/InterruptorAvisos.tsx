'use client';

import Link from 'next/link';
import { usePortalHref } from '@/components/student/contexto';
import { getPreferencias } from '@/lib/student/perfil-y-avisos';
import { hayPushElegido } from '@/lib/student/avisos-seleccion';
import { useCallback, useEffect, useState } from 'react';
import { activarPushStudent, contextoPushStudent, desactivarPushStudent } from '@/lib/student/push';
import { estadoPush, textoPush, type EstadoPush } from '@/lib/student/push-estado';
import { esAppNativa } from '@/lib/nativo/puente';
import { useOnline } from '@/lib/student/useOnline';
import { useToast } from '@/components/student/ui/Toast';
import { Interruptor } from '@/components/student/ui/Interruptor';

// El interruptor de «avisos al móvil en ESTE dispositivo», donde la alumna los
// mira: arriba de Avisos. Hasta ahora solo estaba en Perfil → Preferencias, y
// quien quería apagarlos (o encenderlos) tras ver un aviso no sabía dónde.
// Misma lógica que Preferencias: se relee el estado REAL después de cada acción,
// y nunca se dice «activados» sin estarlo. Si no hay nada que ella pueda hacer
// (permiso bloqueado, iPhone sin instalar) se explica en una línea; si el
// dispositivo no admite avisos, no se pinta nada.

export function InterruptorAvisos({ estudioId, slug }: { estudioId: string; slug: string }) {
  const href = usePortalHref();
  const [hayElegidos, setHayElegidos] = useState<boolean | null>(null);
  const { online } = useOnline();
  const { toast } = useToast();
  const [estado, setEstado] = useState<EstadoPush | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const leer = useCallback(async () => {
    setEstado(estadoPush(await contextoPushStudent(slug, estudioId)));
    try { setHayElegidos(hayPushElegido(await getPreferencias())); } catch { setHayElegidos(null); }
  }, [slug, estudioId]);

  useEffect(() => {
    const actualizar = () => { if (document.visibilityState === 'visible') void leer().catch(() => setEstado(null)); };
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void leer().catch(() => setEstado(null));
    window.addEventListener('focus', actualizar);
    document.addEventListener('visibilitychange', actualizar);
    return () => { window.removeEventListener('focus', actualizar); document.removeEventListener('visibilitychange', actualizar); };
  }, [leer]);

  if (!estado) return null;
  const silenciados = estado === 'granted-on' && hayElegidos === false;
  const base = textoPush(estado, esAppNativa());
  const t = silenciados ? { ...base, titulo: 'Dispositivo registrado; avisos silenciados', cuerpo: 'Has apagado todos los tipos de aviso al móvil. Elige cuáles quieres recibir.' } : base;

  async function alternar() {
    if (!t.accion || ocupado) return;
    setOcupado(true);
    try {
      if (t.accion === 'activar') {
        const r = await activarPushStudent(estudioId, slug);
        if (!r.ok && r.motivo !== 'denied') toast('No hemos podido activar los avisos en este dispositivo.', { variant: 'error' });
      } else if (!(await desactivarPushStudent(slug))) {
        toast('No hemos podido desactivar los avisos en este dispositivo.', { variant: 'error' });
      }
      await leer();
    } catch {
      toast('No hemos podido comprobar los avisos. Revisa tu conexión e inténtalo de nuevo.', { variant: 'error' });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="px" style={{ marginTop: 12 }}>
      <div className="card" style={{ overflow: 'hidden' }} data-testid="avisos-interruptor" data-estado={estado}>
        {t.accion ? (
          <Interruptor label={t.titulo} sub={t.cuerpo} on={t.encendido} disabled={!online || ocupado} onChange={() => void alternar()} />
        ) : (
          <div style={{ padding: '13px 15px', minHeight: 56 }}>
            <span style={{ display: 'block', fontSize: 'var(--t-small)', fontWeight: 700 }}>{t.titulo}</span>
            <span className="t-meta" style={{ display: 'block', marginTop: 1 }}>{t.cuerpo}</span>
          </div>
        )}
      </div>
      {silenciados && <p className="t-meta" style={{ marginTop: 8 }}><Link href={href('/perfil/preferencias') + '#avisos-movil'} className="tap">Elegir qué avisos recibir</Link></p>}
    </div>
  );
}
