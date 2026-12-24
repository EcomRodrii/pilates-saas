'use client';
// La cabecera del directorio. Al pasar el buscador grande de largo, asoma uno compacto (en escritorio).
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Menu, MapPin, Search } from 'lucide-react';
import { LogoTentare } from '@/components/marca/logo-tentare';

const CAMPO = 'h-full min-w-0 bg-transparent text-[14px] outline-none placeholder:text-[var(--w-texto-3)]';
const ENLACE = 'inline-flex min-h-11 items-center hover:underline';
const BOTON = 'inline-flex h-9 w-[115px] items-center justify-center rounded-[8px] bg-[var(--w-olive)] text-[14px] text-white hover:bg-[var(--w-olive-hondo)]';

export function CabeceraEstudios({ donde, que }: { donde?: string; que?: string }) {
  const [compacto, setCompacto] = useState(false);
  useEffect(() => {
    const buscador = document.getElementById('buscador-principal');
    if (!buscador) return;
    const vigia = new IntersectionObserver(([v]) => setCompacto(!v.isIntersecting && v.boundingClientRect.top < 56), { rootMargin: '-56px 0px 0px 0px' });
    vigia.observe(buscador);
    return () => vigia.disconnect();
  }, []);

  return (
    <header className="sticky top-0 z-30 border-b border-[#e0e0e0] bg-white">
      <div className="flex h-14 items-center gap-5 px-4 lg:px-8">
        <Link href="/" aria-label="Tentare, inicio" className="inline-flex h-11 shrink-0 items-center"><LogoTentare alto={30} /></Link>
        {compacto && (
          <form action="/estudios#resultados" role="search" aria-label="Buscar estudios" className="hidden h-10 w-[420px] items-center gap-2 rounded-[8px] border border-[#c4c4c4] px-3 focus-within:outline-2 focus-within:outline-[var(--w-olive)] lg:flex">
            <MapPin size={15} aria-hidden />
            <input key={donde} defaultValue={donde} name="donde" list="estudios-lugares" placeholder="Ciudad o provincia" aria-label="Ubicación" autoComplete="off" className={`${CAMPO} w-[140px]`} />
            <span aria-hidden className="h-full w-px bg-[#c4c4c4]" />
            <Search size={15} aria-hidden />
            <input key={que} defaultValue={que} name="que" list="estudios-que" placeholder="Disciplina o estudio" aria-label="Disciplina o estudio" autoComplete="off" className={`${CAMPO} flex-1`} />
            <button type="submit" className="sr-only focus:not-sr-only focus:shrink-0 focus:text-[13px] focus:font-semibold focus:text-[var(--w-olive)]">Buscar</button>
          </form>
        )}
        <nav aria-label="Principal" className="ml-auto hidden items-center gap-4 text-[14px] sm:flex">
          <Link href="/" className={ENLACE}>Para estudios</Link>
          <span aria-hidden className="text-[#c4c4c4]">|</span>
          <Link href="/app" className={`${ENLACE} text-[var(--w-olive)]`}>Iniciar sesión</Link>
          <Link href="/app" className={BOTON}>Crear cuenta</Link>
        </nav>
        <details className="relative ml-auto sm:hidden">
          <summary aria-label="Menú" className="flex h-11 w-11 cursor-pointer list-none items-center justify-center [&::-webkit-details-marker]:hidden"><Menu size={24} aria-hidden /></summary>
          <nav aria-label="Principal" className="absolute right-0 top-12 flex w-56 flex-col rounded-[8px] border border-[#e0e0e0] bg-white p-3 text-[15px] shadow-lg">
            <Link href="/app" className={ENLACE}>Iniciar sesión o registrarte</Link>
            <Link href="/" className={ENLACE}>Para estudios</Link>
            <Link href="/crear-estudio" className={ENLACE}>Publica tu estudio</Link>
          </nav>
        </details>
      </div>
    </header>
  );
}
