'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';
import { nifValido } from '@/lib/nif';
import { useStudio } from '@/lib/studio-context';
import { actualizarDatosFacturaTentare } from '@/lib/api-client';
import { nombreComercialEnFactura, nombreFacturacion, preferenciaFacturaSiCambia } from '@/lib/billing/datos-facturacion-cliente';
import type { Studio } from '@/lib/types';
import { inputCls } from '@/components/configuracion/estilos';
import { BarraGuardar } from '@/components/configuracion/shell/barra-guardar';
import type { PropsFormularioCajon } from '@/components/configuracion/shell/cajon-ajuste';
import { Campo, useFormularioEstudio } from '@/components/configuracion/formulario-estudio';

// «Datos fiscales e IVA»: el cajón de su fila en Cobros y facturas. Guarda SOLO
// razón social, NIF e IVA (formulario-estudio.tsx, #2027), y «Guardado» solo con
// la fila confirmada: si no, el cajón se queda abierto con lo escrito.
//
// `#datos-fiscales` es un ancla con enlaces de verdad —«Poner mi NIF ahora» de
// Cobros → Facturas, el aviso del contrato, la guía— y abre este cajón.
//
// Cambiar el IVA es dinero: pregunta antes de guardar, con lo que cambia.

type DatosFiscalesForm = {
  razonSocial: string;
  nif: string;
  /** Como texto porque es el valor del `<select>`; se guarda como número. */
  ivaPorDefecto: string;
  facturaMuestraNombreComercial: boolean;
};

function aFormulario(s: Studio | null): DatosFiscalesForm {
  return {
    razonSocial: s?.razonSocial ?? '',
    nif: s?.nif ?? '',
    ivaPorDefecto: String(s?.ivaPorDefecto ?? 21),
    facturaMuestraNombreComercial: s?.facturaMuestraNombreComercial ?? false,
  };
}

const TIPOS_IVA = [['21', '21 % · General'], ['10', '10 % · Reducido'], ['4', '4 % · Superreducido'], ['0', '0 % · Exento']] as const;

export function FormDatosFiscales({ showToast, onGuardado }: PropsFormularioCajon) {
  const { form, setForm, base, hayCambios, guardar, descartar } = useFormularioEstudio(aFormulario, showToast);

  const nifInvalido = form.nif.trim() !== '' && !nifValido(form.nif);
  const cambiaIva = form.ivaPorDefecto !== base.ivaPorDefecto;
  const { studio } = useStudio();
  const enFactura = {
    nombre: studio?.nombre ?? null,
    razon_social: form.razonSocial,
    factura_muestra_nombre_comercial: form.facturaMuestraNombreComercial,
  };
  const comercialEnFactura = nombreComercialEnFactura(enFactura);
  const [actualizando, setActualizando] = useState(false);
  async function actualizarFactura() {
    setActualizando(true);
    const r = await actualizarDatosFacturaTentare();
    setActualizando(false);
    if (r === 'error') showToast('No se ha podido actualizar. Vuelve a intentarlo más tarde.', { variant: 'error' });
    else showToast(r === 'aplicado' ? 'Tus próximas facturas llevarán estos datos' : 'No hay una suscripción propia que actualizar');
  }

  async function alGuardar(): Promise<string | null> {
    const res = await guardar({
      razonSocial: form.razonSocial,
      nif: form.nif,
      // Lo lee el TPV (app/api/pos/catalogo) y el desglose de cada factura nueva.
      ivaPorDefecto: Number(form.ivaPorDefecto),
      ...preferenciaFacturaSiCambia(form.facturaMuestraNombreComercial, base.facturaMuestraNombreComercial),
    }, null);
    if (!res) return 'Ya se estaba guardando';
    if (!res.ok) return res.error;
    const enTentare = await actualizarDatosFacturaTentare();
    onGuardado(enTentare !== 'error' ? 'Datos fiscales guardados' : 'Guardado, pero la factura de tu suscripción no se ha actualizado. Vuelve a intentarlo desde aquí.');
    return null;
  }

  return (
    <>
      <div className="grid grid-cols-1 gap-5 pb-6">
        <Campo label="Razón social" ayuda="El nombre legal, si no es el de tu estudio.">
          {id => (
            <input id={id} className={inputCls} value={form.razonSocial}
              onChange={e => { const v = e.target.value; setForm(f => ({ ...f, razonSocial: v })); }} />
          )}
        </Campo>
        <Campo label="NIF / CIF" error={nifInvalido ? 'La letra o el dígito de control no cuadran.' : null}>
          {id => (
            <input
              id={id}
              className={cn(inputCls, nifInvalido && 'border-destructive')}
              value={form.nif}
              autoCapitalize="characters"
              aria-invalid={nifInvalido}
              onChange={e => { const v = e.target.value; setForm(f => ({ ...f, nif: v })); }}
            />
          )}
        </Campo>
        <Campo label="IVA general" ayuda="Tus precios llevan el IVA incluido: cambia el desglose, no el total.">
          {id => (
            <select
              id={id}
              className={cn(inputCls, 'cursor-pointer @sm/config:max-w-xs')}
              value={form.ivaPorDefecto}
              onChange={e => { const v = e.target.value; setForm(f => ({ ...f, ivaPorDefecto: v })); }}
            >
              {TIPOS_IVA.map(([valor, texto]) => <option key={valor} value={valor}>{texto}</option>)}
            </select>
          )}
        </Campo>
        <div className="rounded-xl border border-border p-4">
          <p className="text-sm font-semibold">En las facturas de tu suscripción a Tentare</p>
          <label className="mt-2 flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5" checked={form.facturaMuestraNombreComercial}
              disabled={!form.razonSocial.trim()}
              onChange={e => { const v = e.target.checked; setForm(f => ({ ...f, facturaMuestraNombreComercial: v })); }} />
            Mostrar también el nombre comercial
          </label>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs" aria-label="Vista previa de la factura">
            <dt className="text-muted-foreground">Facturado a</dt><dd className="font-medium">{nombreFacturacion(enFactura) ?? '—'}</dd>
            {comercialEnFactura && <><dt className="text-muted-foreground">Nombre comercial</dt><dd>{comercialEnFactura}</dd></>}
            <dt className="text-muted-foreground">NIF</dt><dd>{form.nif.trim() || 'Falta'}</dd>
          </dl>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            {form.razonSocial.trim()
              ? 'El nombre fiscal sale siempre. Vale para las próximas facturas; las ya emitidas no cambian.'
              : 'Pon tu razón social: sin ella la factura puede salir a tu nombre comercial.'}
          </p>
          {form.razonSocial.trim() && !hayCambios && (
            <button type="button" className="mt-2 text-xs font-semibold underline" disabled={actualizando}
              onClick={() => void actualizarFactura()}>
              {actualizando ? 'Actualizando…' : 'Actualizar mis próximas facturas'}
            </button>
          )}
        </div>
      </div>
      <BarraGuardar
        seccion="cobros"
        cambios={hayCambios ? ['Datos fiscales e IVA'] : []}
        bloqueo={nifInvalido ? 'Revisa el NIF antes de guardar.' : null}
        confirmar={cambiaIva ? {
          titulo: `¿Cambiar el IVA al ${form.ivaPorDefecto} %?`,
          descripcion: `Tus facturas nuevas llevarán un ${form.ivaPorDefecto} % de IVA. Lo que cobras no cambia, y las facturas ya emitidas tampoco.`,
          textoConfirmar: 'Sí, cambiar el IVA',
        } : null}
        onGuardar={alGuardar}
        onDescartar={descartar}
      />
    </>
  );
}
