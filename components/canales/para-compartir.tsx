'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Check, Code2, Copy, Link2 } from 'lucide-react';
import { useOrigen } from '@/components/configuracion/tab-estudio-enlaces';
import { useInterruptor } from '@/lib/estudio/interruptores-cliente';
import { leerPaginaPublica } from '@/lib/pagina-publica-cliente';
import type { EstadoPaginaPublica } from '@/lib/configuracion/pagina-publica';
import { codigoDeEstudio } from '@/lib/app-nativa/codigo-estudio';
import { cn, copiarAlPortapapeles } from '@/lib/utils';

// Lo primero de «Mi app» y «Mi web» (Configuración): qué se envía, a quién, y copiarlo en un toque.
// Antes el enlace, el código y el widget estaban en tres sitios distintos y nada decía cuál mandar.
const BotonQr = dynamic(() => import('@/components/configuracion/dialogo-qr').then((m) => m.BotonQr), { ssr: false });

const claseBoton = 'zona-tactil inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-[13px] font-medium text-foreground transition-[transform,background-color] duration-150 hover:bg-muted active:scale-[0.97] tactil:min-h-11';

function Copiar({ texto, que }: { texto: string; que: string }) {
  const [estado, setEstado] = useState<'listo' | 'copiado' | 'fallo'>('listo');
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (temporizador.current) clearTimeout(temporizador.current); }, []);
  async function copiar() {
    // «Copiado» solo si el portapapeles lo aceptó de verdad.
    setEstado((await copiarAlPortapapeles(texto)) ? 'copiado' : 'fallo');
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => setEstado('listo'), 2500);
  }
  return (
    <>
      <button type="button" onClick={() => void copiar()} aria-label={`Copiar ${que}`} className={cn(claseBoton, estado === 'copiado' && 'border-transparent !bg-foreground !text-background')}>
        {estado === 'copiado'
          ? <Check size={14} aria-hidden="true" className="motion-safe:animate-in motion-safe:zoom-in-50" />
          : <Copy size={14} aria-hidden="true" />}
        {estado === 'copiado' ? 'Copiado' : 'Copiar'}
      </button>
      {/* «Copiado» también se anuncia: el `aria-label` del botón no cambia. */}
      <span role="status" className={estado === 'fallo' ? 'text-[12px] text-muted-foreground' : 'sr-only'}>
        {estado === 'fallo' ? 'No se ha podido copiar: selecciona el texto y cópialo a mano.' : estado === 'copiado' ? `Copiado ${que}` : ''}
      </span>
    </>
  );
}

function Fila({ titulo, paraQue, valor, children, testid }: { titulo: string; paraQue: string; valor?: string; children: React.ReactNode; testid: string }) {
  return (
    <div className="flex flex-col gap-2 px-4 py-3.5 md:flex-row md:items-center md:gap-4" data-testid={testid}>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold text-foreground">{titulo}</p>
        <p className="text-[12.5px] leading-relaxed text-muted-foreground">{paraQue}</p>
        {valor && <p className="mt-1 break-all font-mono text-[12.5px] text-foreground">{valor}</p>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function ParaCompartir({ canal, slug, studioId, estudio }: { canal: 'app' | 'web'; slug: string; studioId: string; estudio: string }) {
  const origen = useOrigen();
  const bio = useInterruptor('bio', studioId);
  // Con la página oculta estos enlaces no hacen lo que dicen: se avisa. Sin respuesta, no se dice nada.
  const [pagina, setPagina] = useState<EstadoPaginaPublica | null>(null);
  useEffect(() => {
    let vivo = true;
    void leerPaginaPublica().then((p) => { if (vivo) setPagina(p); });
    return () => { vivo = false; };
  }, [studioId]);
  if (!origen) return null;
  const url = `${origen}/${canal === 'app' ? 'portal' : 'reservar'}/${encodeURIComponent(slug)}`;
  const visible = url.replace(/^https?:\/\/(www\.)?/, '');
  const codigo = codigoDeEstudio(studioId);
  return (
    <section aria-label="Para compartir" className="divide-y divide-border rounded-2xl border border-border bg-card motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1">
      {pagina?.oculta && (
        <p className="px-4 py-3 text-[12.5px] font-medium leading-relaxed text-foreground" data-testid="compartir-oculta">
          Tu página está oculta: {pagina.tieneClave ? 'quien abra estos enlaces tendrá que escribir tu clave' : 'quien abra estos enlaces solo verá un aviso'}.
          {canal === 'app' && ' El código del estudio tampoco funciona mientras tanto.'}{' '}
          <Link href="/configuracion?tab=web#pagina-publica" className="underline underline-offset-2">Cambiarlo</Link>
        </p>
      )}
      {canal === 'app' ? (
        <>
          <Fila testid="compartir-app" titulo="Enlace para tus clientes" paraQue="Envíalo por WhatsApp a quien ya viene a tu estudio: entra en su cuenta y reserva." valor={visible}>
            <Copiar texto={url} que="el enlace de la app" />
            <BotonQr destino="app" url={url} slug={slug} estudio={estudio} nombreEnlace="App de tus clientes" claseBoton={claseBoton} />
          </Fila>
          {/* El código solo sirve con la app Tentare encendida para todos: antes no hay dónde escribirlo. */}
          {process.env.NEXT_PUBLIC_APP_CAPA_GLOBAL === 'on' && (
            <Fila testid="compartir-codigo" titulo="Código de tu estudio" paraQue="Para quien ya tiene la app Tentare: lo escribe y entra en tu estudio." valor={codigo}>
              <Copiar texto={codigo} que="el código del estudio" />
            </Fila>
          )}
        </>
      ) : (
        <>
          <Fila testid="compartir-reservas" titulo="Enlace de reservas" paraQue="Para Instagram, Google o a quien aún no te conoce: ve tu horario y reserva sin instalar nada." valor={visible}>
            <Copiar texto={url} que="el enlace de reservas" />
            <BotonQr destino="reservas" url={url} slug={slug} estudio={estudio} nombreEnlace="Página de reservas" claseBoton={claseBoton} />
          </Fila>
          <Fila testid="compartir-widget" titulo="Ponlo en tu propia web" paraQue="Copia el código y pégalo en WordPress, Wix, Squarespace u otra web. Ahí mismo cambias cómo se ve.">
            <Link href="/configuracion/editor-web?pagina=widgets&volver=web" className={claseBoton}>
              <Code2 size={14} aria-hidden="true" />
              Elegir widget y copiar
            </Link>
          </Fila>
          {bio && (
            <Fila testid="compartir-bio" titulo="Tu página de enlaces (bio)" paraQue="Un solo enlace para tu perfil de Instagram, con tus reservas y lo que quieras poner.">
              <Link href="/configuracion/editor-web?pagina=bio&volver=web" className={claseBoton}>
                <Link2 size={14} aria-hidden="true" />
                Abrir mi bio
              </Link>
            </Fila>
          )}
        </>
      )}
    </section>
  );
}
