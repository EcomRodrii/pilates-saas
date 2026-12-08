'use client';

import { useState } from 'react';
import { useStudio } from '@/lib/studio-context';
import { cn } from '@/lib/utils';
import { inputCls } from '@/components/configuracion/estilos';
import { Interruptor } from '@/components/ui/interruptor';
import { CampoImagen } from '@/components/ui/campo-imagen';
import { Button } from '@/components/ui/button';
import { subirImagenBienvenida, eliminarImagenBienvenida } from '@/lib/portal-storage';
import { imagenDeEstudio } from '@/lib/imagenes-por-defecto';
import { faltaParaSalir, fraseFalta } from '@/lib/descubrir/modelo';
import { mejorasDeFicha } from '@/lib/descubrir/ficha-google';

// Cómo sale el estudio en «Descubrir», el buscador de la app Tentare (7-dic-2026): salir o no,
// la foto de portada y la presentación. La portada y la presentación son LOS MISMOS campos que
// usan su app y su página de reservas: se dice en pantalla. Todo se guarda al servidor antes de
// decir que está hecho.

export function PerfilEnTentare({ paginaOculta, showToast }: { paginaOculta: boolean; showToast: (m: string) => void }) {
  const { studio, updateStudio, instructores, sesiones } = useStudio();
  const [ahora] = useState(() => new Date().toISOString());
  const [borrador, setBorrador] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<'visible' | 'portada' | 'texto' | null>(null);
  const [error, setError] = useState('');
  if (!studio) return null;

  const texto = borrador ?? studio.descripcion ?? '';
  const falta = faltaParaSalir({
    direccion: studio.direccion,
    conEquipo: instructores.some((i) => i.activo),
    conClases: sesiones.some((s) => !s.cancelada && s.inicio > ahora),
  });
  const mejoras = mejorasDeFicha({ descripcion: studio.descripcion, foto: studio.imagenBienvenidaUrl, telefono: studio.telefono });
  const sale = !paginaOculta && studio.visibleEnApp && falta.length === 0;
  const cambiado = texto.trim() !== (studio.descripcion ?? '').trim();

  async function guardar(que: 'visible' | 'portada' | 'texto', cambios: Parameters<typeof updateStudio>[0], hecho: string) {
    setOcupado(que); setError('');
    const res = await updateStudio(cambios);
    setOcupado(null);
    if (!res.ok) { setError(res.error); return false; }
    showToast(hecho);
    return true;
  }

  return (
    <section id="perfil-en-tentare" aria-labelledby="perfil-en-tentare-titulo" className="mt-8 rounded-2xl border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="perfil-en-tentare-titulo" className="text-[15px] font-semibold text-foreground">Tu perfil en la app Tentare</h2>
          <p id="perfil-en-tentare-detalle" className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
            Quien abre la app sin estudio puede encontrarte, ver tus horarios y reservar.
          </p>
        </div>
        <Interruptor
          on={studio.visibleEnApp}
          ocupado={ocupado === 'visible'}
          ariaLabel="Salir en la app Tentare"
          describedBy="perfil-en-tentare-detalle"
          onChange={(v) => void guardar('visible', { visibleEnApp: v }, v ? 'Tu estudio ya sale en la app Tentare' : 'Tu estudio ya no sale en la app Tentare')}
        />
      </div>

      <p className="mt-3 text-[13px] text-foreground" role="status">
        {paginaOculta ? 'Ahora no sales: tu página pública está oculta.'
          : studio.visibleEnApp && falta.length > 0 ? `Aún no sales. ${fraseFalta(falta)}`
          : studio.visibleEnApp ? <>Ahora sales. <a className="underline" href={`/app/descubrir/${studio.slug}`} target="_blank" rel="noreferrer">Ver cómo se ve</a></>
          : 'Ahora no sales.'}
      </p>

      {sale && (
        <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
          También tienes una <a className="underline" href={`/estudios/${studio.slug}`} target="_blank" rel="noreferrer">ficha pública para Google y las IAs</a>.
          {mejoras.length > 0 && ` Mejórala con ${mejoras.join(', ').replace(/, ([^,]*)$/, ' y $1')}.`}
        </p>
      )}

      <div className="mt-5">
        <p className="mb-2 text-[13px] font-medium text-foreground">Portada</p>
        <CampoImagen
          etiqueta="portada"
          valor={studio.imagenBienvenidaUrl}
          respaldo={imagenDeEstudio('portada', null, studio.slug)}
          onSubir={(file) => subirImagenBienvenida(studio.id, file)}
          onCambiar={async (url) => {
            if (url === null) await eliminarImagenBienvenida(studio.id);
            await guardar('portada', { imagenBienvenidaUrl: url }, url ? 'Portada cambiada' : 'Portada quitada');
          }}
          ocupado={ocupado === 'portada'}
          clasePreview="w-40 h-24"
          textoSubir="Subir portada"
          textoCambiar="Cambiar portada"
          ayuda={<p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">Es la misma portada de tu app. Mejor horizontal, de tu sala y sin texto encima.</p>}
        />
      </div>

      <div className="mt-5">
        <label htmlFor="perfil-en-tentare-texto" className="mb-2 block text-[13px] font-medium text-foreground">Presentación</label>
        <textarea
          id="perfil-en-tentare-texto"
          className={cn(inputCls, 'min-h-[96px] resize-y')}
          value={texto}
          maxLength={400}
          onChange={(e) => setBorrador(e.target.value)}
        />
        <p className="mt-1.5 text-xs text-muted-foreground">También sale en tu página de reservas.</p>
        {cambiado && (
          <Button
            className="mt-3"
            disabled={ocupado === 'texto'}
            onClick={async () => {
              if (await guardar('texto', { descripcion: texto.trim() || null }, 'Presentación guardada')) setBorrador(null);
            }}
          >
            Guardar presentación
          </Button>
        )}
      </div>

      <p className="mt-5 text-[13px] text-muted-foreground">
        El logo y el color se cambian en <a className="underline" href="/configuracion/apariencia">la apariencia de tu app</a>.
      </p>
      {error && <p role="alert" className="mt-3 text-[13px] text-destructive">{error}</p>}
    </section>
  );
}
