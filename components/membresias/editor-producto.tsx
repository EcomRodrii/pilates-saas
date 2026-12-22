'use client';

// Crear y editar un producto de la caja, a página entera. Los campos, lo que valida y lo que entrega a `onSave` son
// los del modal que había en app/(dashboard)/productos/page.tsx.

import { useEffect, useId, useRef, useState } from 'react';
import { Boxes, Image as ImageIcon, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Interruptor } from '@/components/ui/interruptor';
import type { ProductoPOS } from '@/lib/types';
import { FOTO_PRODUCTO_TIPOS as FOTO_TIPOS, FOTO_PRODUCTO_MAX_BYTES as FOTO_MAX_BYTES } from '@/lib/portal-storage';
import { cn } from '@/lib/utils';
import { Bloque, Lateral, PaginaEdicion, botonSecundario, campoPn } from '@/components/membresias/polaris';

export type PosFormData = {
  nombre: string; precio: string; categoria: ProductoPOS['categoria']; activo: boolean;
  descripcion: string; sku: string; codigoBarras: string;
  // Texto vacío = "no controla stock" (null en BD). Es DISTINTO de "0", que
  // significa agotado: un servicio con 0 no podría venderse nunca.
  stock: string; stockMinimo: string;
  // Texto vacío = hereda el IVA del estudio.
  ivaPct: string;
};

const etiquetaCls = 'mb-1.5 block text-[13px] font-medium text-foreground';

export function EditorProducto({ initial, onSave, onClose, onDelete, onMoverStock }: {
  initial?: ProductoPOS;
  /** `foto` es el fichero recién elegido; `null` = quitar la que hubiera.
   *  Devuelve el error del servidor (se enseña dentro) o `null` si se guardó. */
  onSave: (d: PosFormData, foto: File | null | undefined) => Promise<string | null>;
  onClose: () => void;
  onDelete?: () => void;
  /** Solo al EDITAR: abre el libro de existencias. Al crear no hay qué mover. */
  onMoverStock?: () => void;
}) {
  const [confirmarBorrado, setConfirmarBorrado] = useState(false);
  const uid = useId();
  const [inicial] = useState<PosFormData>(() => ({
    nombre: initial?.nombre ?? '',
    precio: initial?.precio?.toString() ?? '',
    categoria: initial?.categoria ?? 'PRODUCTO',
    activo: initial?.activo ?? true,
    descripcion: initial?.descripcion ?? '',
    sku: initial?.sku ?? '',
    codigoBarras: initial?.codigoBarras ?? '',
    stock: initial?.stock == null ? '' : String(initial.stock),
    stockMinimo: initial?.stockMinimo ? String(initial.stockMinimo) : '',
    ivaPct: initial?.ivaPct == null ? '' : String(initial.ivaPct),
  }));
  const [form, setForm] = useState<PosFormData>(inicial);
  const set = (k: keyof PosFormData, v: string | boolean) => setForm(f => ({ ...f, [k]: v }));
  const valid = Boolean(form.nombre.trim() && form.precio && Number(form.precio) >= 0);
  const [guardando, setGuardando] = useState(false);
  const [errorGuardar, setErrorGuardar] = useState<string | null>(null);
  const enVuelo = useRef(false);

  // `undefined` = no se ha tocado la foto; `null` = quitarla; File = subir esa.
  const [foto, setFoto] = useState<File | null | undefined>(undefined);
  const [fotoError, setFotoError] = useState<string | null>(null);
  // El preview de un fichero recién elegido es un object URL; se revoca al
  // cambiarlo o al cerrar, porque si no el navegador lo retiene hasta recargar.
  const [previewLocal, setPreviewLocal] = useState<string | null>(null);
  useEffect(() => () => { if (previewLocal) URL.revokeObjectURL(previewLocal); }, [previewLocal]);
  const fotoActual = foto === null ? null : (previewLocal ?? initial?.imagenUrl ?? null);
  const sucio = foto !== undefined || (Object.keys(inicial) as (keyof PosFormData)[]).some(k => form[k] !== inicial[k]);
  // Las existencias de una ficha abierta las mueve el libro, no este formulario.
  const stockVisible = initial ? (initial.stock == null ? '' : String(initial.stock)) : form.stock;
  const controlaStock = stockVisible.trim() !== '';

  async function guardar() {
    if (!valid || enVuelo.current) return;
    enVuelo.current = true;
    setGuardando(true);
    setErrorGuardar(null);
    try {
      const error = await onSave(form, foto);
      if (error) setErrorGuardar(error);
    } catch {
      setErrorGuardar('No hemos podido hablar con el servidor. Inténtalo de nuevo.');
    } finally {
      enVuelo.current = false;
      setGuardando(false);
    }
  }

  function elegirFoto(file: File | undefined) {
    if (!file) return;
    if (!FOTO_TIPOS.includes(file.type)) { setFotoError('Formato no admitido. Usa PNG, JPG o WEBP.'); return; }
    if (file.size > FOTO_MAX_BYTES) { setFotoError('La foto no puede superar 5 MB.'); return; }
    setFotoError(null);
    setPreviewLocal(prev => { if (prev) URL.revokeObjectURL(prev); return URL.createObjectURL(file); });
    setFoto(file);
  }

  function quitarFoto() {
    setPreviewLocal(prev => { if (prev) URL.revokeObjectURL(prev); return null; });
    setFoto(null);
    setFotoError(null);
  }

  const titulo = initial ? 'Editar producto' : 'Nuevo producto';

  return (
    <PaginaEdicion
      etiqueta={titulo}
      seccion="Productos de la caja"
      miga={initial ? initial.nombre : titulo}
      sucio={sucio}
      guardando={guardando}
      puedeGuardar={valid}
      textoGuardar={initial ? 'Guardar cambios' : 'Crear producto'}
      onGuardar={() => void guardar()}
      onSalir={onClose}
      pie={errorGuardar && <p role="alert" className="mx-auto max-w-[951px] text-[13px] font-medium text-destructive">No se ha guardado: {errorGuardar}</p>}
      lateral={<>
        <Lateral titulo="Estado">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px] font-medium text-foreground">Producto activo</span>
            <Interruptor on={form.activo} onChange={v => set('activo', v)} ariaLabel="Producto activo" />
          </div>
        </Lateral>
        <Lateral titulo="Organización">
          <label htmlFor={`${uid}-3`} className={etiquetaCls}>Categoría</label>
          <select id={`${uid}-3`} value={form.categoria} onChange={e => set('categoria', e.target.value)} className={campoPn}>
            <option value="SESION">Sesión</option>
            <option value="PACK">Pack</option>
            <option value="PRODUCTO">Producto</option>
            <option value="OTRO">Otro</option>
          </select>
        </Lateral>
        {initial && onDelete && (
          <button type="button" onClick={() => setConfirmarBorrado(true)} title="Eliminar producto" className={cn(botonSecundario, 'text-destructive')}>
            <Trash2 size={14} aria-hidden /> Eliminar producto
          </button>
        )}
      </>}
    >
      <h1 className="text-[20px] font-semibold text-foreground">{titulo}</h1>
      <ConfirmDialog
        open={confirmarBorrado} onOpenChange={setConfirmarBorrado}
        titulo={`¿Eliminar «${initial?.nombre ?? ''}»?`} descripcion="Deja de estar en la caja. No se puede deshacer."
        textoConfirmar="Eliminar" textoCancelar="Cancelar" destructivo
        onConfirm={() => onDelete?.()}
      />

      {/* La foto la ve la socia en la app y el mostrador en la caja. Sin ella, la caja pinta la inicial. */}
      <div>
        <div className="flex min-h-[120px] flex-col items-center justify-center gap-2 rounded-[var(--pn-radio-tarjeta,1rem)] border border-dashed border-border bg-card p-4">
          {fotoActual
            // eslint-disable-next-line @next/next/no-img-element -- foto subida por el estudio, no un asset conocido en build
            ? <img src={fotoActual} alt="" className="size-20 rounded-[var(--pn-radio-control,0.75rem)] object-cover" />
            : <ImageIcon size={20} aria-hidden className="text-muted-foreground" />}
          <div className="flex flex-wrap justify-center gap-2">
            <label className={cn(botonSecundario, 'cursor-pointer')}>
              {fotoActual ? 'Cambiar' : 'Subir foto'}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={e => elegirFoto(e.target.files?.[0])} />
            </label>
            {fotoActual && <button type="button" onClick={quitarFoto} className={botonSecundario}>Quitar</button>}
          </div>
        </div>
        <p className={cn('mt-1.5 text-[12px]', fotoError ? 'text-destructive' : 'text-muted-foreground')}>
          {fotoError ?? 'PNG, JPG o WEBP, hasta 5 MB. En la caja se ve cuadrada.'}
        </p>
      </div>

      <div>
        <label htmlFor={`${uid}-1`} className={etiquetaCls}>Nombre *</label>
        <input id={`${uid}-1`} value={form.nombre} onChange={e => set('nombre', e.target.value)} className={campoPn} placeholder="Ej. Calcetines antideslizantes" />
      </div>
      <div>
        <label htmlFor={`${uid}-desc`} className={etiquetaCls}>Descripción</label>
        <input id={`${uid}-desc`} value={form.descripcion} onChange={e => set('descripcion', e.target.value)} className={campoPn} placeholder="Se ve bajo el nombre en la caja" />
      </div>

      <Bloque titulo="Precio" pie="El precio es CON IVA incluido. Deja el IVA vacío para usar el del estudio.">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={`${uid}-2`} className={etiquetaCls}>Precio (€) *</label>
            <input id={`${uid}-2`} value={form.precio} onChange={e => set('precio', e.target.value)} type="number" min="0" step="0.01" className={campoPn} placeholder="0.00" />
          </div>
          <div>
            <label htmlFor={`${uid}-iva`} className={etiquetaCls}>IVA (%)</label>
            <input id={`${uid}-iva`} value={form.ivaPct} onChange={e => set('ivaPct', e.target.value.replace(/[^0-9.,]/g, ''))} inputMode="decimal" className={campoPn} placeholder="Del estudio" />
          </div>
        </div>
      </Bloque>

      {/* VACÍO = sin control de existencias (una clase, un servicio). No es lo mismo que 0, que es «agotado». */}
      <Bloque titulo="Inventario">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={`${uid}-stock`} className={etiquetaCls}>Existencias</label>
            {/* ⚠️ Al EDITAR no se teclea: se mueve en el libro. Al CREAR es el saldo de apertura. */}
            <input id={`${uid}-stock`} value={stockVisible} onChange={e => set('stock', e.target.value.replace(/[^0-9]/g, ''))}
              inputMode="numeric" readOnly={Boolean(initial)} className={cn(campoPn, 'read-only:bg-muted read-only:text-muted-foreground')} placeholder="Sin control" />
          </div>
          <div>
            <label htmlFor={`${uid}-min`} className={etiquetaCls}>Avisar por debajo de</label>
            <input id={`${uid}-min`} value={form.stockMinimo} onChange={e => set('stockMinimo', e.target.value.replace(/[^0-9]/g, ''))}
              inputMode="numeric" disabled={!controlaStock} className={cn(campoPn, 'disabled:opacity-40')} placeholder="0" />
          </div>
        </div>
        <p className="text-[12px] text-muted-foreground">
          {!initial
            ? (controlaStock
                ? 'Es el saldo de apertura. A partir de ahí, cada movimiento queda apuntado.'
                : 'Vacío = sin control de existencias. Pon 0 solo si quieres marcarlo como agotado.')
            : (controlaStock
                ? 'La caja descuenta cada venta y no deja vender por debajo de 0.'
                : 'Este artículo no lleva control de existencias.')}
        </p>
        {initial && controlaStock && onMoverStock && (
          <button type="button" onClick={onMoverStock} className={botonSecundario}>
            <Boxes size={14} aria-hidden /> Entradas, mermas y recuento
          </button>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={`${uid}-sku`} className={etiquetaCls}>Referencia</label>
            <input id={`${uid}-sku`} value={form.sku} onChange={e => set('sku', e.target.value)} className={campoPn} placeholder="SKU" />
          </div>
          <div>
            <label htmlFor={`${uid}-ean`} className={etiquetaCls}>Cód. barras</label>
            <input id={`${uid}-ean`} value={form.codigoBarras} onChange={e => set('codigoBarras', e.target.value.replace(/[^0-9A-Za-z-]/g, ''))} className={campoPn} placeholder="Opcional" />
          </div>
        </div>
        <p className="text-[12px] text-muted-foreground">El código de barras se puede escanear en la caja desde el buscador.</p>
      </Bloque>
    </PaginaEdicion>
  );
}
