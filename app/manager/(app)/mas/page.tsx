import type { Viewport } from 'next';
import { Mas } from '@/components/manager/Mas';

// Va sobre negro: la barra del navegador también (`--shell-marco`).
export const viewport: Viewport = { themeColor: '#0a0a0a' };

export default function Pagina() {
  return <Mas />;
}
