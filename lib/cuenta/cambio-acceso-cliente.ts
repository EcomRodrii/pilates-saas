'use client';

// Las llamadas de las pantallas de cambio de email y contraseña (app/api/app/cuenta/*).
import { useEffect, useState } from 'react';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { SEGUNDOS_ENTRE_ENVIOS } from '@/lib/cuenta/cambio-acceso-reglas';

export type Respuesta<T> = ({ ok: true } & T) | { ok: false; error: string; campo?: string; espera?: number };

async function llamar<T>(ruta: string, cuerpo: unknown): Promise<Respuesta<T>> {
  try {
    const res = await fetch(`/api/app/cuenta/${ruta}`, {
      method: 'POST', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) },
      body: JSON.stringify(cuerpo),
    });
    const datos = await res.json().catch(() => ({})) as Record<string, unknown>;
    if (res.ok) return { ok: true, ...(datos as T) };
    if (typeof datos.espera === 'number') return { ok: false, error: `Espera ${datos.espera} s para pedir otro.`, espera: datos.espera };
    return { ok: false, error: typeof datos.error === 'string' ? datos.error : 'Algo ha fallado. Inténtalo de nuevo.', campo: datos.campo as string | undefined };
  } catch {
    return { ok: false, error: 'Sin conexión. Inténtalo de nuevo.' };
  }
}

export const pedirCodigo = (cuerpo: { proposito: 'contrasena' } | { proposito: 'email'; email: string }) =>
  llamar<{ a: string[] }>('codigo', cuerpo);
export const cambiarContrasena = (codigo: string, contrasena: string) => llamar<object>('contrasena', { codigo, contrasena });
export const comprobarEmailActual = (codigo: string) => llamar<object>('email', { codigo });
export const cambiarEmail = (codigo: string, codigoNuevo: string) => llamar<{ email: string }>('email', { codigo, codigoNuevo });

/** La cuenta atrás para «Reenviar código»: `reiniciar()` al enviar, o con los segundos que diga el servidor. */
export function useEspera() {
  const [espera, setEspera] = useState(0);
  useEffect(() => {
    if (espera <= 0) return;
    const t = setTimeout(() => setEspera((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [espera]);
  return { espera, reiniciar: (s: number = SEGUNDOS_ENTRE_ENVIOS) => setEspera(s) };
}
