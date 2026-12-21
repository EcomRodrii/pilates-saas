'use client';

import { useEffect, useRef, useState } from 'react';
import { LogoTentare } from '@/components/marca/logo-tentare';

export interface CapituloBarra { id: string; numero: string; nombre: string; tono: string }

// La barra de capítulos fija: aparece al dejar atrás la portada, marca el capítulo en el que estás con su color y llena
// una línea con lo que llevas leído de cada uno. Un solo listener de scroll, pasado por requestAnimationFrame, que
// escribe variables CSS sin re-renderizar; React solo se entera cuando cambia el capítulo activo.
// En móvil se reduce a un botón con el capítulo actual que abre el índice completo.
export function BarraCapitulos({ capitulos, idPortada }: { capitulos: CapituloBarra[]; idPortada: string }) {
  const barra = useRef<HTMLElement>(null);
  const items = useRef<(HTMLAnchorElement | null)[]>([]);
  const botonMovil = useRef<HTMLButtonElement>(null);
  const [activo, setActivo] = useState(-1);
  const [visible, setVisible] = useState(false);
  const [abierta, setAbierta] = useState(false);

  useEffect(() => {
    const secciones = capitulos.map((c) => document.getElementById(c.id));
    const portada = document.getElementById(idPortada);
    let raf = 0;
    let ultimoActivo = -2;
    let ultimoVisible: boolean | null = null;
    const medir = () => {
      raf = 0;
      const alto = barra.current?.offsetHeight ?? 56;
      const finPortada = portada ? portada.getBoundingClientRect().bottom : 0;
      const ver = finPortada < alto;
      if (ver !== ultimoVisible) { ultimoVisible = ver; setVisible(ver); }
      let actual = -1;
      let leido = 0;
      secciones.forEach((s, i) => {
        if (!s) return;
        const r = s.getBoundingClientRect();
        const avance = Math.min(1, Math.max(0, (alto - r.top) / r.height));
        items.current[i]?.style.setProperty('--avance', avance.toFixed(3));
        if (r.top <= alto + 2 && r.bottom > alto + 2) actual = i;
        leido += avance;
      });
      barra.current?.style.setProperty('--total', (leido / secciones.length).toFixed(3));
      if (actual !== ultimoActivo) { ultimoActivo = actual; setActivo(actual); }
    };
    const pedir = () => { if (!raf) raf = requestAnimationFrame(medir); };
    medir();
    window.addEventListener('scroll', pedir, { passive: true });
    window.addEventListener('resize', pedir);
    return () => { window.removeEventListener('scroll', pedir); window.removeEventListener('resize', pedir); cancelAnimationFrame(raf); };
  }, [capitulos, idPortada]);

  useEffect(() => {
    if (!abierta) return;
    const html = document.documentElement;
    const antes = html.style.overflow;
    html.style.overflow = 'hidden';
    const hoja = document.getElementById('fe-hoja-capitulos');
    hoja?.querySelector<HTMLElement>('a[aria-current="true"], a')?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAbierta(false);
      if (e.key === 'Tab' && hoja) {
        const f = Array.from(hoja.querySelectorAll<HTMLElement>('a, button'));
        const i = f.indexOf(document.activeElement as HTMLElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1]?.focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0]?.focus(); }
      }
    };
    const boton = botonMovil.current;
    document.addEventListener('keydown', tecla);
    return () => { html.style.overflow = antes; document.removeEventListener('keydown', tecla); boton?.focus(); };
  }, [abierta]);

  const actual = activo >= 0 ? capitulos[activo] : null;

  return (
    <>
      <nav ref={barra} className="fe-barra" data-visible={visible} aria-label="Capítulos" inert={!visible || undefined}>
        <a href={`#${idPortada}`} className="fe-barra-marca" aria-label="Volver al principio">
          <LogoTentare formato="isotipo" tinta="tinta" decorativo />
        </a>
        <div className="fe-barra-lista">
          {capitulos.map((c, i) => (
            <a
              key={c.id}
              ref={(el) => { items.current[i] = el; }}
              href={`#${c.id}`}
              className="fe-barra-item"
              data-tono={c.tono}
              aria-current={i === activo ? 'true' : undefined}
              title={c.nombre}
            >
              <span className="fe-mono">{c.numero}</span>
              <span>{c.nombre}</span>
              <i aria-hidden="true" />
            </a>
          ))}
        </div>
        <button
          ref={botonMovil}
          type="button"
          className="fe-barra-movil"
          data-tono={actual?.tono}
          aria-haspopup="dialog"
          aria-expanded={abierta}
          onClick={() => setAbierta(true)}
        >
          <strong>{actual ? <><span className="fe-mono">{actual.numero}</span>&ensp;{actual.nombre}</> : 'Capítulos'}</strong>
          <span className="fe-mono" aria-hidden="true">Índice</span>
        </button>
        <span className="fe-barra-progreso" aria-hidden="true" />
      </nav>

      {abierta && (
        <div id="fe-hoja-capitulos" className="fe-hoja" role="dialog" aria-modal="true" aria-label="Índice de capítulos">
          <div className="fe-hoja-cab">
            <span className="fe-mono">Bienvenido a 2027 · Capítulos</span>
            <button type="button" className="fe-hoja-cerrar" onClick={() => setAbierta(false)} aria-label="Cerrar el índice">×</button>
          </div>
          {capitulos.map((c, i) => (
            <a key={c.id} href={`#${c.id}`} aria-current={i === activo ? 'true' : undefined} onClick={() => setAbierta(false)}>
              <span className="fe-mono">{c.numero}</span>
              <strong>{c.nombre}</strong>
            </a>
          ))}
        </div>
      )}
    </>
  );
}
