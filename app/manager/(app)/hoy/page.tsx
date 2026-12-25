import type { Viewport } from 'next';
import { Hoy } from '@/components/manager/Hoy';

// Va sobre negro: la barra del navegador también (`--shell-marco`).
export const viewport: Viewport = { themeColor: '#0a0a0a' };

export default function Pagina() {
  return <Hoy />;
}
