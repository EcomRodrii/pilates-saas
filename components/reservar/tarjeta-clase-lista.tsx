'use client';

// La tarjeta de clase de la página de reservas (composición de Momence): foto, nombre con quién la da, descripción,
// fecha / hora / sala y plazas, y precio con botón (columna derecha si hay ancho). Color, letra y radios salen de Apariencia. Fichero aparte: `reserva-calendario` va también en `widget.js`.
//
// La fila entera se toca (como antes), pero el botón de verdad es el de reservar: así «Ver más» no queda anidado.

import { useState } from 'react';
import type { PropsTarjetaClase } from '@/components/reserva/reserva-calendario';
import { etiquetaSeAbre } from '@/lib/reservar/apertura-texto';
import { CalendarDays, Clock, MapPin } from 'lucide-react';
import { fmtLong, fmtTime } from '@/lib/reservar/formato';
import { diaEnEstudio } from '@/lib/calendario-hora-estudio';
import { alFallarImagenServida, fotoPropia, imagenDeClase } from '@/lib/imagenes-por-defecto';
import { urlServida } from '@/lib/student/imagen-servida';
import './tarjeta-clase-lista.css';

const NIVEL = { TODOS: 'Todos los niveles', PRINCIPIANTE: 'Iniciación', MEDIO: 'Intermedio', AVANZADO: 'Avanzado' } as const;

export function TarjetaClaseLista({ t, slot, onOpen, ocultarPrecio, origenTentare = '', fotoAncha = false, sinDescripcion = false, conNivel = false }: PropsTarjetaClase) {
  const [entera, setEntera] = useState(false);
  const libres = Math.max(0, slot.aforoMaximo - slot.ocupadas);
  const lleno = libres <= 0;
  const yaMia = slot.miEstado === 'CONFIRMADA' || slot.miEstado === 'LISTA_ESPERA';
  const hora = fmtTime(slot.inicio);
  // «Miércoles, 30 de diciembre de 2026», como la referencia.
  const larga = fmtLong(new Date(slot.inicio));
  const fecha = `${larga[0].toUpperCase()}${larga.slice(1)} de ${diaEnEstudio(slot.inicio).slice(0, 4)}`;
  const nombre = slot.instructorNombre;
  const minutos = Math.round((new Date(slot.fin).getTime() - new Date(slot.inicio).getTime()) / 60000);
  const precio = slot.precio != null && !ocultarPrecio && !yaMia ? `${slot.precio} €` : null;
  const texto = slot.miEstado === 'CONFIRMADA' ? 'Reservada'
    : slot.miEstado === 'LISTA_ESPERA' ? 'En espera'
    : slot.abreEl ? 'Ver clase'
    : lleno ? 'Lista de espera'
    : 'Reservar ahora';
  const plazas = slot.miEstado === 'CONFIRMADA' ? 'Tu plaza'
    : slot.abreEl ? etiquetaSeAbre(slot.abreEl)
    : lleno || slot.miEstado === 'LISTA_ESPERA' ? 'Completa'
    : libres === 1 ? 'Queda 1 plaza' : `${libres} plazas libres`;
  const descripcion = sinDescripcion ? '' : slot.descripcion?.trim();
  // A lo ancho solo la foto PROPIA: la de catálogo (aunque esté guardada en el tipo) se queda de miniatura, igual que
  // si la propia no carga.
  const [fotoRota, setFotoRota] = useState<string | null>(null);
  const ancha = fotoAncha && !!fotoPropia(slot.claseFotoUrl) && fotoRota !== slot.claseFotoUrl;
  const deCatalogo = `${origenTentare}${imagenDeClase({ nombre: slot.claseNombre })}`;

  return (
    <div className="reserva-slot-row tarjeta-lista kit-tarjeta" onClick={onOpen}
      style={{ background: t.surface, borderColor: yaMia ? 'var(--portal-brand)' : t.line, color: t.ink }}>
      <div className={'tarjeta-lista__rejilla' + (ancha ? ' es-foto-ancha' : '') + (lleno && !yaMia ? ' es-llena' : '')} style={{ ['--linea' as string]: t.line, ['--apagado' as string]: t.muted }}>
        {/* `key`: la miniatura y el banner son imágenes distintas, cada una con sus reintentos. */}
        {/* eslint-disable-next-line @next/next/no-img-element -- la foto es del estudio (URL externa), como en el resto de la página */}
        <img className="tarjeta-lista__foto" key={ancha ? 'ancha' : 'miniatura'} alt="" decoding="async" loading={ancha ? 'lazy' : undefined}
          src={ancha ? urlServida(slot.claseFotoUrl!, 780) : (slot.claseFotoUrl && fotoRota !== slot.claseFotoUrl ? slot.claseFotoUrl : deCatalogo)}
          onError={slot.claseFotoUrl ? (e) => {
            // A lo ancho se pide redimensionada: antes de darla por rota, se prueba el original.
            if (ancha && e.currentTarget.dataset.originalPuesto !== '1') alFallarImagenServida(slot.claseFotoUrl!)(e);
            else setFotoRota(slot.claseFotoUrl ?? null);
          } : undefined} />
        <div className="tarjeta-lista__info">
          <p className="tarjeta-lista__rotulo">{conNivel && slot.nivel !== 'TODOS' ? NIVEL[slot.nivel] : 'Clase'}</p>
          <h3>{slot.claseNombre}</h3>
          {nombre && (
            <p className="tarjeta-lista__instructora">
              {slot.instructorFotoUrl
                // eslint-disable-next-line @next/next/no-img-element -- ídem
                ? <img alt="" src={slot.instructorFotoUrl} />
                : <span aria-hidden="true">{nombre.trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase()}</span>}
              {nombre}
            </p>
          )}
        </div>
        {descripcion && (
          <div className="tarjeta-lista__cuerpo">
            <p className={'tarjeta-lista__descripcion' + (entera ? ' es-entera' : '')}>{descripcion}</p>
            {descripcion.length > 90 && (
              <button type="button" className="tarjeta-lista__mas" aria-expanded={entera}
                onClick={(e) => { e.stopPropagation(); setEntera((v) => !v); }}>
                {entera ? 'Mostrar menos' : 'Mostrar más'}
              </button>
            )}
          </div>
        )}
        <ul className="tarjeta-lista__datos">
          <li><CalendarDays size={16} aria-hidden /><span>{fecha}</span></li>
          <li><Clock size={16} aria-hidden /><span>{hora} - {fmtTime(slot.fin)} • {minutos} min</span></li>
          <li><MapPin size={16} aria-hidden /><span>{slot.salaNombre ? `${slot.salaNombre} · ` : ''}{plazas}</span></li>
        </ul>
        <div className="tarjeta-lista__accion">
          {precio && <span className="tarjeta-lista__precio">{precio}</span>}
          {/* Sin `onClick`: el toque sube a la fila. */}
          <button type="button" className={'tarjeta-lista__boton' + (yaMia || lleno || slot.abreEl ? ' es-suave' : '')}
            aria-label={`${slot.claseNombre} a las ${hora}${nombre ? `, con ${nombre}` : ''}, ${
              slot.miEstado === 'CONFIRMADA' ? 'ya la tienes reservada'
              : slot.miEstado === 'LISTA_ESPERA' ? 'estás en lista de espera'
              : lleno ? 'completa' : `${libres} plazas`}`}>
            {texto}
          </button>
        </div>
      </div>
    </div>
  );
}
