'use client';

// «Dispositivos»: las sesiones abiertas de la cuenta, con cierre remoto, y los
// dispositivos de confianza de la verificación en dos pasos.

import { useState } from 'react';
import { LogOut, Monitor, Smartphone } from 'lucide-react';
import { supabase } from '@/lib/db/supabase';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DispositivosConfianza } from '@/components/auth/dispositivos-confianza';
import type { SesionAbierta } from '@/lib/auth/cuenta-seguridad-reglas';
import { Bloque, Fila, Insignia, Mensaje, fechaHora, pildora } from './piezas';
import { cortarAvisosDeOtros } from '@/lib/auth/cortar-avisos';

export function Dispositivos({ sesiones, dosPasos, onCambio }: {
  /** `undefined` = leyendo; `null` = no se puede leer la lista. */
  sesiones: SesionAbierta[] | null | undefined; dosPasos: boolean; onCambio: () => void;
}) {
  const [aCerrar, setACerrar] = useState<SesionAbierta | 'otras' | null>(null);
  const [cerrando, setCerrando] = useState(false);
  const [msg, setMsg] = useState<{ texto: string; error: boolean } | null>(null);

  async function cerrar(que: SesionAbierta | 'otras') {
    setCerrando(true); setMsg(null);
    let ok = false;
    let avisos = true;
    if (que === 'otras') {
      ok = !(await supabase.auth.signOut({ scope: 'others' })).error;
      if (ok) avisos = await cortarAvisosDeOtros((await supabase.auth.getSession()).data.session?.access_token);
    } else {
      const { data: { session } } = await supabase.auth.getSession();
      const res = session ? await fetch(`/api/auth/cuenta-seguridad?id=${encodeURIComponent(que.id)}`, {
        method: 'DELETE', headers: { Authorization: `Bearer ${session.access_token}` },
      }).catch(() => null) : null;
      ok = !!res?.ok;
    }
    setCerrando(false);
    setMsg(ok && !avisos
      ? { texto: 'Sesiones cerradas, pero no hemos podido quitar sus avisos: pueden seguir recibiéndolos.', error: true }
      : ok
      ? { texto: 'Sesión cerrada. Si ese dispositivo la tiene abierta ahora, dejará de funcionar como mucho en una hora.', error: false }
      : { texto: 'No se ha podido cerrar. Vuelve a intentarlo.', error: true });
    if (ok) onCambio();
  }

  return (
    <Bloque titulo="Dispositivos" frase="Dónde tienes la sesión abierta. Si no reconoces alguno, ciérralo y cambia tu contraseña.">
      {sesiones === undefined ? (
        <p className="py-3 text-[13px] text-muted-foreground">Cargando…</p>
      ) : sesiones === null ? (
        <p className="py-3 text-[13px] text-muted-foreground">Ahora mismo no se puede ver la lista de sesiones. Sí puedes cerrar todas las demás.</p>
      ) : (
        <ul className="divide-y divide-border" data-testid="sesiones-abiertas">
          {sesiones.map(s => (
            <li key={s.id}>
              <Fila
                icono={/iPhone|Móvil|iPad|Tablet/.test(s.dispositivo) ? <Smartphone size={16} /> : <Monitor size={16} />}
                titulo={s.dispositivo}
                insignia={s.esEsta ? <Insignia>Este dispositivo</Insignia> : null}
                detalle={`Última actividad: ${fechaHora(s.ultimaEn)}${s.ip ? ` · IP ${s.ip}` : ''}`}
              >
                {!s.esEsta && (
                  <button type="button" className={pildora} disabled={cerrando} onClick={() => setACerrar(s)}
                    aria-label={`Cerrar la sesión de ${s.dispositivo}`}>
                    <LogOut size={14} aria-hidden />Cerrar
                  </button>
                )}
              </Fila>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-2 border-t border-border py-3">
        <button type="button" className={pildora} disabled={cerrando} onClick={() => setACerrar('otras')}>Cerrar las demás sesiones</button>
        <Mensaje msg={msg} />
      </div>
      {dosPasos && <div className="pb-3"><DispositivosConfianza /></div>}
      <ConfirmDialog
        open={aCerrar !== null}
        onOpenChange={v => { if (!v) setACerrar(null); }}
        titulo={aCerrar === 'otras' ? '¿Cerrar las demás sesiones?' : '¿Cerrar esta sesión?'}
        descripcion={aCerrar === 'otras'
          ? `Se cierra en todos los dispositivos menos en este, también en la app del estudio. También dejan de recibir avisos.${dosPasos ? ' Los dispositivos de confianza lo siguen siendo: quítalos más abajo si alguno no es tuyo.' : ''}`
          : `Ese dispositivo tendrá que volver a entrar. También deja de recibir avisos; si hace tiempo que no abre la app, puede que aún le lleguen.${dosPasos ? ' Si además es de confianza, quítalo más abajo para que vuelva a pedirle el código.' : ''}`}
        textoConfirmar="Cerrar sesión"
        destructivo
        onConfirm={() => { if (aCerrar) void cerrar(aCerrar); }}
      />
    </Bloque>
  );
}
