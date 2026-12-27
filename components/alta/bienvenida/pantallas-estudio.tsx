'use client';

// «Tu estudio, con tu nombre», su plan y «¿Cómo podemos ayudarte?». Solo dibujan: lo que se guarda está en
// app/crear-estudio/alta.tsx y en `use-terminar-alta.ts`.

import { useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { NECESIDADES, type Necesidad, type TarjetaDePlan } from '@/lib/alta/bienvenida';
import { MAX_NOMBRE } from '@/lib/alta/registro';
import { Boton, Icono, orden, Titulo, type EstadoBoton } from './piezas';

export interface DatosEstudio { estudio: string; persona: string; calle: string; cp: string; ciudad: string }
export interface LogoElegido { nombre: string; url: string }

export function PantallaEstudio({
  datos, onCambiar, refEstudio, errorEstudio, refPersona, errorPersona, logo, onLogo, errorLogo, conDireccion, onDireccion, estado, creado, aviso, onSeguirAsi, arriba, legal, onCrear,
}: {
  datos: DatosEstudio;
  onCambiar: (campo: keyof DatosEstudio, valor: string) => void;
  refEstudio: RefObject<HTMLInputElement | null>;
  errorEstudio: string;
  refPersona: RefObject<HTMLInputElement | null>;
  errorPersona: string;
  logo: LogoElegido | null;
  /** `null`: quitarlo. */
  onLogo: (f: File | null) => void;
  errorLogo: string;
  conDireccion: boolean;
  onDireccion: () => void;
  estado: EstadoBoton;
  /** El estudio ya existe y falló otra cosa (el logo, su nombre): se reintenta o se sigue sin ello. */
  creado: boolean;
  aviso: ReactNode;
  onSeguirAsi: () => void;
  /** «Has entrado como…», para quien llega con la sesión abierta. */
  arriba?: ReactNode;
  legal?: ReactNode;
  onCrear: (e: FormEvent) => void;
}) {
  const fijo = estado !== 'quieto';
  return (
    <>
      <div className="bz-texto">
        <Titulo lineas={['Tu estudio,', 'con tu nombre']} />
        <p className="bz-sub bz-aparece" style={orden(2)}>Con esto ya puedes empezar. Lo demás, cuando quieras.</p>
      </div>
      <div className="bz-tarjeta">
        {arriba && <p className="bz-dato">{arriba}</p>}
        <form noValidate onSubmit={onCrear}>
          <div className="bz-grupo">
            <div className="bz-fila" data-mal={errorEstudio ? '' : undefined}>
              <input
                ref={refEstudio} data-bz-primero="" value={datos.estudio} onChange={(e) => onCambiar('estudio', e.target.value)} placeholder="Nombre del estudio" aria-label="Nombre del estudio"
                autoComplete="organization" autoCapitalize="words" maxLength={MAX_NOMBRE} disabled={creado || fijo} aria-invalid={errorEstudio ? true : undefined} aria-describedby="bz-estudio-e" enterKeyHint="next"
              />
            </div>
            <div className="bz-fila" data-mal={errorPersona ? '' : undefined}>
              <input
                ref={refPersona} aria-invalid={errorPersona ? true : undefined} aria-describedby="bz-persona-e"
                value={datos.persona} onChange={(e) => onCambiar('persona', e.target.value)} placeholder="Tu nombre" aria-label="Tu nombre"
                autoComplete="name" autoCapitalize="words" maxLength={80} disabled={fijo} enterKeyHint="done"
              />
            </div>
            <div className="bz-fila">
              <label className="bz-logo-fila bz-fila" style={{ border: 0 }}>
                <input
                  type="file" accept="image/png,image/jpeg,image/webp" disabled={fijo} aria-label="Adjuntar logo" aria-describedby="bz-logo-e"
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onLogo(f); }}
                />
                {logo ? (
                  // eslint-disable-next-line @next/next/no-img-element -- Es el archivo de su dispositivo (blob:), todavía sin subir.
                  <span className="bz-logo-puesto"><img src={logo.url} alt="" /><span>{logo.nombre}</span></span>
                ) : (
                  <><span>Adjuntar logo</span><span className="bz-tipos" aria-hidden="true"><i>PNG</i><i>JPG</i><i>WEBP</i><Icono de="subir" /></span></>
                )}
              </label>
              {logo && <button type="button" className="bz-logo-quitar" onClick={() => onLogo(null)} disabled={fijo} aria-label="Quitar el logo"><Icono de="cerrar" t={18} /></button>}
            </div>
            <div className="bz-fila" style={{ display: 'block' }}>
              <button type="button" className="bz-direccion" onClick={onDireccion} aria-expanded={conDireccion} aria-controls="bz-direccion" disabled={fijo}>
                Añadir la dirección (opcional)<Icono de="mas" t={18} />
              </button>
              <div id="bz-direccion" className="bz-pliega" data-abierto={conDireccion ? '' : undefined} inert={!conDireccion}>
                <div>
                  <div className="bz-direccion-campos">
                    <div className="bz-fila"><input value={datos.calle} onChange={(e) => onCambiar('calle', e.target.value)} placeholder="Calle y número" aria-label="Calle y número" autoComplete="street-address" maxLength={160} disabled={fijo} /></div>
                    <div className="bz-fila">
                      <input className="bz-cp" value={datos.cp} onChange={(e) => onCambiar('cp', e.target.value)} placeholder="C. P." aria-label="Código postal" autoComplete="postal-code" inputMode="numeric" maxLength={10} disabled={fijo} />
                      <input value={datos.ciudad} onChange={(e) => onCambiar('ciudad', e.target.value)} placeholder="Ciudad" aria-label="Ciudad" autoComplete="address-level2" maxLength={80} disabled={fijo} />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div id="bz-estudio-e" aria-live="polite">{errorEstudio && <p className="bz-mal">{errorEstudio}</p>}</div>
          <div id="bz-persona-e" aria-live="polite">{errorPersona && <p className="bz-mal">{errorPersona}</p>}</div>
          <div id="bz-logo-e" aria-live="polite">{errorLogo && <p className="bz-mal">{errorLogo}</p>}</div>
          <div aria-live="polite">{aviso && <div className="bz-aviso">{aviso}</div>}</div>
          <div className="bz-junto"><Boton type="submit" estado={estado}>{creado ? 'Reintentar' : 'Crear mi estudio'}</Boton></div>
          {creado && aviso && !fijo && <p className="bz-centro"><button type="button" className="bz-enlace" onClick={onSeguirAsi}>Seguir sin esto</button></p>}
        </form>
        <p className="bz-centro">{logo ? 'Si tu logo tiene un color que se lea bien, será el de tu app. ' : ''}Puedes cambiarlo todo más tarde en Configuración.</p>
        {legal && <p className="bz-centro">{legal}</p>}
      </div>
    </>
  );
}

/** El plan con el que empieza, ya puesto: aquí no se elige (se cambia dentro, en Configuración → Plan). Los detalles, plegados. */
export function PantallaPlan({ tarjeta: t, onSeguir, ocupado }: { tarjeta: TarjetaDePlan; onSeguir: () => void; ocupado: boolean }) {
  const [conDetalle, setConDetalle] = useState(false);
  return (
    <>
      <div className="bz-texto">
        <Titulo lineas={t.titulo} />
        <p className="bz-sub bz-aparece" style={orden(2)}>{t.texto}</p>
        <div className="bz-incluye bz-aparece" style={orden(3)}>
          <button type="button" aria-expanded={conDetalle} aria-controls="bz-incluye" onClick={() => setConDetalle((v) => !v)}>Qué incluye<Icono de="mas" t={18} /></button>
          <div className="bz-pliega" id="bz-incluye" data-abierto={conDetalle ? '' : undefined} inert={!conDetalle}><div><ul>{t.incluye.map((q) => <li key={q}>{q}</li>)}</ul></div></div>
        </div>
      </div>
      <div className="bz-tarjeta">
        <div className="bz-plan-cabeza"><h2>{t.nombre}</h2><span>{t.precio}</span></div>
        <Boton onClick={onSeguir} disabled={ocupado}>Vamos allá</Boton>
        <p className="bz-centro">{t.pie}</p>
      </div>
    </>
  );
}

export function PantallaNecesidades({ elegidas, onElegir, estado, aviso, onSeguir }: {
  elegidas: readonly Necesidad[]; onElegir: (n: Necesidad) => void; estado: EstadoBoton; aviso: string; onSeguir: () => void;
}) {
  return (
    <>
      <div className="bz-texto">
        <Titulo lineas={['¿Cómo podemos ayudarte?']} />
        <p className="bz-sub bz-aparece" style={orden(1)}>Tenemos unas cuantas ideas, pero aquí mandas tú.</p>
      </div>
      <div className="bz-tarjeta">
        <div className="bz-chips" role="group" aria-label="Elige las que quieras">
          {NECESIDADES.map((n) => (
            <button key={n} type="button" className="bz-chip" aria-pressed={elegidas.includes(n)} onClick={() => onElegir(n)} disabled={estado !== 'quieto'}>
              <span className="bz-chip-icono" aria-hidden="true"><Icono de="mas" t={18} /><Icono de="ok" t={18} g={2} /></span>{n}
            </button>
          ))}
        </div>
        <div aria-live="polite">{aviso && <div className="bz-aviso">{aviso}</div>}</div>
        <div className="bz-junto" style={{ marginTop: 22 }}><Boton estado={estado} onClick={onSeguir}>Continuar</Boton></div>
      </div>
    </>
  );
}
