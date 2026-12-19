'use client';

import { useState } from 'react';
import { useEstudio } from '@/components/student/contexto';
import { Sheet } from '@/components/student/ui/Sheet';
import { Icono } from '@/components/student/ui/Icono';
import { CajaQr, useQrAcceso } from '@/components/student/domain/QrAcceso';

/** El botón junto a «Mensaje» y su tarjeta, como la referencia: quién es y el mismo QR de «Tu QR de acceso». */
export function QrEnCabecera({ nombre, email }: { nombre: string; email?: string | null }) {
  const { estudio } = useEstudio();
  const [abierto, setAbierto] = useState(false);
  const { estado, qr, reintentar } = useQrAcceso(estudio.slug, abierto);
  return (
    <>
      <button type="button" className="tap boton-gris cabecera-estudio__qr" onClick={() => setAbierto(true)} aria-haspopup="dialog" aria-label="Tu QR de acceso">
        <Icono nombre="qr" tamano={20} />
      </button>
      <Sheet open={abierto} onClose={() => setAbierto(false)} label="Tu QR de acceso">
        <div className="qr-tarjeta">
          <p className="qr-tarjeta__quien"><b>{nombre}</b>{email && <small>{email}</small>}</p>
          <CajaQr qr={qr} estado={estado} tamano={220} onReintentar={reintentar} />
        </div>
      </Sheet>
    </>
  );
}
