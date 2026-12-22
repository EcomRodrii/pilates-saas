'use client';

import { useEffect } from 'react';

// Activa el revelado al hacer scroll de toda la página con UN solo IntersectionObserver: los elementos `.fe-rv` entran
// con un fundido. Sin JS, con «reducir movimiento» o con poca batería/datos, no se añade `.fe-anim` y todo se ve tal cual
// desde el principio: el contenido nunca depende de la animación para verse.
export function ActivarRevelado() {
  useEffect(() => {
    const raiz = document.querySelector('.fe');
    if (!raiz || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const elementos = Array.from(raiz.querySelectorAll<HTMLElement>('.fe-rv'));
    // Lo que ya está en pantalla al cargar no se esconde (evita el parpadeo y no retrasa el LCP).
    const alto = window.innerHeight;
    for (const el of elementos) if (el.getBoundingClientRect().top < alto * 0.92) el.classList.add('fe-visto');
    raiz.classList.add('fe-anim');
    const io = new IntersectionObserver(
      (entradas) => {
        for (const e of entradas) {
          if (e.isIntersecting) { e.target.classList.add('fe-visto'); io.unobserve(e.target); }
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
    );
    for (const el of elementos) if (!el.classList.contains('fe-visto')) io.observe(el);
    return () => io.disconnect();
  }, []);
  return null;
}
