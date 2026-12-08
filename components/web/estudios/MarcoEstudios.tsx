import Link from 'next/link';
import { LogoTentare } from '@/components/marca/logo-tentare';

// El marco de /estudios: lo lee quien busca dónde ir a clase, así que no lleva la cabecera comercial.
export function MarcoEstudios({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-white text-neutral-900 [color-scheme:light]">
      <header className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-5">
        <Link href="/" aria-label="Tentare, inicio"><LogoTentare alto={22} /></Link>
        <Link href="/estudios" className="text-sm font-medium text-neutral-600 hover:text-neutral-900">Todos los estudios</Link>
      </header>
      <main className="mx-auto max-w-5xl px-5 pb-16">{children}</main>
      <footer className="mx-auto flex max-w-5xl flex-wrap gap-x-5 gap-y-2 border-t border-neutral-200 px-5 py-6 text-sm text-neutral-500">
        <Link href="/crear-estudio" className="hover:text-neutral-900">¿Tienes un estudio? Apúntalo gratis</Link>
        <Link href="/privacidad" className="hover:text-neutral-900">Privacidad</Link>
        <Link href="/legal" className="hover:text-neutral-900">Aviso legal</Link>
      </footer>
    </div>
  );
}
