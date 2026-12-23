'use client';

import { useEffect, useState } from 'react';
import { AlignLeft, Image as ImagenIcono, ListFilter, RectangleHorizontal, UserX } from 'lucide-react';
import { fetchThemePublicado, publicarThemeApi } from '@/lib/api-client';
import type { CamposPublicables } from '@/lib/theme-publicar-campos';
import { FilaInterruptor, GrupoFilas } from '@/components/configuracion/shell/fila-ajuste';

// Cómo se presenta la página de reservas: el logo en la cabecera y lo que enseña la lista de clases. Cada
// sí/no se publica solo, sin arrastrar el borrador del tema (`/api/theme/publish` con `campos`). Solo afecta a
// /reservar/[slug] (también incrustada en su web): la app de sus clientes no cambia.

type Ajustes = {
  reservarLogoHorizontal: boolean; reservarFotoAncha: boolean; reservarSinDescripcion: boolean;
  reservarSinInstructor: boolean; reservarFiltroDesplegable: boolean;
};

export function AspectoPaginaReservas({ showToast }: { showToast: (m: string) => void }) {
  const [ajustes, setAjustes] = useState<Ajustes | null>(null);
  const [fallo, setFallo] = useState(false);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    let vivo = true;
    fetchThemePublicado()
      .then(t => {
        if (!vivo) return;
        setFallo(false);
        setAjustes({
          reservarLogoHorizontal: t.reservarLogoHorizontal === true,
          reservarFotoAncha: t.reservarFotoAncha === true,
          reservarSinDescripcion: t.reservarSinDescripcion === true,
          reservarSinInstructor: t.reservarSinInstructor === true,
          reservarFiltroDesplegable: t.reservarFiltroDesplegable === true,
        });
      })
      .catch(() => { if (vivo) setFallo(true); });
    return () => { vivo = false; };
  }, [intento]);

  // «Guardado» solo con la respuesta del servidor: si falla, el interruptor vuelve a donde estaba y se dice por qué.
  async function cambiar(campo: keyof Ajustes, valor: boolean): Promise<string | null> {
    try {
      const res = await publicarThemeApi({ [campo]: valor } as CamposPublicables);
      if (!res.ok) return res.errores[0]?.mensaje ?? 'No se ha podido guardar.';
    } catch (e) {
      return e instanceof Error ? e.message : 'No se ha podido guardar.';
    }
    setAjustes(a => (a ? { ...a, [campo]: valor } : a));
    showToast('Guardado. Ya se ve así en tu página de reservas.');
    return null;
  }

  return (
    <div className="flex flex-col gap-2">
      <GrupoFilas titulo="Cómo se ve tu página de reservas">
        <FilaInterruptor id="reservas-logo-ancho" icono={RectangleHorizontal} on={ajustes?.reservarLogoHorizontal ?? null} onCambiar={v => cambiar('reservarLogoHorizontal', v)} />
        <FilaInterruptor id="reservas-foto-ancha" icono={ImagenIcono} on={ajustes?.reservarFotoAncha ?? null} onCambiar={v => cambiar('reservarFotoAncha', v)} />
        <FilaInterruptor id="reservas-sin-descripcion" icono={AlignLeft} on={ajustes?.reservarSinDescripcion ?? null} onCambiar={v => cambiar('reservarSinDescripcion', v)} />
        <FilaInterruptor id="reservas-sin-instructor" icono={UserX} on={ajustes?.reservarSinInstructor ?? null} onCambiar={v => cambiar('reservarSinInstructor', v)} />
        <FilaInterruptor id="reservas-filtro-desplegable" icono={ListFilter} on={ajustes?.reservarFiltroDesplegable ?? null} onCambiar={v => cambiar('reservarFiltroDesplegable', v)} />
      </GrupoFilas>
      {fallo && (
        <p role="alert" className="text-sm text-destructive">
          No hemos podido leer cómo está tu página.{' '}
          <button type="button" className="font-semibold underline" onClick={() => { setFallo(false); setIntento(n => n + 1); }}>Volver a intentarlo</button>
        </p>
      )}
    </div>
  );
}
