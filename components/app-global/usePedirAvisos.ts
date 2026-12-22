'use client';

import { useEffect } from 'react';
import { pedirPermisoPushNativo } from '@/lib/nativo/puente';

/** En la app, el aviso de notificaciones de iOS sale al entrar. iOS solo lo enseña una vez. */
export function usePedirAvisos(): void {
  useEffect(() => { void pedirPermisoPushNativo(); }, []);
}
