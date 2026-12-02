'use client';

import { useId, useRef, useState } from 'react';
import { useStudio } from '@/lib/studio-context';
import { usePermisos } from '@/lib/permisos';
import { Interruptor } from '@/components/ui/interruptor';

// Qué secciones fijas enseña el Inicio de la app de sus clientes (1-dic-2026: un estudio pidió
// quitar «Tu progreso esta semana» y la tarjeta de valorar la clase, que iban sin ajuste).
//
// De serie las dos SALEN. El interruptor solo se mueve con lo que CONTESTA el servidor (nada
// optimista): `updateStudio` actualiza el estudio del contexto al confirmarse, y de ahí se lee.
//
// «Pedir valoración» solo toca lo de DENTRO de la app. El correo y el aviso del móvil son suyos
// (Configuración → Cómo me comunico), y se dice aquí para que nadie crea que con esto basta.

const FILAS = [
  {
    campo: 'appMuestraProgreso' as const,
    titulo: 'Tu progreso esta semana',
    frase: 'El anillo con las clases que ha hecho y su mínimo de la semana, en su Inicio.',
  },
  {
    campo: 'appPideValoracion' as const,
    titulo: 'Pedir valorar la última clase',
    frase: 'La pregunta «¿Qué tal la clase?» en su Inicio y en su reserva. El correo y el aviso del móvil se ajustan en «Cómo me comunico».',
  },
];

export function SeccionesDelInicio() {
  const { studio, updateStudio, dataLoaded } = useStudio();
  const { rol } = usePermisos();
  const base = useId();
  const enVuelo = useRef(false);
  const [guardando, setGuardando] = useState<string | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);

  // La misma puerta que el resto de ajustes del estudio: los escribe la propietaria.
  if (rol !== 'PROPIETARIO' || !dataLoaded || !studio) return null;

  async function cambiar(campo: typeof FILAS[number]['campo'], valor: boolean) {
    if (enVuelo.current) return;
    enVuelo.current = true;
    setGuardando(campo);
    setFallo(null);
    try {
      const res = await updateStudio({ [campo]: valor });
      if (!res.ok) setFallo(res.error);
    } catch {
      setFallo('No hemos podido hablar con el servidor.');
    } finally {
      enVuelo.current = false;
      setGuardando(null);
    }
  }

  return (
    <section aria-labelledby={`${base}-t`} data-testid="secciones-del-inicio" className="mb-6 rounded-2xl border border-border bg-card">
      <div className="px-5 pt-4">
        <h3 id={`${base}-t`} className="text-[14px] font-semibold text-foreground">Qué sale en su Inicio</h3>
        <p className="mt-0.5 text-[12.5px] text-muted-foreground">De serie salen las dos. Apaga las que no quieras que vean tus clientes.</p>
      </div>
      <ul className="divide-y divide-border">
        {FILAS.map(f => (
          <li key={f.campo} className="flex items-center gap-4 px-5 py-4">
            <span className="min-w-0 flex-1">
              <span id={`${base}-${f.campo}`} className="block text-[14px] font-medium text-foreground">{f.titulo}</span>
              <span id={`${base}-${f.campo}-d`} className="mt-0.5 block text-[12.5px] text-muted-foreground">{f.frase}</span>
            </span>
            <Interruptor
              on={studio[f.campo] !== false}
              onChange={v => void cambiar(f.campo, v)}
              labelledBy={`${base}-${f.campo}`}
              describedBy={`${base}-${f.campo}-d`}
              ocupado={guardando === f.campo}
              disabled={guardando !== null && guardando !== f.campo}
            />
          </li>
        ))}
      </ul>
      {fallo && <p role="alert" className="px-5 pb-4 text-[13px] font-medium text-destructive">{fallo}</p>}
    </section>
  );
}
