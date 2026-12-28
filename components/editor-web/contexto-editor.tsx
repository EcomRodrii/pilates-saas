'use client';

import { createContext, useContext } from 'react';
import type { PaginaEditor, SeccionApp } from '@/lib/editor-web/navegacion';

export const ContextoEditor = createContext<{
  activa: PaginaEditor;
  disponibles: readonly PaginaEditor[];
  cambiar: (pagina: PaginaEditor, seccion?: SeccionApp) => void;
  salir: () => void;
  pendiente: (pagina: PaginaEditor, valor: boolean) => void;
  version: number;
  publicado: () => void;
} | null>(null);
export function useEditorComun() {
  const c = useContext(ContextoEditor);
  if (!c) throw new Error('El marco debe montarse dentro del editor común');
  return c;
}
