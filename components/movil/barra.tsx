'use client';

// La barra de abajo, la de la app de Shopify: un círculo para buscar, las cuatro pestañas en una píldora de cristal y otro
// círculo para el QR. Solo iconos: el nombre lo dicen los lectores de pantalla. Lo que no cabe está en el menú («Más»).

import './movil.css';
import type { CSSProperties } from 'react';
import { House, QrCode, Search } from 'lucide-react';
import Link from '@/components/manager/enlace';
import type { Pestana } from '@/components/manager/pestanas';
import { FUNDIDO } from '@/components/manager/recorrido';

const EN_BARRA = 4;

export function BarraMovil({ actual, pestanas, qr, a }: { actual: string | null | undefined; pestanas: readonly Pestana[]; qr: boolean; a: (href: string) => string }) {
  // Cobros es la que cede el sitio: sigue en el menú, con lo que se debe delante.
  const suyas = pestanas.length > EN_BARRA ? pestanas.filter((p) => p.href !== '/manager/cobros') : pestanas;
  const menu = suyas.length - 1;
  const encontrada = suyas.findIndex((p) => p.href === actual);
  const donde = encontrada < 0 ? menu : encontrada;
  return (
    <div className="mv mv-barra">
      <Link href="/manager/buscar" transitionTypes={FUNDIDO} className="mv-vidrio" aria-label="Buscar"><Search aria-hidden size={24} strokeWidth={2.1} /></Link>
      <nav className="mv-vidrio" aria-label="Secciones" data-tour="menu-principal" style={{ '--mv-cuantas': suyas.length, '--mv-donde': donde } as CSSProperties}>
        <i aria-hidden />
        {suyas.map(({ href, texto, Icono }, i) => {
          const Dibujo = i === 0 && texto === 'Hoy' ? House : Icono;
          const aqui = i === donde;
          return (
            <Link key={href} href={a(href)} transitionTypes={FUNDIDO} aria-label={texto} aria-current={href === actual ? 'page' : undefined} data-lleno={(aqui && (i === 0 || texto === 'Clientes')) || undefined}>
              <Dibujo aria-hidden size={24} strokeWidth={2.1} />
            </Link>
          );
        })}
      </nav>
      {qr && <Link href="/manager/escanear" transitionTypes={FUNDIDO} className="mv-vidrio" aria-label="Escanear QR"><QrCode aria-hidden size={24} strokeWidth={2.1} /></Link>}
    </div>
  );
}
