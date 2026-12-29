'use client';

// Ya hay un pago de esta clase con ese correo y esta pantalla no sabe demostrar que es suyo (`pago-empezado`): si lo es, el
// código que le llega lo demuestra y puede seguir aquí. No entra en su cuenta: el servidor da un billete de diez minutos que
// solo vale para esta clase y este correo (lib/billing/codigo-pago-clase.ts).
//
// El servidor contesta lo mismo haya o no un pago al que mandárselo, así que aquí no se afirma que el correo haya salido.

import { useCallback, useRef } from 'react';
import { captchaGastado } from '@/lib/auth/captcha-usado';
import { ConfirmarCorreoCuota, type Envio } from '@/components/reserva/confirmar-correo-cuota';
import { enVistaPreviaDelPanel, ESCRITURA_EN_VISTA_PREVIA } from '@/lib/reservar/vista-previa-sin-escrituras';
import type { ResultadoCodigo } from '@/lib/student/codigo-del-correo';

const SIN_CONEXION = 'No hemos podido conectar. Revisa tu conexión e inténtalo de nuevo.';

async function mandar(ruta: string, cuerpo: Record<string, unknown>): Promise<{ reto?: string; billete?: string; error?: string; codigo?: string }> {
  if (enVistaPreviaDelPanel()) return { error: ESCRITURA_EN_VISTA_PREVIA };
  try {
    const res = await fetch(ruta, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
    return (await res.json().catch(() => null)) ?? {};
  } catch {
    return { error: SIN_CONEXION };
  }
}

export function ConfirmarPagoEmpezado({ studioId, sesionId, correo, radio, onConfirmado }: {
  studioId: string; sesionId: string;
  /** Con el que está pagando. Al cambiarlo, quien la pinta la monta de nuevo (`key`). */
  correo: string;
  radio: number | string;
  onConfirmado: (billete: string) => void;
}) {
  // El del último código pedido: es el único que vale con él.
  const reto = useRef<string | null>(null);
  const billete = useRef<string | null>(null);

  async function enviar(_: string, captcha?: string): Promise<Envio> {
    const r = await mandar('/api/public/pago-clase/codigo', { studioId, sesionId, correo, captcha });
    if (captcha) captchaGastado();
    if (!r.reto) return { error: r.error ?? SIN_CONEXION };
    reto.current = r.reto;
    return { ok: true };
  }

  const comprobar = useCallback(async (codigo: string): Promise<ResultadoCodigo> => {
    const r = await mandar('/api/public/pago-clase/codigo/verificar', { studioId, sesionId, correo, reto: reto.current, codigo });
    if (!r.billete) return { error: r.error ?? SIN_CONEXION, errorCode: r.codigo };
    billete.current = r.billete;
    return { ok: true };
  }, [studioId, sesionId, correo]);

  return (
    <ConfirmarCorreoCuota
      correoInicial={correo}
      radio={radio}
      enviar={enviar}
      deUnPago={{
        pedir: `¿Es tuyo y no puedes terminarlo donde lo empezaste? Te mandamos un código a ${correo} y sigues aquí.`,
        escribir: `Si ese pago es tuyo, te llegará un código de 6 cifras a ${correo}. Escríbelo aquí.`,
        comprobar,
      }}
      onConfirmado={() => { if (billete.current) onConfirmado(billete.current); }}
    />
  );
}
