'use client';

import { useSyncExternalStore } from 'react';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { crearContadorDePersona } from '@/lib/student/cambio-de-persona';
import { personaEnElDispositivo } from '@/lib/student/persona-dispositivo';

let contador: ReturnType<typeof crearContadorDePersona> | null = null;
const elContador = () => (contador ??= crearContadorDePersona(personaEnElDispositivo));
const oyentes = new Set<() => void>();
let escuchando = false;

function suscribir(o: () => void) {
  elContador();
  oyentes.add(o);
  if (!escuchando) {
    escuchando = true;
    supabasePortal.auth.onAuthStateChange(() => { if (elContador().revisar()) for (const f of oyentes) f(); });
  }
  return () => { oyentes.delete(o); };
}

/** Cambia cuando cambia la cuenta del dispositivo: lo cargado con otra época no se enseña y se vuelve a pedir. */
export function useEpocaDePersona(): number {
  return useSyncExternalStore(suscribir, () => elContador().epoca(), () => 0);
}
