'use client';

// La primera: el correo manda y debajo, Apple o Google. Al seguir con el correo no se cambia de pantalla: la contraseña se abre
// debajo, en la misma tarjeta, con el teclado puesto.

import type { FormEvent, ReactNode, RefObject } from 'react';
import { GoogleIcon } from '@/components/icons/brand-icons';
import { LogoTentare } from '@/components/marca/logo-tentare';
import { Boton, Campo, IconoApple, Icono, IconoOjo, orden, Titulo, type EstadoBoton } from './piezas';

export interface PropsRegistro {
  linea: string;
  email: string;
  contrasena: string;
  onEmail: (v: string) => void;
  onContrasena: (v: string) => void;
  medir: (campo: 'email' | 'contrasena', accion: 'enfoca' | 'sale') => void;
  refEmail: RefObject<HTMLInputElement | null>;
  refContrasena: RefObject<HTMLInputElement | null>;
  errorEmail: string;
  errorContrasena: string;
  sugerencia: string | null;
  conClave: boolean;
  onSinClave: () => void;
  ver: boolean;
  onVer: () => void;
  /** De 0 a 1: cuánto le falta para valer. */
  fuerza: number;
  vale: boolean;
  regla: string;
  estado: EstadoBoton;
  /** React ya responde. Hasta entonces el botón sale desactivado: pulsarlo recargaría la página. */
  viva: boolean;
  onSeguir: (e: FormEvent) => void;
  conApple: boolean;
  onApple: () => void;
  onGoogle: () => void;
  proveedor: 'google' | 'apple' | null;
  hrefLogin: string;
  error: ReactNode;
}

export function PantallaRegistro({ refEmail, refContrasena, ...p }: PropsRegistro) {
  const ocupado = p.estado !== 'quieto' || p.proveedor !== null;
  return (
    <>
      <div className="bz-texto">
        <div className="bz-marca"><LogoTentare alto={26} tinta="blanco" /></div>
        <Titulo lineas={['Crea tu estudio gratis']} />
        <p className="bz-sub bz-aparece" style={orden(1)}>{p.linea}</p>
      </div>
      <div className="bz-tarjeta">
        <form noValidate onSubmit={p.onSeguir}>
          <Campo
            etiqueta="Correo electrónico" type="email" name="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
            ref={refEmail} value={p.email} onChange={(e) => p.onEmail(e.target.value)} onFocus={() => p.medir('email', 'enfoca')} onBlur={() => p.medir('email', 'sale')}
            mal={!!p.errorEmail} aria-describedby="bz-correo-e"
          />
          <div id="bz-correo-e" aria-live="polite">
            {p.errorEmail && <p className="bz-mal">{p.errorEmail}</p>}
            {p.sugerencia && (
              <p className="bz-nota">¿Querías decir <button type="button" className="bz-enlace" onClick={() => p.onEmail(p.sugerencia ?? '')}>{p.sugerencia}</button>?</p>
            )}
          </div>

          <div className="bz-pliega" data-abierto={p.conClave ? undefined : ''} inert={p.conClave}>
            <div><p className="bz-nota">Te mandaremos un código de 6 cifras para comprobar que es tuyo.</p></div>
          </div>

          <div className="bz-pliega" data-abierto={p.conClave ? '' : undefined} inert={!p.conClave}>
            <div>
              <div style={{ height: 10 }} />
              <Campo
                etiqueta="Crea una contraseña" type={p.ver ? 'text' : 'password'} name="password" autoComplete="new-password" autoCapitalize="none" spellCheck={false}
                ref={refContrasena} value={p.contrasena} onChange={(e) => p.onContrasena(e.target.value)} onFocus={() => p.medir('contrasena', 'enfoca')} onBlur={() => p.medir('contrasena', 'sale')}
                mal={!!p.errorContrasena} aria-describedby="bz-regla"
                boton={(
                  // Sin soltar el foco del campo: en el móvil el teclado se cerraba y se volvía a abrir.
                  <button type="button" className="bz-ojo" onMouseDown={(e) => e.preventDefault()} onClick={p.onVer} aria-label={p.ver ? 'Ocultar la contraseña' : 'Ver la contraseña'} aria-pressed={p.ver}>
                    <IconoOjo tachado={p.ver} />
                  </button>
                )}
              />
              <div className="bz-fuerza" aria-hidden="true"><i style={{ transform: `scaleX(${p.fuerza})`, background: p.vale ? '#137a31' : undefined }} /></div>
              <p id="bz-regla" className="bz-regla" data-vale={p.vale ? '' : undefined} role="status">{p.vale && <Icono de="ok" t={17} g={2.2} />}{p.regla}</p>
            </div>
          </div>

          <div aria-live="polite">{p.error && <div className="bz-aviso">{p.error}</div>}</div>
          <div className="bz-junto">
            <Boton type="submit" estado={p.estado} disabled={!p.viva || p.proveedor !== null || (p.conClave && !p.vale)} onMouseDown={(e) => e.preventDefault()}>
              {p.conClave ? 'Crear cuenta' : 'Continuar con el correo'}
            </Boton>
          </div>
        </form>

        <div className="bz-pliega" data-abierto={p.conClave ? undefined : ''} inert={p.conClave}>
          <div>
            <p className="bz-o">o</p>
            <div className="bz-proveedores">
              {p.conApple && (
                <button type="button" className="bz-claro" onClick={p.onApple} disabled={ocupado || !p.viva} aria-label="Continuar con Apple">
                  {p.proveedor === 'apple' ? <i className="bz-rueda" data-suelta="" /> : <IconoApple />}Apple
                </button>
              )}
              <button type="button" className="bz-claro" onClick={p.onGoogle} disabled={ocupado || !p.viva} aria-label="Continuar con Google">
                {p.proveedor === 'google' ? <i className="bz-rueda" data-suelta="" /> : <GoogleIcon size={20} />}{p.conApple ? 'Google' : 'Continuar con Google'}
              </button>
            </div>
            <p className="bz-cuenta" style={{ paddingBottom: 4 }}>¿Ya tienes una cuenta de Tentare? <a className="bz-enlace" href={p.hrefLogin}>Iniciar sesión</a></p>
          </div>
        </div>
        <div className="bz-pliega" data-abierto={p.conClave ? '' : undefined} inert={!p.conClave}>
          <div><p className="bz-cuenta" style={{ paddingBottom: 4 }}><button type="button" className="bz-enlace" onClick={p.onSinClave} disabled={ocupado}>Prefiero entrar con {p.conApple ? 'Apple o Google' : 'Google'}</button></p></div>
        </div>
      </div>
    </>
  );
}
