'use client';

// Ajustes del banner del Inicio de la app (columna derecha del editor). Todo entra en el borrador: se ve al momento en
// la vista previa y no llega a las clientas hasta «Guardar».

import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { Segmentado } from '@/components/apariencia/segmentado';
import { subirImagenBanner } from '@/lib/portal-storage';
import { BANNER_NUEVO, DESTINOS_BANNER, MAX_BANNER, OSCURECER_MAX, OSCURECER_MIN, type BannerApp, type DestinoBanner } from '@/lib/banner-app';
import { campo } from './marco';

const etiqueta = 'block space-y-1 text-[12.5px]';

export function PanelBanner({ banner, studioId, onCambiar }: {
  banner: BannerApp | null; studioId: string | undefined;
  onCambiar: (b: BannerApp, clave?: string) => void;
}) {
  const fichero = useRef<HTMLInputElement>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState('');
  // La subida tarda: lo escrito mientras tanto no se puede pisar con la copia de antes.
  const ultimo = useRef(banner);
  useEffect(() => { ultimo.current = banner; }, [banner]);

  if (!banner) {
    return (
      <div className="space-y-3">
        <p className="text-[12.5px] text-muted-foreground">Un bloque grande en el Inicio de tu app, con tu foto, tu texto y un botón. Sin banner, el Inicio se queda como está.</p>
        <button type="button" className="h-9 w-full rounded-lg bg-foreground text-[13px] font-semibold text-background"
          onClick={() => onCambiar({ ...BANNER_NUEVO, titulo: 'Tu próxima clase te espera', boton: 'Ver clases' })}>
          Añadir banner
        </button>
      </div>
    );
  }

  const poner = (c: Partial<BannerApp>, clave?: string) => onCambiar({ ...banner, ...c }, clave);
  const texto = (k: 'antetitulo' | 'titulo' | 'boton' | 'boton2', rotulo: string, max: number) => (
    <label className={etiqueta}>{rotulo}
      <input className={campo} value={banner[k]} maxLength={max} onChange={(e) => poner({ [k]: e.target.value }, `banner-${k}`)} />
    </label>
  );
  const destino = (k: 'destino' | 'destino2', rotulo: string) => (
    <label className={etiqueta}>{rotulo}
      <select className={campo} value={banner[k]} onChange={(e) => poner({ [k]: e.target.value as DestinoBanner })}>
        {DESTINOS_BANNER.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
      </select>
    </label>
  );

  async function subir(file: File | undefined) {
    if (!file || !studioId) return;
    setSubiendo(true); setError('');
    const res = await subirImagenBanner(studioId, file);
    setSubiendo(false);
    if ('error' in res) { setError(res.error); return; }
    if (ultimo.current) onCambiar({ ...ultimo.current, imagenUrl: res.url });
  }

  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" checked={banner.activo} onChange={(e) => poner({ activo: e.target.checked })} />
        Mostrar el banner en Inicio
      </label>

      <input ref={fichero} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Imagen del banner"
        onChange={(e) => { void subir(e.target.files?.[0]); e.target.value = ''; }} />
      {banner.imagenUrl ? (
        <div className="space-y-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={banner.imagenUrl} alt="" className="h-28 w-full rounded-lg object-cover" />
          <div className="flex gap-2">
            <button type="button" disabled={subiendo} onClick={() => fichero.current?.click()} className="h-8 flex-1 rounded-lg border border-border text-[12.5px]">{subiendo ? 'Subiendo…' : 'Cambiar imagen'}</button>
            <button type="button" onClick={() => poner({ imagenUrl: null })} className="grid size-8 place-items-center rounded-lg border border-border" aria-label="Quitar la imagen"><Trash2 size={15} aria-hidden /></button>
          </div>
          <label className={etiqueta}>Oscurecer la imagen: {banner.oscurecer} %
            <input type="range" className="w-full" min={OSCURECER_MIN} max={OSCURECER_MAX} step={5} value={banner.oscurecer}
              onChange={(e) => poner({ oscurecer: Number(e.target.value) }, 'banner-oscurecer')} />
          </label>
        </div>
      ) : (
        <button type="button" disabled={subiendo} onClick={() => fichero.current?.click()}
          className="flex h-24 w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border text-[12.5px]">
          <ImagePlus size={18} aria-hidden />{subiendo ? 'Subiendo…' : 'Subir una imagen'}
        </button>
      )}
      {error && <p role="alert" className="text-[12.5px] text-destructive">{error}</p>}

      {texto('antetitulo', 'Antetítulo', MAX_BANNER.antetitulo)}
      {texto('titulo', 'Título del banner', MAX_BANNER.titulo)}
      <p className="text-[12.5px]">Tamaño del título</p>
      <Segmentado etiqueta="Tamaño del título" valor={banner.tamano} opciones={[{ valor: 'normal', texto: 'Normal' }, { valor: 'grande', texto: 'Grande' }]} onChange={(tamano) => poner({ tamano })} />
      <label className={etiqueta}>Texto
        <textarea className={campo} rows={3} value={banner.texto} maxLength={MAX_BANNER.texto} onChange={(e) => poner({ texto: e.target.value }, 'banner-texto')} />
      </label>
      {texto('boton', 'Texto del botón', MAX_BANNER.boton)}
      {banner.boton.trim() && destino('destino', 'El botón lleva a')}
      {texto('boton2', 'Segundo botón (opcional)', MAX_BANNER.boton)}
      {banner.boton2.trim() && destino('destino2', 'El segundo botón lleva a')}
      <p className="text-[12.5px]">Alineación</p>
      <Segmentado etiqueta="Alineación del banner" valor={banner.alineacion} opciones={[{ valor: 'izquierda', texto: 'Izquierda' }, { valor: 'centro', texto: 'Centro' }]} onChange={(alineacion) => poner({ alineacion })} />
      <p className="text-[12.5px]">Altura</p>
      <Segmentado etiqueta="Altura del banner" valor={banner.altura} opciones={[{ valor: 'baja', texto: 'Baja' }, { valor: 'media', texto: 'Media' }, { valor: 'alta', texto: 'Alta' }]} onChange={(altura) => poner({ altura })} />
    </div>
  );
}
