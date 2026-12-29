import type { Metadata, Viewport } from 'next';
import { RecuperarAvisos } from '@/components/manager/recuperar-avisos';
import { ShellManager } from '@/components/manager/ShellManager';
import './manager.css';

// Tentare Manager: la app del equipo del estudio en el móvil (propietaria, gerencia, recepción e
// instructora). Vive en admin.tentare.app junto al panel, con su misma sesión (`lib/auth/admin-host.ts`).
// No se indexa: es una herramienta con sesión.
export const metadata: Metadata = {
  title: 'Tentare Manager',
  // «Añadir a pantalla de inicio» desde el móvil abre el panel, no la web pública (en iPhone, sin instalarlo no hay avisos).
  manifest: '/panel.webmanifest',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#ffffff',
};

export default function ManagerLayout({ children }: { children: React.ReactNode }) {
  return <ShellManager><RecuperarAvisos />{children}</ShellManager>;
}
