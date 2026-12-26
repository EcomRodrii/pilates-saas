'use client';

import { useEffect, useState } from 'react';
import { authHeader } from '@/lib/api-client';
import { inputCls } from '@/components/configuracion/estilos';
import {
  MAX_TEXTO_PLANTILLA, PLANTILLAS, errorDeTexto, leerEstados, type EstadoPlantilla, type TipoPlantilla,
} from '@/lib/whatsapp-plantillas';

const ETIQUETA: Record<EstadoPlantilla, string> = {
  APROBADA: 'Aprobado por Meta: se envía siempre',
  EN_REVISION: 'Meta lo está revisando (suele tardar menos de un día)',
  RECHAZADA: 'Meta lo ha rechazado: cambia el texto y guarda',
  SIN_CREAR: 'Todavía no está en tu cuenta de Meta',
};

/** Pide al servidor que cree en Meta lo que falte y devuelve cómo está cada mensaje. `null` = no se ha podido. */
export async function sincronizarMensajesWhatsapp(): Promise<Record<TipoPlantilla, EstadoPlantilla> | null> {
  try {
    const res = await fetch('/api/integrations/whatsapp/plantillas', { method: 'POST', headers: await authHeader() });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; estados?: Record<TipoPlantilla, EstadoPlantilla> };
    return res.ok && data.ok ? data.estados ?? null : null;
  } catch {
    return null;
  }
}

/** Los textos de los avisos automáticos, con lo que Meta dice de cada uno. */
export function MensajesAutomaticos({ form, guardadas, onCambio }: {
  form: Record<string, string>;
  guardadas: Record<string, string>;
  onCambio: (clave: string, valor: string) => void;
}) {
  const [estados, setEstados] = useState(() => leerEstados(guardadas));
  // Al abrir y después de guardar otro texto, se vuelve a preguntar a Meta.
  const textosGuardados = PLANTILLAS.map((p) => guardadas[p.claveTexto] ?? '').join('\n');
  useEffect(() => {
    let vivo = true;
    void sincronizarMensajesWhatsapp().then((r) => { if (vivo && r) setEstados(r); });
    return () => { vivo = false; };
  }, [textosGuardados]);

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h3 className="text-sm font-semibold text-foreground">Mensajes automáticos</h3>
        <p className="mt-1 text-sm text-muted-foreground text-pretty">
          Escribe cada uno como quieras. Los datos entre llaves se rellenan solos y tienen que seguir ahí, en el mismo orden.
          Meta revisa cada texto antes de dejar que se envíe.
        </p>
      </div>
      {PLANTILLAS.map((p) => {
        const valor = form[p.claveTexto] || p.textoPorDefecto;
        const error = errorDeTexto(p.tipo, valor);
        const estado = estados[p.tipo];
        const id = `whatsapp-texto-${p.tipo}`;
        return (
          <div key={p.tipo} className="flex flex-col gap-1">
            <label htmlFor={id} className="text-sm font-medium text-foreground">{p.titulo}</label>
            <textarea
              id={id}
              className={`${inputCls} h-auto min-h-24 py-2`}
              maxLength={MAX_TEXTO_PLANTILLA}
              value={valor}
              aria-invalid={!!error}
              aria-describedby={`${id}-estado`}
              onChange={(e) => onCambio(p.claveTexto, e.target.value === p.textoPorDefecto ? '' : e.target.value)}
            />
            <p id={`${id}-estado`} className={error ? 'text-sm font-medium text-destructive text-pretty' : 'text-sm text-muted-foreground text-pretty'}>
              {error ?? (estado ? ETIQUETA[estado] : 'Consultando a Meta…')}
            </p>
            {!!form[p.claveTexto] && (
              <button type="button" onClick={() => onCambio(p.claveTexto, '')} className="min-h-11 self-start text-sm font-medium text-foreground underline">
                Volver al texto de Tentare
              </button>
            )}
          </div>
        );
      })}
      <p className="text-sm text-muted-foreground text-pretty">
        Meta cobra los mensajes directamente a tu cuenta de WhatsApp. Para que salgan, añade una tarjeta en{' '}
        <a href="https://business.facebook.com/wa/manage/home/" target="_blank" rel="noreferrer" className="underline">WhatsApp Manager</a>.
      </p>
    </section>
  );
}
