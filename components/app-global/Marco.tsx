import Link from 'next/link';
import './barra.css';
import { ChevronLeft, House, CircleUser, MessageCircle, Search, StretchHorizontal } from 'lucide-react';

/** Cada pantalla de la capa global: título, contenido y la barra. Los estados de carga y error, aquí. */
export function Marco({ titulo, activa, ocultarTitulo, volver, estado, reintentar, conFoto, children }: {
  /** Pantalla de segundo nivel: botón redondo para volver y título centrado, como en la referencia. */
  volver?: string;
  /** La pantalla empieza con una foto a sangre. */
  conFoto?: boolean;
  /** Sin título, la pantalla pone su propia cabecera. */
  titulo?: string; ocultarTitulo?: boolean; activa: 'inicio' | 'feed' | 'bandeja' | 'cuenta' | 'buscar'; estado: 'cargando' | 'error' | 'listo'; reintentar: () => void; children?: React.ReactNode;
}) {
  return (
    <main className={conFoto ? 'gl-confoto' : undefined} data-pantalla={activa} data-sub={volver ? '' : undefined}>
      {volver && titulo ? (
        <header className="gl-cab">
          <Link href={volver} aria-label="Volver"><ChevronLeft size={22} aria-hidden /></Link>
          <h1>{titulo}</h1>
        </header>
      ) : titulo && <h1 className={ocultarTitulo ? 'gl-oculto' : undefined}>{titulo}</h1>}
      {estado === 'cargando' && <div className="gl-esqueleto" role="status" aria-label="Cargando"><i /><i /><i /><i /></div>}
      {estado === 'error' && (
        <div role="alert" className="gl-nota">
          No hemos podido cargarlo. Revisa la conexión.
          <button type="button" className="gl-enlace" onClick={reintentar}>Reintentar</button>
        </div>
      )}
      {estado === 'listo' && children}
      <BarraGlobal activa={activa} />
    </main>
  );
}

/** La cuenta de Tentare, abajo: buscar, las tres pestañas y la cuenta. Solo iconos; el nombre queda para lectores. */
export function BarraGlobal({ activa }: { activa: 'inicio' | 'feed' | 'bandeja' | 'cuenta' | 'buscar' }) {
  const enlace = (id: string, href: string, nombre: string, Icono: typeof House) => (
    <Link key={id} href={href} aria-current={id === activa ? 'page' : undefined}>
      <Icono size={24} strokeWidth={1.7} aria-hidden />
      <span>{nombre}</span>
    </Link>
  );
  return (
    <nav className="gl-barra" aria-label="Principal">
      {enlace('buscar', '/app/buscar', 'Buscar', Search)}
      <div>
        {enlace('inicio', '/app/inicio', 'Inicio', House)}
        {enlace('feed', '/app/feed', 'Feed', StretchHorizontal)}
        {enlace('bandeja', '/app/bandeja', 'Bandeja de entrada', MessageCircle)}
      </div>
      {enlace('cuenta', '/app/cuenta', 'Cuenta', CircleUser)}
    </nav>
  );
}
