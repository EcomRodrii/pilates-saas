'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import { MarcoRaiz } from './marco';
import { ContextoEditor } from './contexto-editor';
import { useAvisoAlSalir } from './aviso-al-salir';
import { hrefEditor, paginaDe, seccionDe, origenDe, retornoEditor, type PaginaEditor, type SeccionApp, estadoSinNext } from '@/lib/editor-web/navegacion';

const PaginaApp = dynamic(() => import('./pagina-app').then(m => m.PaginaApp));
const PaginaWidgets = dynamic(() => import('./pagina-widgets').then(m => m.PaginaWidgets));
const PaginaBioEditor = dynamic(() => import('./pagina-bio').then(m => m.PaginaBioEditor));
const PaginaReservas = dynamic(() => import('./pagina-reservas').then(m => m.PaginaReservas));

export function EditorWeb({ slug, disponibles = ['app', 'widgets', 'reservas'] }: { slug: string; disponibles?: readonly PaginaEditor[] }) {
  const params = useSearchParams();
  const router = useRouter();
  const solicitada = paginaDe(params.get('pagina'));
  const pagina = disponibles.includes(solicitada) ? solicitada : 'app';
  const origen = origenDe(params.get('volver'), pagina);
  const filaDeRetorno = useRef(pagina === 'app' && params.get('seccion') === 'inicio' ? 'contenido-de-tu-app' : 'widgets');
  useEffect(() => () => {
    if (window.location.pathname !== '/configuracion') return;
    // La sección se descarga aparte: devuelve el foco cuando su fila exista.
    let intentos = 0;
    const timer = window.setInterval(() => {
      if (window.location.pathname !== '/configuracion') { window.clearInterval(timer); return; }
      const selector = origen === 'web' ? `#fila-herramienta-${filaDeRetorno.current}, [data-paso="widgets"] a` : '[data-paso="inicio"] a, #fila-herramienta-contenido-de-tu-app';
      const fila = document.querySelector<HTMLElement>(selector);
      if (fila) { fila.scrollIntoView({ block: 'center' }); fila.focus({ preventScroll: true }); }
      if (fila || ++intentos >= 100) window.clearInterval(timer);
    }, 50);
  }, [origen]);
  const seccionApp = useRef(seccionDe(params.get('seccion')));
  useEffect(() => { if (pagina === 'app') seccionApp.current = seccionDe(params.get('seccion')); }, [pagina, params]);
  const [version, setVersion] = useState(0);
  const [visitadas, setVisitadas] = useState<PaginaEditor[]>([pagina]);
  const [pendientes, setPendientes] = useState<Partial<Record<PaginaEditor, boolean>>>({});
  const marcarPendiente = useCallback((modo: PaginaEditor, valor: boolean) => {
    setPendientes(p => p[modo] === valor ? p : { ...p, [modo]: valor });
  }, []);
  const puedeSalir = useAvisoAlSalir(Object.values(pendientes).some(Boolean));
  const cambiar = (modo: PaginaEditor, seccion?: SeccionApp) => {
    if (!disponibles.includes(modo)) return;
    // Navegación nativa integrada con Next: conserva los árboles y borradores ya abiertos.
    if (modo === pagina && !seccion) return;
    window.history.pushState(estadoSinNext(window.history.state), '', hrefEditor(modo, modo === 'app' ? seccion ?? seccionApp.current : undefined, origen));
  };
  useEffect(() => {
    // Incluye también los modos alcanzados con atrás/adelante del navegador.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVisitadas(v => v.includes(pagina) ? v : [...v, pagina]);
  }, [pagina]);
  const modos = visitadas.includes(pagina) ? visitadas : [...visitadas, pagina];
  return <ContextoEditor.Provider value={{ activa: pagina, disponibles, cambiar,
    salir: () => { if (puedeSalir()) router.push(retornoEditor(origen)); }, pendiente: marcarPendiente,
    version, publicado: () => setVersion(v => v + 1) }}>
    <MarcoRaiz>{modos.filter(m => disponibles.includes(m)).map(m => {
      const Pagina = m === 'widgets' ? PaginaWidgets : m === 'bio' ? PaginaBioEditor : m === 'app' ? PaginaApp : PaginaReservas;
      return <Pagina key={m} slug={slug} onPagina={cambiar} />;
    })}</MarcoRaiz>
  </ContextoEditor.Provider>;
}
