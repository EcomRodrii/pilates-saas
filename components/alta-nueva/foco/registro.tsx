'use client';

// ─────────────────────────────────────────────────────────────────────────────
// Las tres pantallas de /crear-estudio con la piel del alta: «Crea tu estudio en
// Tentare», «Revisa tu correo» y «… ya existe». Solo pintan: qué es válido, qué
// se mide y cómo se crea la cuenta vive en app/crear-estudio/alta-nueva.tsx.
//
// ⚠️ La primera sale del SERVIDOR y se ve segundos antes de que haya JavaScript
// en un móvil lento (#3377): los campos están desde el primer byte, no entran con
// animación, no se vuelven a montar al hidratar, el botón sale desactivado (si no,
// pulsarlo recargaba la página) y a los 15 s sin respuesta se dice, solo con CSS.
// ─────────────────────────────────────────────────────────────────────────────

import type { FormEvent, ReactNode, RefObject } from 'react';
import { puertaDeLaBienvenida } from '@/lib/alta/puerta-bienvenida';
import type { DireccionResuelta } from '@/lib/alta/direccion';
import { MAX_NOMBRE, type CampoRegistro, type DatosRegistro } from '@/lib/alta/registro';
import { CheckVerde, flechas, IconoOk, Titulo } from './piezas-alta';
import type { Paso } from './use-paso';

const clasePaso = (p: Paso) => `al-paso${p.fase ? ` al-${p.fase}` : ''}`;

export interface PropsPantallaCuenta {
  paso: Paso;
  /** El prefijo de los `id` de los campos. */
  id: (campo: string) => string;
  refs: Record<CampoRegistro, RefObject<HTMLInputElement | null>>;
  datos: DatosRegistro;
  /** Lo que hay que enseñar debajo de cada campo ('' = nada). */
  errores: Record<CampoRegistro, string>;
  largoOk: boolean;
  sugerencia: string | null;
  verContrasena: boolean;
  onVerContrasena: () => void;
  onCambiar: (campo: CampoRegistro, valor: string) => void;
  onEnfocar: (campo: CampoRegistro) => void;
  onSalir: (campo: CampoRegistro) => void;
  onCrear: (e: FormEvent) => void;
  slug: string;
  slugBase: string;
  direccion: DireccionResuelta | null;
  comprobando: boolean;
  alternativas: readonly string[];
  onElegirDireccion: (slug: string) => void;
  /** Llega con la sesión abierta y sin estudio: solo falta el nombre. */
  cuentaDe: { email: string | null; onNoSoyYo: () => void } | null;
  recuperado: boolean;
  error: string;
  /** La página ya responde (React ha tomado el control). */
  listo: boolean;
  ocupado: boolean;
  lineaPlan: string;
  captcha: ReactNode;
}

export function PantallaCuenta({
  paso, id, refs, datos, errores, largoOk, sugerencia, verContrasena, onVerContrasena, onCambiar, onEnfocar, onSalir, onCrear,
  slug, slugBase, direccion, comprobando, alternativas, onElegirDireccion, cuentaDe, recuperado, error, listo, ocupado, lineaPlan, captcha,
}: PropsPantallaCuenta) {
  const comunes = (campo: CampoRegistro) => ({
    ref: refs[campo],
    id: id(campo),
    value: datos[campo],
    onChange: (e: { target: { value: string } }) => onCambiar(campo, e.target.value),
    onFocus: () => onEnfocar(campo),
    onBlur: () => onSalir(campo),
    'aria-invalid': errores[campo] !== '',
    'data-campo-grande': campo === 'nombre' ? '' : undefined,
  });
  const cogida = direccion?.estado === 'con_numero';
  return (
    <form className={clasePaso(paso)} noValidate onSubmit={onCrear}>
      <Titulo sub="Escribe el nombre y verás tu app al momento. Son unos 2 minutos.">Crea tu estudio en Tentare</Titulo>

      {recuperado && !cuentaDe && <p className="al-gris al-nota">Hemos recuperado lo que habías dejado a medias.</p>}
      {cuentaDe && (
        <div className="al-gris al-nota">
          <p>Ya tienes cuenta{cuentaDe.email ? <> como <b className="al-corta">{cuentaDe.email}</b></> : null}. Solo falta el nombre de tu estudio.</p>
          <p><button type="button" className="al-enlace" onClick={cuentaDe.onNoSoyYo}>No soy yo</button></p>
        </div>
      )}

      <div className="al-campo">
        <label htmlFor={id('nombre')}>Nombre de tu estudio</label>
        <input
          {...comunes('nombre')} className="al-ent al-gr" autoComplete="organization" enterKeyHint="next"
          placeholder="Ej. Estudio Alba Pilates" maxLength={MAX_NOMBRE} aria-describedby={`${id('nombre')}-e ${id('nombre')}-a`}
        />
        <Aviso id={`${id('nombre')}-e`} error={errores.nombre} />
        <p className="al-pista" id={`${id('nombre')}-a`} aria-live="polite">
          <span className="al-corta" data-testid="direccion-prevista">tentare.app/portal/{slug}</span>
          {direccion?.estado === 'libre' && <span className="al-insig">Libre</span>}
          {comprobando && datos.nombre.trim() !== '' && <span>Comprobando…</span>}
        </p>
        <div className="al-vivo" aria-live="polite" data-testid="aviso-direccion">
          {cogida && (
            <div className="al-junto al-despl">
              <p className="al-pista">
                {direccion.reservada
                  ? <>«{slugBase}» es una palabra que usa la aplicación.</>
                  : <>«{slugBase}» ya la tiene otro estudio.</>}{' '}
                El nombre te vale; {alternativas.length > 0 ? 'elige la dirección que prefieras' : `la tuya será «${direccion.asignada}»`}. Podrás cambiarla después en Configuración › Dirección y enlaces.
              </p>
              {alternativas.length > 0 && (
                <div className="al-chips" role="radiogroup" aria-label="Dirección de tu app" onKeyDown={flechas} data-testid="alternativas-direccion">
                  {[direccion.asignada, ...alternativas].filter((c): c is string => !!c).map(c => (
                    <button key={c} type="button" role="radio" aria-checked={slug === c} className="al-chip" onClick={() => onElegirDireccion(c)}>{c}</button>
                  ))}
                </div>
              )}
            </div>
          )}
          {direccion?.estado === 'agotada' && <p className="al-pista al-despl">Esa dirección está muy cogida: te daremos una con un número. Podrás cambiarla después.</p>}
        </div>
      </div>

      {!cuentaDe && (
        <div className="al-grupo">
          <div className="al-campo">
            <label htmlFor={id('email')}>Tu email</label>
            <input
              {...comunes('email')} type="email" inputMode="email" spellCheck={false} autoCapitalize="none" className="al-ent" autoComplete="email"
              enterKeyHint="next" placeholder="tu@email.com" aria-describedby={`${id('email')}-s ${id('email')}-e`}
            />
            <Aviso id={`${id('email')}-e`} error={errores.email} />
            {/* Solo SUGIERE: el email no se cambia sin que lo pida. */}
            <div className="al-vivo" id={`${id('email')}-s`} aria-live="polite">
              {sugerencia && (
                <p className="al-despl">
                  ¿Querías decir <b className="al-corta">{sugerencia}</b>?{' '}
                  <button type="button" className="al-enlace" onClick={() => { onCambiar('email', sugerencia); refs.email.current?.focus(); }}>Sí, cámbialo</button>
                </p>
              )}
            </div>
          </div>
          <div className="al-campo">
            <label htmlFor={id('contrasena')}>Contraseña</label>
            <div className="al-con-ver">
              <input
                {...comunes('contrasena')} type={verContrasena ? 'text' : 'password'} className="al-ent" autoComplete="new-password" enterKeyHint="go"
                aria-describedby={`${id('contrasena')}-r ${id('contrasena')}-e`}
              />
              <button
                type="button" className="al-ver"
                // Sin robarle el foco al campo: se sigue escribiendo, y mirar no cuenta como «salir».
                onMouseDown={(e) => e.preventDefault()} onClick={onVerContrasena}
                aria-label={verContrasena ? 'Ocultar la contraseña' : 'Mostrar la contraseña'} aria-pressed={verContrasena}
              >
                {verContrasena ? 'Ocultar' : 'Mostrar'}
              </button>
            </div>
            <p className={`al-pista${errores.contrasena && !largoOk ? ' al-err' : ''}`} id={`${id('contrasena')}-r`}>
              {largoOk && <IconoOk />}8 caracteres o más<span className="sr-only">{largoOk ? ' (cumplido)' : ' (pendiente)'}</span>
            </p>
            <Aviso id={`${id('contrasena')}-e`} error={largoOk ? errores.contrasena : ''} />
          </div>
        </div>
      )}

      <div>
        <div className="al-vivo" aria-live="polite">{error && <p className="al-aviso-error">{error}</p>}</div>
        {/* Mide 0 px salvo que Cloudflare pida algo a mano. */}
        {captcha}
        {/* ⚠️ `onMouseDown` sin foco: si el campo de antes lo perdiera al pulsar, su aviso saldría en ese
            instante, el botón bajaría y el clic caería fuera. Pulsar ya lo valida todo. */}
        <button
          type="submit" className="al-btn al-negro al-lleno" onMouseDown={(e) => e.preventDefault()}
          disabled={!listo || ocupado} style={listo ? undefined : { opacity: 1, cursor: 'default' }}
        >
          {ocupado && <span className="al-rueda" aria-hidden />}
          {ocupado ? 'Creando tu estudio…' : 'Crear mi estudio'}
        </button>
      </div>

      <div className="al-pie">
        <p>{lineaPlan}</p>
        {/* Se abren aparte: lo escrito sigue aquí (la contraseña no se guarda en ningún sitio). */}
        <p>
          Al crear tu estudio aceptas las <a href="/terminos" target="_blank" rel="noopener noreferrer">condiciones de uso</a> y la{' '}
          <a href="/privacidad" target="_blank" rel="noopener noreferrer">política de privacidad</a>.
        </p>
      </div>
    </form>
  );
}

/** Si el JavaScript no llega (mala red), el botón se quedaría mudo: a los 15 s se dice. */
export function AvisoTarda() {
  return <p className="al-tarda">La página está tardando. Si no responde, <a href="">recárgala</a>.</p>;
}

/** El aviso de un campo: el contenedor está siempre, o un lector de pantalla no lo anuncia. */
export function Aviso({ id, error }: { id: string; error?: string }) {
  return <div className="al-vivo" id={id} aria-live="polite">{error && <p className="al-pista al-err al-despl">{error}</p>}</div>;
}

export function PantallaCodigo({ paso, email, onCambiarEmail, error, reintentando, onReintentar, captcha, children }: {
  paso: Paso; email: string; onCambiarEmail: () => void;
  error: string; reintentando: boolean; onReintentar: () => void; captcha: ReactNode;
  /** `<OtpVerificacion apariencia="alta">`, ya conectado: el mismo que /login y Network. */
  children: ReactNode;
}) {
  return (
    <div className={clasePaso(paso)}>
      <Titulo sub={<>
        Hemos enviado un código a <b className="al-corta">{email}</b>.{' '}
        <button type="button" className="al-enlace" onClick={onCambiarEmail}>Cambiar email</button>
      </>}>Revisa tu correo</Titulo>
      {children}
      <div>
        <div className="al-vivo" aria-live="polite">
          {error && (
            <div className="al-junto">
              <p className="al-aviso-error">{error}</p>
              {/* El email ya está verificado: reintentar es repetir `dbCreateStudio` (idempotente), nunca pedir otro código. */}
              <button type="button" className="al-btn al-negro al-lleno" onClick={onReintentar} disabled={reintentando}>
                {reintentando && <span className="al-rueda" aria-hidden />}
                {reintentando ? 'Reintentando…' : 'Reintentar ahora'}
              </button>
            </div>
          )}
        </div>
        {captcha}
      </div>
    </div>
  );
}

/**
 * «… ya existe». Sin plan pasa sola a la bienvenida (lo hace quien la pinta); si el
 * panel tarda, a los 6 s sale un enlace para no dejar a nadie mirando. Con un plan
 * elegido se para: seguir al pago lo decide ella.
 */
export function PantallaCreada({ paso, nombre, slug, plan, preparando = false }: {
  paso: Paso; nombre: string; slug?: string; plan: { nombre: string; pago: string } | null;
  /** Ya en el panel, esperando a que cargue. */
  preparando?: boolean;
}) {
  // Esta pantalla no se pinta nunca en el servidor con enlaces: sale al crear el estudio.
  const bienvenida = puertaDeLaBienvenida(typeof navigator === 'undefined' ? null : navigator.userAgent);
  return (
    <div className={clasePaso(paso)}>
      <div className="al-hecha" role="status">
        <CheckVerde />
        <div>
          <h1 className="al-tit" tabIndex={-1} data-titulo="">{nombre || 'Tu estudio'} ya existe</h1>
          {slug && <p className="al-sub al-corta">tentare.app/portal/{slug}</p>}
          {preparando && <p className="al-sub">Preparando tu panel…</p>}
        </div>
        {!plan && !preparando && <p className="al-sigue"><a href={bienvenida}>Seguir</a></p>}
      </div>
      {plan && (
        <div className="al-junto">
          <p className="al-sub" style={{ textAlign: 'center' }}>Elegiste el plan {plan.nombre}. Lo activas ahora y luego terminas de configurarlo.</p>
          <a className="al-btn al-negro al-lleno" href={plan.pago}>Seguir al pago</a>
          <a className="al-btn al-claro al-lleno" href={bienvenida}>Configurar mi estudio primero</a>
        </div>
      )}
    </div>
  );
}
