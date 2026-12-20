'use client';

import { useId } from 'react';
import { cn } from '@/lib/utils';
import type { Studio } from '@/lib/types';
import { labelCls } from '@/components/configuracion/estilos';
import { BarraGuardar } from '@/components/configuracion/shell/barra-guardar';
import type { PropsFormularioCajon } from '@/components/configuracion/shell/cajon-ajuste';
import { useFormularioEstudio } from '@/components/configuracion/formulario-estudio';
import { TEXTO_FIRMA_MAX } from '@/lib/firma-acuerdos';
import { FirmasRecibidas } from '@/components/configuracion/firmas-recibidas';
import { PlantillasAcuerdos } from '@/components/configuracion/plantillas-acuerdos';

// «Firma de acuerdos al reservar», el cajón de su fila en Alta de clientes: el estudio escribe SU texto y
// decide si la alumna firma en cada reserva o una sola vez. Apagado por defecto. El texto lo redacta el
// estudio (Tentare no da cláusulas legales); la prueba que se guarda es técnica, no un consejo jurídico.

type Modo = Studio['firmaAcuerdosModo'];
interface Valores { firmaAcuerdosActiva: boolean; firmaAcuerdosModo: Modo; firmaAcuerdosTexto: string }

export function formularioFirmaAcuerdos(s: Studio | null): Valores {
  return {
    firmaAcuerdosActiva: s?.firmaAcuerdosActiva ?? false,
    firmaAcuerdosModo: s?.firmaAcuerdosModo ?? 'una_vez',
    firmaAcuerdosTexto: s?.firmaAcuerdosTexto ?? '',
  };
}

const MODOS: readonly [Modo, string, string][] = [
  ['una_vez', 'Una sola vez', 'Firma la primera vez y no vuelve a firmar, salvo que cambies el texto.'],
  ['cada_vez', 'En cada reserva', 'Firma antes de reservar cada clase.'],
];

export function FormFirmaAcuerdos({ showToast, onGuardado }: PropsFormularioCajon) {
  const id = useId();
  const { form, setForm, hayCambios, guardar, descartar } = useFormularioEstudio(formularioFirmaAcuerdos, showToast);
  const sinTexto = form.firmaAcuerdosActiva && form.firmaAcuerdosTexto.trim() === '';

  async function alGuardar(): Promise<string | null> {
    if (sinTexto) return 'Escribe el texto que tus clientes van a firmar.';
    const res = await guardar({
      firmaAcuerdosActiva: form.firmaAcuerdosActiva,
      firmaAcuerdosModo: form.firmaAcuerdosModo,
      firmaAcuerdosTexto: form.firmaAcuerdosTexto.trim(),
    }, null);
    if (!res) return 'Ya se estaba guardando';
    if (!res.ok) return res.error;
    onGuardado('Firma de acuerdos guardada');
    return null;
  }

  return (
    <>
      <div className="space-y-5 pb-6">
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            className="mt-1 size-4 accent-[var(--brand)]"
            checked={form.firmaAcuerdosActiva}
            onChange={e => { const v = e.target.checked; setForm(f => ({ ...f, firmaAcuerdosActiva: v })); }}
          />
          <span>
            <span className="block text-sm font-medium text-foreground">Pedir firma antes de reservar</span>
            <span className="mt-0.5 block text-sm text-muted-foreground text-pretty">
              Sin firma no pueden reservar clases desde la app o tu web (firman en la app). Lo que apuntas tú desde el panel y las citas no la piden. Se guarda qué texto firmó, cuándo y su trazo.
            </span>
          </span>
        </label>

        <div>
          <p id={`${id}-modo`} className={labelCls}>Cuándo firma</p>
          <div role="radiogroup" aria-labelledby={`${id}-modo`} className="mt-2 space-y-2">
            {MODOS.map(([modo, titulo, detalle]) => (
              <label
                key={modo}
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors',
                  form.firmaAcuerdosModo === modo ? 'border-brand bg-brand/5' : 'border-border hover:bg-muted',
                )}
              >
                <input
                  type="radio"
                  name={`${id}-modo`}
                  className="mt-1 size-4 accent-[var(--brand)]"
                  checked={form.firmaAcuerdosModo === modo}
                  onChange={() => setForm(f => ({ ...f, firmaAcuerdosModo: modo }))}
                />
                <span>
                  <span className="block text-sm font-medium text-foreground">{titulo}</span>
                  <span className="mt-0.5 block text-sm text-muted-foreground text-pretty">{detalle}</span>
                </span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor={`${id}-texto`} className={labelCls}>Texto que firman</label>
          <p className="mb-2 text-xs text-muted-foreground text-pretty">
            Lo redactas tú. Si lo cambias, quien firmó el anterior tendrá que firmar el nuevo. Consulta con tu asesor legal que el texto y la firma con el dedo valen para lo que necesitas.
          </p>
          <textarea
            id={`${id}-texto`}
            rows={10}
            maxLength={TEXTO_FIRMA_MAX}
            className="w-full resize-y rounded-lg border border-input bg-card px-3 py-2 text-base text-foreground transition-colors [@media(pointer:fine)]:text-sm"
            value={form.firmaAcuerdosTexto}
            onChange={e => { const v = e.target.value; setForm(f => ({ ...f, firmaAcuerdosTexto: v })); }}
            aria-invalid={sinTexto}
          />
          {sinTexto && <p className="mt-1 text-xs text-destructive">Escribe el texto para poder activarlo.</p>}
        </div>
      </div>
      <PlantillasAcuerdos />
      <FirmasRecibidas />
      <BarraGuardar
        seccion="altas"
        cambios={hayCambios ? ['Firma de acuerdos'] : []}
        onGuardar={alGuardar}
        onDescartar={descartar}
      />
    </>
  );
}
