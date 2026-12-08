import Link from 'next/link';
import { Compass, House, UserRound } from 'lucide-react';

/** Cada pantalla de la capa global: título, contenido y la barra. Los estados de carga y error, aquí. */
export function Marco({ titulo, activa, estado, reintentar, conFoto, children }: {
  /** La pantalla empieza con una foto a sangre. */
  conFoto?: boolean;
  /** Sin título, la pantalla pone su propia cabecera. */
  titulo?: string; activa: 'inicio' | 'buscar' | 'cuenta'; estado: 'cargando' | 'error' | 'listo'; reintentar: () => void; children?: React.ReactNode;
}) {
  const barra = [
    { id: 'inicio', href: '/app/inicio', nombre: 'Inicio', Icono: House },
    { id: 'buscar', href: '/app/buscar', nombre: 'Buscar', Icono: Compass },
    { id: 'cuenta', href: '/app/cuenta', nombre: 'Cuenta', Icono: UserRound },
  ];
  return (
    <main className={conFoto ? 'gl-confoto' : undefined}>
      {titulo && <h1>{titulo}</h1>}
      {estado === 'cargando' && <p className="gl-nota" role="status">Un momento…</p>}
      {estado === 'error' && (
        <div role="alert" className="gl-nota">
          No hemos podido cargarlo. Revisa la conexión.
          <button type="button" className="gl-enlace" onClick={reintentar}>Reintentar</button>
        </div>
      )}
      {estado === 'listo' && children}
      <nav className="gl-barra" aria-label="Principal">
        {barra.map(({ id, href, nombre, Icono }) => (
          <Link key={id} href={href} aria-current={id === activa ? 'page' : undefined}>
            <Icono size={22} strokeWidth={1.6} aria-hidden />
            <span>{nombre}</span>
          </Link>
        ))}
      </nav>
    </main>
  );
}
