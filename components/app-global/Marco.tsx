import Link from 'next/link';
import { House, CircleUser, MessageCircle, Newspaper } from 'lucide-react';

/** Cada pantalla de la capa global: título, contenido y la barra. Los estados de carga y error, aquí. */
export function Marco({ titulo, activa, ocultarTitulo, estado, reintentar, conFoto, children }: {
  /** La pantalla empieza con una foto a sangre. */
  conFoto?: boolean;
  /** Sin título, la pantalla pone su propia cabecera. */
  titulo?: string; ocultarTitulo?: boolean; activa: 'inicio' | 'feed' | 'bandeja' | 'cuenta'; estado: 'cargando' | 'error' | 'listo'; reintentar: () => void; children?: React.ReactNode;
}) {
  const barra = [
    { id: 'inicio', href: '/app/inicio', nombre: 'Inicio', Icono: House },
    { id: 'feed', href: '/app/feed', nombre: 'Feed', Icono: Newspaper },
    { id: 'bandeja', href: '/app/bandeja', nombre: 'Bandeja de entrada', Icono: MessageCircle },
    { id: 'cuenta', href: '/app/cuenta', nombre: 'Cuenta', Icono: CircleUser },
  ];
  return (
    <main className={conFoto ? 'gl-confoto' : undefined}>
      {titulo && <h1 className={ocultarTitulo ? 'gl-oculto' : undefined}>{titulo}</h1>}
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
