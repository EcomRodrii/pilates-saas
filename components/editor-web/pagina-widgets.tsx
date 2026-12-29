'use client';

// El constructor completo usa una sola instancia de estado dentro del marco
// común. Sus reglas de filtros, código, piezas, publicación y 409 no se duplican.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useEditorComun } from './contexto-editor';
import { usePanelNuevo, useMiWebNueva } from '@/lib/estudio/panel-nuevo-cliente';
import { TabApi } from '@/components/configuracion/tab-api';
import { useConstructorWidgets } from '@/components/widgets/usar-constructor';
import { ContenidoConstructorWidgets } from '@/components/widgets/constructor-widgets';
import { ContenidoTuWebWidgets } from '@/components/widgets/v2/tu-web-widgets';
import { usePublicarEnMiWeb } from '@/components/widgets/v2/usar-publicar-en-mi-web';
import { BarraPublicarEnMiWeb } from '@/components/widgets/v2/barra-publicar';
import { hayPendientes } from '@/lib/widgets/publicar-en-mi-web';
import { Marco, type PropsPagina } from './marco';

export function PaginaWidgets({ slug, onPagina }: PropsPagina) {
  const editor = useEditorComun();
  const contenidoRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = contenidoRef.current;
    if (!el) return;
    const medir = () => el.style.setProperty('--editor-alto-contenido', `${el.clientHeight}px`);
    medir();
    const obs = new ResizeObserver(medir); obs.observe(el);
    return () => obs.disconnect();
  }, []);
  const panelNuevo = usePanelNuevo();
  const miWebNueva = useMiWebNueva();
  const nueva = panelNuevo && miWebNueva;
  const [aviso, setAviso] = useState<{ texto: string; error: boolean } | null>(null);
  const s = useConstructorWidgets({ slug, botonPublicar: 'Guardar', showToast: (texto, o) => setAviso({ texto, error: o?.variant === 'error' }), ...(nueva ? { textos: 'v2' as const } : {}) });
  const barra = usePublicarEnMiWeb(s);
  // Copiar conserva su contrato de aplicar la pieza por id, pero comparte el
  // cerrojo y el estado de publicación de Guardar. Fuera del editor no cambia.
  const constructor = { ...s, registrarCopia: (firma: string) => s.registrarCopia(firma, barra.publicarDesdeCopia) };
  const ultimaVersion = useRef(editor.version);
  const ultimoResumen = useRef(barra.resumen);
  useEffect(() => {
    if (editor.activa !== 'widgets' || ultimaVersion.current === editor.version) return;
    ultimaVersion.current = editor.version;
    s.estiloWeb.releer();
  }, [editor.activa, editor.version, s.estiloWeb]);
  useEffect(() => {
    if (!barra.resumen || barra.resumen === ultimoResumen.current) return;
    ultimoResumen.current = barra.resumen;
    if (barra.resumen.tono === 'error') return;
    ultimaVersion.current = editor.version + 1;
    editor.publicado();
  }, [barra.resumen, editor]);
  const pendientes = hayPendientes(barra.pendientes);
  const propietaria = s.rol === 'PROPIETARIO';
  return <Marco pagina="widgets" onPagina={onPagina} verHref={`/reservar/${encodeURIComponent(slug)}`}
    guardar={{ onClick: () => { if (propietaria) barra.pedir(); }, disabled: !propietaria || !pendientes || !!barra.pendientes.bloqueo || barra.fase === 'publicando', guardando: barra.fase === 'publicando' }}
    hayCambios={pendientes || s.guardado === 'guardando' || s.guardado === 'error'} aviso={aviso} izquierda={null}>
    <div ref={contenidoRef} className="@container/config h-full w-full overflow-y-auto rounded-xl border border-border bg-background p-4">
      {nueva ? <ContenidoTuWebWidgets s={constructor} barra={barra} showToast={s.showToast} enEditor /> : <><TabApi showToast={s.showToast} renderConstructor={onVer => <ContenidoConstructorWidgets estado={constructor} onVerResultados={onVer} enEditor />} /><BarraPublicarEnMiWeb s={s} barra={barra} sinBotonPublicar /></>}
    </div>
  </Marco>;
}
