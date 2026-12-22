'use client';

// Las dependencias reales de `sesion-portal.ts`: el cliente del portal, uno auxiliar, y la conexión del navegador.

import { crearClienteAuxiliarPortal, supabasePortal } from '@/lib/db/supabase-portal';
import { leerCredencial, recuperarCredencial, type DepsRecuperar } from '@/lib/student/sesion-portal';
import type { Credenciales } from '@/lib/student/previsualizar-con-sesion';

function esperarRed(ms: number): Promise<boolean> {
  return new Promise((resolver) => {
    const fin = (v: boolean) => { clearTimeout(t); window.removeEventListener('online', alVolver); resolver(v); };
    const alVolver = () => fin(true);
    const t = setTimeout(() => fin(false), ms);
    window.addEventListener('online', alVolver);
  });
}

const deps: DepsRecuperar = {
  auth: supabasePortal.auth,
  auxiliar: () => crearClienteAuxiliarPortal(),
  enLinea: () => navigator.onLine !== false,
  esperarRed,
};

export const credencialesPortal: Credenciales = {
  leer: () => leerCredencial(supabasePortal.auth),
  recuperar: (o) => recuperarCredencial(deps, o),
};
