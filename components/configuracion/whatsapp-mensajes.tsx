'use client';

import { useEffect, useState } from 'react';
import { authHeader } from '@/lib/api-client';
import { btnSecondary, inputCls } from '@/components/configuracion/estilos';
import {
  MAX_TEXTO_PLANTILLA, PLANTILLAS, PLANTILLAS_ACTIVAS, avisoDePlantillas, errorDeTexto, leerEstados, type EstadoPlantilla, type TipoPlantilla,
} from '@/lib/whatsapp-plantillas';

const ETIQUETA: Record<EstadoPlantilla, string> = {
  APROBADA: 'Aprobado por Meta: se envía siempre',
  EN_REVISION: 'Meta lo está revisando (suele tardar menos de un día)',
  RECHAZADA: 'Meta lo ha rechazado: cambia el texto y guarda',
  PAUSADA: 'Meta lo ha pausado: no se envía hasta que lo reactive',
  OTRA_CATEGORIA: 'Meta lo ha clasificado como publicidad y no se envía: cambia el texto y guarda',
  SIN_CREAR: 'Todavía no está en tu cuenta de Meta',
};

type Respuesta = { activado: boolean; estados: Partial<Record<TipoPlantilla, EstadoPlantilla>>; detenida?: boolean };

/** Pregunta a Meta cómo está cada mensaje (y crea los que falten si está activado). `error` = no se ha podido, y por qué. */
async function sincronizarMensajesWhatsapp(activar: boolean, reintentar = false): Promise<Respuesta | { error: string }> {
  try {
    const res = await fetch('/api/integrations/whatsapp/plantillas', {
      method: 'POST', headers: { ...(await authHeader()), 'Content-Type': 'application/json' }, body: JSON.stringify({ activar, reintentar }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string } & Respuesta;
    return res.ok && data.ok ? data : { error: data.error ?? 'No se ha podido. Vuelve a intentarlo.' };
  } catch {
    return { error: 'No hemos podido hablar con el servidor.' };
  }
}

/** Los textos de los avisos automáticos, con lo que Meta dice de cada uno. */
export function MensajesAutomaticos({ form, guardadas, onCambio }: {
  form: Record<string, string>;
  guardadas: Record<string, string>;
  onCambio: (clave: string, valor: string) => void;
}) {
  const [estados, setEstados] = useState(() => leerEstados(guardadas));
  const [activado, setActivado] = useState(guardadas.mensajesAutomaticos === 'true');
  const [activando, setActivando] = useState(false);
  const [fallo, setFallo] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [errorReintento, setErrorReintento] = useState<string | null>(null);
  const [reintentando, setReintentando] = useState(false);
  // Al abrir y después de guardar otro texto, se vuelve a preguntar a Meta.
  const textosGuardados = PLANTILLAS.map((p) => guardadas[p.claveTexto] ?? '').join('\n');
  useEffect(() => {
    if (!activado) return;
    let vivo = true;
    void sincronizarMensajesWhatsapp(false).then((r) => { if (vivo && !('error' in r)) { setEstados(r.estados); setAviso(avisoDePlantillas(r, false)); } });
    return () => { vivo = false; };
  }, [textosGuardados, activado]);

  async function activar() {
    setActivando(true);
    setFallo(false);
    const r = await sincronizarMensajesWhatsapp(true);
    setActivando(false);
    if ('error' in r) return setFallo(true);
    setEstados(r.estados);
    setActivado(true);
  }

  async function reintentar() {
    setReintentando(true);
    setErrorReintento(null);
    const r = await sincronizarMensajesWhatsapp(false, true);
    setReintentando(false);
    if ('error' in r) return setErrorReintento(r.error);
    setEstados(r.estados);
    setAviso(avisoDePlantillas(r, true));
  }

  if (!activado) {
    return (
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-foreground">Mensajes automáticos</h3>
        <p className="text-sm text-muted-foreground text-pretty">
          Si los activas, Tentare crea sus textos en tu cuenta de Meta y podrás cambiarlos aquí. Meta cobra cada mensaje enviado a tu cuenta.
        </p>
        <button type="button" onClick={() => { void activar(); }} disabled={activando} className={`${btnSecondary} self-start`}>
          {activando ? 'Activando…' : 'Activar mensajes automáticos'}
        </button>
        {fallo && <p role="alert" className="text-sm font-medium text-destructive">No se ha podido activar. Vuelve a intentarlo.</p>}
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h3 className="text-sm font-semibold text-foreground">Mensajes automáticos</h3>
        <p className="mt-1 text-sm text-muted-foreground text-pretty">
          Escribe cada uno como quieras. Los datos entre llaves se rellenan solos y tienen que seguir ahí, en el mismo orden.
          Meta revisa cada texto antes de dejar que se envíe.
        </p>
      </div>
      {aviso && (
        <div role="alert" className="flex flex-col gap-2">
          <p className="text-sm font-medium text-destructive text-pretty">{aviso}</p>
          <button type="button" onClick={() => { void reintentar(); }} disabled={reintentando} className={`${btnSecondary} self-start`}>
            {reintentando ? 'Intentando…' : 'Volver a intentar'}
          </button>
          {errorReintento && <p className="text-sm font-medium text-destructive text-pretty">{errorReintento}</p>}
        </div>
      )}
      {PLANTILLAS_ACTIVAS.map((p) => {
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
