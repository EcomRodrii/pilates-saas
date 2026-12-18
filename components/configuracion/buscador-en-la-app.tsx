'use client';

import { useEffect, useState } from 'react';
import { useStudio } from '@/lib/studio-context';
import { pasosMiWeb } from '@/lib/configuracion/mi-web-pasos';
import { leerPaginaPublica } from '@/lib/pagina-publica-cliente';
import { PerfilEnTentare, faltaDelEstudio } from '@/components/configuracion/perfil-en-tentare';
import { Interruptor } from '@/components/ui/interruptor';
import { cn } from '@/lib/utils';

// «Salir en el buscador de la app» es de la APP de los clientes, así que vive en «Mi app» y no en «Mi web»
// (MI_WEB_NUEVA). Se guarda como siempre (un solo sí/no para la app y el directorio web). Quien viene de fuera llega con
// `?ver=buscador` y no con `#network`: ese ancla es de una tarjeta de «Mi web» y el shell abriría aquella sección. El estado dice si de verdad sale, no solo si está encendido.
export function BuscadorEnLaApp({ showToast }: { showToast: (m: string) => void }) {
  const { studio, dataLoaded, updateStudio, instructores, sesiones } = useStudio();
  const [ahora] = useState(() => new Date().toISOString());
  const [pagina, setPagina] = useState<{ oculta: boolean; tieneClave: boolean } | null>(null);
  const [pedido, setPedido] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    void leerPaginaPublica().then(p => { if (vivo && p) setPagina({ oculta: p.oculta, tieneClave: p.tieneClave }); });
    return () => { vivo = false; };
  }, []);

  const listo = dataLoaded && !!studio;
  // Quien llega desde un enlace antiguo (`#network`) aterriza en su bloque, que se pinta después de cargar.
  useEffect(() => {
    if (listo && new URLSearchParams(window.location.search).get('ver') === 'buscador') document.getElementById('buscador-en-la-app')?.scrollIntoView({ block: 'center' });
  }, [listo]);

  const paso = pasosMiWeb({
    direccion: null, descripcion: false, widgets: null, pagina,
    network: studio ? studio.visibleEnApp : null,
    faltaParaSalir: studio ? faltaDelEstudio(studio, instructores, sesiones, ahora) : [],
  }).find(p => p.id === 'network')!;

  async function cambiar(v: boolean) {
    if (pedido !== null || !listo) return;
    setPedido(v);
    setError(null);
    try {
      const res = await updateStudio({ visibleEnApp: v, visibleEnNetwork: v });
      if (!res.ok) setError(res.error);
      else showToast(v ? 'Tu estudio ya está en el buscador de Tentare' : 'Tu estudio ya no está en el buscador de Tentare');
    } catch {
      setError('No hemos podido hablar con el servidor');
    } finally {
      setPedido(null);
    }
  }

  return (<>
    <section id="buscador-en-la-app" data-testid="buscador-en-la-app" aria-labelledby="buscador-en-la-app-titulo" className="mt-6 flex scroll-mt-32 flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 max-w-xl">
        <h3 id="buscador-en-la-app-titulo" className="text-[15px] font-semibold text-foreground">{paso.titulo}</h3>
        <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground text-pretty">{paso.porque} {paso.nota}</p>
        <p className={cn('mt-2 text-[13px] font-medium', paso.tono === 'hecho' ? 'text-success' : paso.tono === 'falta' ? 'text-warning' : 'text-muted-foreground')}>{paso.estado}</p>
        {error && <p role="alert" className="mt-1 text-[13px] font-medium text-destructive">No se ha guardado: {error.replace(/\.$/, '')}.</p>}
      </div>
      <Interruptor
        on={pedido ?? studio?.visibleEnApp ?? false}
        onChange={v => { void cambiar(v); }}
        ariaLabel="Salir en el buscador de la app"
        disabled={!listo}
        ocupado={pedido !== null}
      />
    </section>
    {/* La ficha va con su interruptor: es lo que ve quien encuentra el estudio en la app. */}
    {listo && pagina && <PerfilEnTentare paginaOculta={pagina.oculta} showToast={showToast} />}
  </>);
}
