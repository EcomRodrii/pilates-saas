'use client';

// Aviso de que a una factura completa le falta el domicilio, antes de emitir, y salida para completarlo. Nunca
// bloquea el cobro: lo que espera es la factura (lib/facturas/receptor.ts). Quien no ve datos privados no tiene
// `nif` en sus clientes, así que no le sale nada.

import Link from 'next/link';
import { useState } from 'react';
import { useStudio } from '@/lib/studio-context';
import { useRol } from '@/lib/permisos';
import { puedeMoverDinero } from '@/lib/permisos-reglas';
import { emiteFacturas } from '@/lib/factura-automatica';
import { faltaDomicilioReceptor } from '@/lib/facturas/receptor';

const CAJA = 'rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[12.5px] leading-snug text-foreground';
const BOTON = 'rounded-lg border border-border bg-background px-3 py-1.5 font-semibold disabled:opacity-50';

export function AvisoDatosFactura({ socioId, reciboIds, className }: {
  socioId?: string | null;
  reciboIds?: readonly string[];
  className?: string;
}) {
  const { studio, socios, recibos } = useStudio();
  if (!emiteFacturas(studio?.modoFacturacion)) return null;
  const ids = new Set(reciboIds ? recibos.filter(r => reciboIds.includes(r.id)).map(r => r.socioId) : [socioId]);
  const faltan = socios.filter(s => ids.has(s.id) && faltaDomicilioReceptor(s));
  if (faltan.length === 0) return null;
  return (
    <p role="status" className={`${CAJA} ${className ?? ''}`}>
      {faltan.length === 1
        ? `${faltan[0].nombre} tiene NIF y le falta la dirección. El cobro se registra igual; si lleva factura, quedará pendiente hasta que la completes. `
        : `${faltan.length} clientes con NIF no tienen dirección. Los cobros se registran igual; sus facturas quedarán pendientes hasta que la completes. `}
      {faltan.length === 1 && <Link href={`/clientas/${faltan[0].id}`} className="font-semibold underline">Completar sus datos</Link>}
    </p>
  );
}

/** En la ficha: qué falta y, una vez completado, emitir a mano lo que quedó pendiente. */
export function FacturasPendientesFicha({ socioId, onCompletar }: { socioId: string; onCompletar?: () => void }) {
  const { studio, socios, recibos, facturas, reintentarSelladoFactura } = useStudio();
  const rol = useRol();
  const [emitiendo, setEmitiendo] = useState(false);
  const [resultado, setResultado] = useState<string | null>(null);
  const socio = socios.find(s => s.id === socioId);
  if (!socio || !emiteFacturas(studio?.modoFacturacion)) return null;
  const falta = faltaDomicilioReceptor(socio);
  const conFactura = new Set(facturas.map(f => f.reciboId));
  const pendientes = recibos.filter(r => r.socioId === socioId && r.estado === 'COBRADO' && r.facturaPendienteSellar && !conFactura.has(r.id));
  if (!falta && pendientes.length === 0 && !resultado) return null;

  async function emitir() {
    setEmitiendo(true);
    let hechas = 0;
    let error: string | null = null;
    // Una a una: cada factura reserva su número.
    for (const r of pendientes) {
      const res = await reintentarSelladoFactura(r.id);
      if (res.ok) hechas++;
      else error = res.error;
    }
    setResultado(error ? `Hechas: ${hechas}. ${error}` : `Hechas: ${hechas}.`);
    setEmitiendo(false);
  }

  const cuantas = pendientes.length === 1 ? '1 factura pendiente' : `${pendientes.length} facturas pendientes`;
  return (
    <div role="status" className={`${CAJA} space-y-2`}>
      {falta && <p>Falta la dirección para sus facturas completas.{pendientes.length > 0 && ` Hay ${cuantas}.`}</p>}
      {!falta && pendientes.length > 0 && <p>Hay {cuantas}.</p>}
      {!falta && pendientes.length > 0 && puedeMoverDinero(rol) && (
        <button type="button" onClick={() => void emitir()} disabled={emitiendo}
          className={BOTON}>
          {emitiendo ? 'Haciendo…' : pendientes.length === 1 ? 'Hacer la factura' : 'Hacer las facturas'}
        </button>
      )}
      {falta && onCompletar && (
        <button type="button" onClick={onCompletar} className={BOTON}>Completar sus datos</button>
      )}
      {resultado && <p>{resultado}</p>}
    </div>
  );
}
