import '@/components/web/tokens.css';
import Link from 'next/link';
import { LogoTentare } from '@/components/marca/logo-tentare';
import { BadgeAppStore } from '@/components/web/BadgeAppStore';
import { REDES_TENTARE } from '@/components/web/PieWeb';
import { LEGAL } from '@/lib/legal-info';
import { PIE_PUBLICO } from '@/lib/seo/navegacion-publica';
import { CabeceraEstudios } from './CabeceraEstudios';

const COLUMNAS = [
  { titulo: 'Más sobre Tentare', enlaces: [['Sobre Tentare', '/sobre-tentare'], ['Blog', '/recursos'], ['Academy', '/academy'], ['Seguridad', '/seguridad']] },
  { titulo: 'Tentare para estudios', enlaces: [['Visitar la página web', '/'], ['Precios', '/precios'], ['Pedir una demo', '/demo'], ['Publica tu estudio', '/crear-estudio']] },
];
const TITULO_PIE = 'pb-2 text-[22px] font-medium';
const ENLACE_PIE = 'inline-flex min-h-[29px] items-center text-[14px] text-white/85 hover:text-white hover:underline';

// El marco de /estudios: lo lee quien busca dónde ir a clase, así que no lleva la cabecera comercial.
// `portada` es la del portal (/estudios), a todo lo ancho; las fichas usan la estrecha.
export function MarcoEstudios({ children, portada = false, busqueda }: { children: React.ReactNode; portada?: boolean; busqueda?: { donde?: string; que?: string } }) {
  if (portada) {
    const legal = PIE_PUBLICO.find((c) => c.titulo === 'Legal')?.enlaces ?? [];
    return (
      <div className="min-h-screen bg-white text-[var(--w-texto)] [color-scheme:light] [font-family:var(--font-figtree),var(--w-fuente)]">
        <CabeceraEstudios {...busqueda} />
        <main>{children}</main>
        <footer className="bg-[var(--w-olive-hondo)] px-4 pb-10 pt-6 text-white [&_a:focus-visible]:outline-2 [&_a:focus-visible]:outline-white">
          <Link href="/crear-estudio" className="block w-full max-w-[358px] rounded-[8px] border border-white/30 bg-[var(--w-olive)] px-4 py-2.5 text-[13px] leading-5 hover:border-white/60">
            <b className="block text-[14px] font-semibold">¿Quieres publicar tu estudio aquí?</b>
            Créalo en Tentare: con la dirección, un instructor y clases programadas sale en esta lista.
          </Link>
          <div className="grid gap-8 pt-12 sm:grid-cols-2 lg:grid-cols-4">
            {COLUMNAS.map((c) => (
              <div key={c.titulo}>
                <p className={TITULO_PIE}>{c.titulo}</p>
                <ul>{c.enlaces.map(([nombre, href]) => <li key={href}><Link href={href} className={ENLACE_PIE}>{nombre}</Link></li>)}</ul>
              </div>
            ))}
            <div>
              <p className={TITULO_PIE}>Contacto</p>
              <ul>
                <li><a href={`mailto:${LEGAL.email}`} className={ENLACE_PIE}>{LEGAL.email}</a></li>
                {legal.map((l) => <li key={l.href}><Link href={l.href} className={ENLACE_PIE}>{l.label}</Link></li>)}
              </ul>
            </div>
            <div>
              <p className={TITULO_PIE}>Redes sociales</p>
              <div className="flex gap-4 pb-6">
                {REDES_TENTARE.map(({ href, label, Icono }) => (
                  <a key={href} href={href} target="_blank" rel="noopener noreferrer" aria-label={label} className="flex h-10 w-10 items-center justify-center rounded-[8px] bg-white/10 hover:bg-white/20"><Icono /></a>
                ))}
              </div>
              <BadgeAppStore alto={44} />
            </div>
          </div>
          <div className="flex flex-col items-center gap-3 pt-16">
            <LogoTentare formato="horizontal" tinta="negativo" alto={44} decorativo />
            <p className="text-[14px] text-white/70">2026 {LEGAL.marca}. Todos los derechos reservados.</p>
          </div>
        </footer>
      </div>
    );
  }
  return (
    <div className="min-h-screen bg-white text-neutral-900 [color-scheme:light]">
      <header className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-5">
        <Link href="/" aria-label="Tentare, inicio"><LogoTentare alto={22} /></Link>
        <Link href="/estudios" className="text-sm font-medium text-neutral-600 hover:text-neutral-900">Todos los estudios</Link>
      </header>
      <main className="mx-auto max-w-5xl px-5 pb-16">{children}</main>
      <footer className="mx-auto flex max-w-5xl flex-wrap gap-x-5 gap-y-2 border-t border-neutral-200 px-5 py-6 text-sm text-neutral-500">
        <a href="/crear-estudio" className="hover:text-neutral-900">¿Tienes un estudio? Apúntalo gratis</a>
        <Link href="/privacidad" className="hover:text-neutral-900">Privacidad</Link>
        <Link href="/legal" className="hover:text-neutral-900">Aviso legal</Link>
      </footer>
    </div>
  );
}
