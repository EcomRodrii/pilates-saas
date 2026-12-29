'use client';

import { useState } from 'react';
import type { ModoTokens } from '@/lib/portal-modo';
import { radius } from '@/lib/reservar-publico-tokens';

export interface TextosLegales { politicaPrivacidad: string; terminosServicio: string }

/**
 * «He leído y acepto…», con los dos documentos del estudio para leerlos ahí mismo.
 *
 * La marca quien va a comprar ANTES de que exista el cobro: `/api/public/checkout-embebido` y `/api/stripe/checkout`
 * exigen `aceptaCondiciones` y sellan la versión vigente en ese momento, así que pedirla después, junto a la tarjeta,
 * llega tarde. Nace SIN marcar (quien la monta guarda el valor): una casilla premarcada no es una aceptación.
 *
 * Compartida por la tienda de la app y el widget. `var(--portal-*)`: los dos las definen.
 */
export function CasillaLegal({ t, textos, acepta, onCambio }: {
  t: ModoTokens; textos: TextosLegales; acepta: boolean; onCambio: (acepta: boolean) => void;
}) {
  // Qué documento se está leyendo, si es que hay alguno abierto.
  const [legal, setLegal] = useState<{ titulo: string; texto: string } | null>(null);
  const enlace = { background: 'none', border: 'none', padding: 0, font: 'inherit', color: 'inherit', textDecoration: 'underline', cursor: 'pointer' } as const;
  return (
    <>
      <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, margin: '0 0 10px', fontSize: 11.5, lineHeight: 1.5, color: 'var(--portal-muted)', cursor: 'pointer' }}>
        <input
          type="checkbox"
          checked={acepta}
          onChange={(e) => onCambio(e.target.checked)}
          style={{ marginTop: 2, flexShrink: 0, accentColor: 'var(--portal-brand)', width: 15, height: 15, cursor: 'pointer' }}
        />
        <span>
          He leído y acepto las{' '}
          <button type="button" onClick={() => setLegal({ titulo: 'Condiciones del servicio', texto: textos.terminosServicio })} style={enlace}>
            condiciones del servicio
          </button>{' '}y la{' '}
          <button type="button" onClick={() => setLegal({ titulo: 'Política de privacidad', texto: textos.politicaPrivacidad })} style={enlace}>
            política de privacidad
          </button>.
        </span>
      </label>
      {legal && (
        <div
          role="dialog"
          aria-label={legal.titulo}
          style={{
            maxHeight: 220, overflowY: 'auto', margin: '0 0 10px', padding: '10px 12px',
            borderRadius: radius.cardSmall, background: t.surface,
            border: `1px solid ${t.line}`, fontSize: 11.5, lineHeight: 1.6, whiteSpace: 'pre-wrap', color: t.ink,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginBottom: 6 }}>
            <strong style={{ fontSize: 12 }}>{legal.titulo}</strong>
            <button type="button" onClick={() => setLegal(null)} aria-label="Cerrar"
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: t.muted, fontSize: 12 }}>
              Cerrar
            </button>
          </div>
          {legal.texto}
        </div>
      )}
    </>
  );
}
