'use client';

// La tarjeta de clase de la app de la alumna en la página de reservas. Fichero aparte a propósito: `reserva-calendario`
// va también en el widget nativo (`widget.js`), que no puede llevar la hoja de la app ni `next/link`.

import { TarjetaClaseNueva } from '@/components/student/domain/TarjetaClaseNueva';
import type { PropsTarjetaClase } from '@/components/reserva/reserva-calendario';
import { etiquetaSeAbre } from '@/lib/reservar/apertura-texto';
import { fmtTime } from '@/lib/reservar/formato';
import { imagenDeClase } from '@/lib/imagenes-por-defecto';
import '@/app/portal/[slug]/student.css';
import '@/app/portal/[slug]/student-nuevo.css';
import '@/app/portal/[slug]/student-tokens.css';
import './tarjeta-clase-kit.css';

export function TarjetaClaseKit({ slot, onOpen, ocultarPrecio, origenTentare = '' }: PropsTarjetaClase) {
  const libres = Math.max(0, slot.aforoMaximo - slot.ocupadas);
  const lleno = libres <= 0;
  const yaMia = slot.miEstado === 'CONFIRMADA' || slot.miEstado === 'LISTA_ESPERA';
  const hora = fmtTime(slot.inicio);
  const precio = slot.precio != null && !ocultarPrecio && !yaMia ? `${slot.precio} €` : null;
  const texto = slot.miEstado === 'CONFIRMADA' ? 'Reservada'
    : slot.miEstado === 'LISTA_ESPERA' ? 'En espera'
    : slot.abreEl ? 'Ver clase'
    : lleno ? 'Lista de espera'
    : 'Reservar clase';
  const detalle = slot.miEstado === 'CONFIRMADA' ? 'Tu plaza'
    : slot.abreEl ? etiquetaSeAbre(slot.abreEl)
    : [lleno || slot.miEstado === 'LISTA_ESPERA' ? 'Completa' : libres === 1 ? '1 plaza' : `${libres} plazas`, precio].filter(Boolean).join(' · ');
  const nombre = slot.instructorNombre;
  const iniciales = nombre?.trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase() ?? '';
  return (
    <div className="student-app app-tentare reservar-kit" data-capa="nueva">
      <TarjetaClaseNueva
        clase={{
          id: slot.id, nombre: slot.claseNombre, hora, sala: slot.salaNombre ?? '',
          duracionMin: Math.round((new Date(slot.fin).getTime() - new Date(slot.inicio).getTime()) / 60000),
          fotoUrl: slot.claseFotoUrl || `${origenTentare}${imagenDeClase({ nombre: slot.claseNombre })}`,
          plazasLibres: libres,
        }}
        instructora={nombre ? { nombre, fotoUrl: slot.instructorFotoUrl ?? null, iniciales } : undefined}
        cuando={hora}
        texto={texto}
        detalle={detalle}
        onAbrir={{
          abrir: onOpen,
          suave: yaMia || lleno || !!slot.abreEl,
          etiqueta: `${slot.claseNombre} a las ${hora}${nombre ? `, con ${nombre}` : ''}, ${
            slot.miEstado === 'CONFIRMADA' ? 'ya la tienes reservada'
            : slot.miEstado === 'LISTA_ESPERA' ? 'estás en lista de espera'
            : lleno ? 'completa' : `${libres} plazas`}`,
        }}
      />
    </div>
  );
}
