import Link from 'next/link';
import { LogoTentare } from '@/components/marca/logo-tentare';
import { LogoEdicion } from '@/components/editions/logo-edicion';
import { ALTA } from '@/components/landing/enlaces';
import { LOGO_ARCHIVO, RUTA_ARCHIVO } from '@/lib/editions/registro';

/** La cabecera de Tentare Editions: la marca, el archivo y la única llamada a la acción. Va encima de la portada. */
export function CabeceraEditions({ sobreOscuro = true, conArchivo = true }: { sobreOscuro?: boolean; conArchivo?: boolean }) {
  return (
    <header className="fe-cab" style={{ '--fe-cab-color': sobreOscuro ? 'var(--fe-crema)' : 'var(--fe-tinta)' } as React.CSSProperties}>
      <Link href="/" className="fe-cab-marca" aria-label="Tentare, ir a la página principal">
        {/* Sobre claro, el logo del archivo (el símbolo en negro, con volumen); sobre oscuro no se vería: el de siempre. */}
        {sobreOscuro
          ? <LogoTentare formato="horizontal" tinta="blanco" decorativo />
          : <><LogoEdicion src={LOGO_ARCHIVO} className="fe-cab-simbolo" /><LogoTentare formato="palabra" tinta="tinta" decorativo className="fe-cab-palabra" /></>}
        <span className="fe-mono">Editions</span>
      </Link>
      <nav className="fe-cab-acciones" aria-label="Tentare Editions">
        {conArchivo && <Link href={RUTA_ARCHIVO} className="fe-cab-enlace fe-cab-enlace--secundario">Todas las ediciones</Link>}
        <Link
          href={ALTA}
          className="fe-boton"
          style={sobreOscuro ? undefined : ({ '--fe-boton-fondo': 'var(--fe-tinta)', '--fe-boton-texto': 'var(--fe-crema)' } as React.CSSProperties)}
        >
          Crea tu estudio
        </Link>
      </nav>
    </header>
  );
}
