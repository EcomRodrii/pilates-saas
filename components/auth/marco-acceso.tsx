import { LogoTentare } from '@/components/marca/logo-tentare';
import './marco-acceso.css';
import './fondo-acceso.css';

// Marco de las pantallas de invitación y de acceso, con el diseño del panel y de Tentare Manager.
// `.panel-app[data-shell-nuevo]` da las variables `--pn-*` y remapea las de Tailwind, así que los
// formularios de dentro (código, contraseña…) se ven iguales sin tocar nada de la autenticación.
export function MarcoAcceso({ children }: { children: React.ReactNode }) {
  return (
    <div className="panel-app marco-acceso" data-shell-nuevo="">
      <main className="marco-acceso-pantalla">
        <LogoTentare alto={28} />
        {children}
      </main>
    </div>
  );
}
