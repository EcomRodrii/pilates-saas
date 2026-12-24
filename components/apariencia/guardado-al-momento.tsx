'use client';

// Lo de «Tu app» que se guarda al momento, sin esperar a publicar: la portada y
// el titular de la entrada. Lo usan «Apariencia de tu app» y el editor.

import { useEffect, useState } from 'react';
import { useStudio } from '@/lib/studio-context';
import { CampoImagen } from '@/components/ui/campo-imagen';
import { btnSecondary, inputCls } from '@/components/configuracion/estilos';
import { subirImagenBienvenida, eliminarImagenBienvenida } from '@/lib/portal-storage';
import { imagenDeEstudio } from '@/lib/imagenes-por-defecto';
import { TITULO_ACCESO_POR_DEFECTO } from '@/lib/student/titulo-acceso';
import type { EncuadrePortada } from '@/lib/student/apariencia';
import { cn } from '@/lib/utils';
import { Segmentado } from './segmentado';

export function TituloEntrada({ onEditar, onGuardado, onPendiente }: {
  onEditar: () => void;
  /** `true` mientras hay un titular escrito y sin guardar. */
  onPendiente?: (pendiente: boolean) => void;
  onGuardado: (r: { ok: true } | { ok: false; error: string }) => void;
}) {
  const { studio, updateStudio } = useStudio();
  const [titulo, setTitulo] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const pendiente = titulo !== null && titulo !== (studio?.tituloAcceso ?? '');
  useEffect(() => { onPendiente?.(pendiente); }, [pendiente, onPendiente]);
  if (!studio) return null;
  return (
    <div className="flex flex-col gap-3">
      <label htmlFor="titulo-acceso" className="text-[13px] font-medium text-foreground">
        Titular de la entrada
      </label>
      <textarea
        id="titulo-acceso"
        rows={3}
        maxLength={120}
        value={titulo ?? studio.tituloAcceso ?? ''}
        placeholder={TITULO_ACCESO_POR_DEFECTO}
        onChange={e => { onEditar(); setTitulo(e.target.value); }}
        className={cn(inputCls, 'min-h-24 resize-y leading-relaxed')}
      />
      <p className="text-[12px] leading-relaxed text-muted-foreground">
        Una frase corta, en tres renglones como mucho: cada salto de línea se respeta. Si lo dejas vacío,
        se lee «{TITULO_ACCESO_POR_DEFECTO.replace(/\n/g, ' ')}».
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={btnSecondary}
          disabled={guardando || !pendiente}
          onClick={async () => {
            if (titulo === null) return;
            setGuardando(true);
            const res = await updateStudio({ tituloAcceso: titulo.trim() || null });
            setGuardando(false);
            if (res.ok) setTitulo(null);
            onGuardado(res.ok ? { ok: true } : { ok: false, error: res.error });
          }}
        >
          {guardando ? 'Guardando…' : 'Guardar el titular'}
        </button>
        <span className="text-[12px] text-muted-foreground">Se guarda al momento, sin esperar a «Publicar».</span>
      </div>
    </div>
  );
}

export function PortadaApp({ encuadre, onEncuadre, onAviso, onCambiada, nota }: {
  encuadre?: EncuadrePortada;
  /** El encuadre va en el borrador: se publica con el resto del estilo. Solo lo usa la app. */
  onEncuadre?: (v: EncuadrePortada) => void;
  /** Sustituye a la ayuda de la app cuando la portada se cambia desde otro sitio. */
  nota?: string;
  onAviso: (a: { tipo: 'ok' | 'error'; texto: string }) => void;
  onCambiada: () => void;
}) {
  const { studio, updateStudio } = useStudio();
  const [subiendo, setSubiendo] = useState(false);
  if (!studio) return null;

  async function subirPortada(file: File) {
    setSubiendo(true);
    const r = await subirImagenBienvenida(studio!.id, file);
    setSubiendo(false);
    return r;
  }

  async function cambiarPortada(url: string | null) {
    setSubiendo(true);
    if (url === null) await eliminarImagenBienvenida(studio!.id);
    const res = await updateStudio({ imagenBienvenidaUrl: url });
    setSubiendo(false);
    onAviso(res.ok // toast-no-es-error: el aviso lleva `tipo` y el error se pinta como alert en rojo
      ? { tipo: 'ok', texto: url ? 'Portada cambiada. Ya la ven tus clientes.' : 'Portada quitada: vuelve la foto por defecto.' }
      : { tipo: 'error', texto: res.error });
    if (res.ok) onCambiada();
  }

  return (
    <div>
      <p className="mb-2 text-[13px] font-medium text-foreground">Portada</p>
      <CampoImagen
        etiqueta="portada"
        valor={studio.imagenBienvenidaUrl}
        respaldo={imagenDeEstudio('portada', null, studio.slug)}
        onSubir={subirPortada}
        onCambiar={cambiarPortada}
        ocupado={subiendo}
        clasePreview="w-40 h-24"
        textoSubir="Subir portada"
        textoCambiar="Cambiar portada"
        ayuda={
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
            {nota ?? 'La primera imagen que ven al abrir la app y al entrar. Horizontal, de tu sala o de una clase; mejor sin texto encima.'}
          </p>
        }
      />
      {onEncuadre && <div className="mt-4 flex flex-col gap-2">
        <p className="text-[13px] font-medium text-foreground">Qué parte de la foto se ve</p>
        <Segmentado
          etiqueta="Encuadre de la portada"
          valor={encuadre ?? 'auto'}
          opciones={[
            { valor: 'auto', texto: 'Automático' },
            { valor: 'arriba', texto: 'Arriba' },
            { valor: 'centro', texto: 'Centro' },
            { valor: 'abajo', texto: 'Abajo' },
          ]}
          onChange={v => onEncuadre(v === 'auto' ? null : v)}
        />
      </div>}
    </div>
  );
}
