'use client';

// ─────────────────────────────────────────────────────────────────────────────
// Las siete pantallas de la bienvenida del alta (maqueta aprobada por el fundador
// el 26-dic-2026): dónde está, cuándo abre, de dónde vienen los clientes, la marca,
// las felicidades, los primeros pasos y la sala. Una pregunta por pantalla y la app
// del estudio al lado, llenándose.
//
// Solo pintan. Qué se guarda y qué se dice si falla, en ../logica-pasos.ts; en qué
// orden van, en bienvenida-foco.tsx.
// ─────────────────────────────────────────────────────────────────────────────

import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { PALETAS_CON_DE_SERIE, paletaDeColor } from '@/lib/apariencia/paletas';
import { ORIGENES, PROGRAMAS, deSuPrograma, ordenDeVias, primerosPasosConLoSuyo, viaRecomendada, type Via } from '@/lib/alta/bienvenida-nueva';
import {
  DIAS_ALTA, HORARIOS_ALTA, PRECIO_CADENA_MES, TOTALES_SEDES, esCanarias, fraseHorario, otrasSedes, textoProvincia, tituloDonde,
  type DatosDonde, type Sedes,
} from '@/lib/alta/tu-estudio';
import { provinciaDeCp } from '@/lib/geo/provincias';
import { PLANTILLA_CLIENTAS, PLANTILLA_HORARIO } from '@/lib/importar-plantillas';
import { OPCIONES_FOCO } from '@/lib/onboarding/asistente-rapido';
import { uid } from '@/lib/utils';
import { AVISO_CANARIAS } from '../zona-horaria-fija';
import { descargarPlantilla, type useAyuda, type useCuando, type useDonde, type useImportar, type useMarca } from '../logica-pasos';
import { enElEje, horaCorta, Logo } from './escena-alta';
import { Atras, casilla, CheckVerde, ErrorAlta, flechas, IconoOk, Seguir, Titulo } from './piezas-alta';
import { Aviso } from './registro';
import type { Paso } from './use-paso';

/** Lo que recibe cada pantalla: cómo entra y si se está saliendo al panel (entonces no se toca nada más). */
interface Comun { paso: Paso; saliendo: boolean }

function Pantalla({ paso, onSeguir, children }: { paso: Paso; onSeguir: () => void; children: ReactNode }) {
  const enviar = (e: FormEvent) => { e.preventDefault(); onSeguir(); };
  return <form className={`al-paso${paso.fase ? ` al-${paso.fase}` : ''}`} noValidate onSubmit={enviar}>{children}</form>;
}

// ── Estudio ──────────────────────────────────────────────────────────────────

export function PantallaEstudio({ paso, saliendo, donde, sedes, onSedes, onSeguir }: Comun & {
  donde: ReturnType<typeof useDonde>; sedes: Sedes; onSedes: (s: Sedes) => void; onSeguir: () => void;
}) {
  const id = useId();
  const varias = sedes.tipo === 'varias';
  const campo = (k: keyof DatosDonde) => ({
    id: `${id}-${k}`, className: 'al-ent', value: donde.datos[k], onChange: (e: { target: { value: string } }) => donde.cambiar(k, e.target.value),
    onBlur: () => donde.salirDe(k), 'aria-invalid': !!donde.ver(k), 'aria-describedby': `${id}-${k}-e`,
  });
  async function seguir() {
    if (saliendo) return;
    const { ok, campo: falta } = await donde.guardar();
    if (falta) document.getElementById(`${id}-${falta}`)?.focus();
    if (ok) onSeguir();
  }
  return (
    <Pantalla paso={paso} onSeguir={() => void seguir()}>
      <Titulo sub="Con tu dirección, tu app enseña tu ciudad y cómo llegar. Si prefieres, la pones luego.">{tituloDonde(sedes)}</Titulo>
      <div className="al-campo">
        <label htmlFor={`${id}-nombre`}>Cómo te llamas</label>
        <input {...campo('nombre')} placeholder="Tu nombre" autoComplete="given-name" enterKeyHint="next" maxLength={80} />
        <Aviso id={`${id}-nombre-e`} error={donde.ver('nombre')} />
      </div>
      <div className="al-campo">
        <label htmlFor={`${id}-direccion`}>Dirección <span className="al-opc">Opcional</span></label>
        <input {...campo('direccion')} placeholder="Calle y número" autoComplete="address-line1" enterKeyHint="next" maxLength={200} />
        <Aviso id={`${id}-direccion-e`} error={donde.ver('direccion')} />
      </div>
      <div className="al-campo">
        <div className="al-dos">
          <div className="al-campo">
            <label htmlFor={`${id}-codigoPostal`}>Código postal <span className="al-opc">Opcional</span></label>
            <input {...campo('codigoPostal')} placeholder="28003" inputMode="numeric" autoComplete="postal-code" enterKeyHint="next" maxLength={5} />
          </div>
          <div className="al-campo">
            <label htmlFor={`${id}-ciudad`}>Ciudad <span className="al-opc">Opcional</span></label>
            <input {...campo('ciudad')} placeholder="Madrid" autoComplete="address-level2" enterKeyHint="done" maxLength={100} />
          </div>
        </div>
        <Aviso id={`${id}-codigoPostal-e`} error={donde.ver('codigoPostal')} />
        <Aviso id={`${id}-ciudad-e`} error={donde.ver('ciudad')} />
        {provinciaDeCp(donde.datos.codigoPostal) && <p className="al-pista al-despl" data-testid="provincia">{textoProvincia(donde.datos.codigoPostal)}</p>}
        {esCanarias(donde.datos.codigoPostal) && <p className="al-gris al-nota al-amarillo al-despl" role="note" data-testid="aviso-canarias">{AVISO_CANARIAS}</p>}
      </div>
      <div className="al-junto">
        <p className="al-rot" id={`${id}-sedes`}>¿Tienes varias sedes?</p>
        <div className="al-segm" role="radiogroup" aria-labelledby={`${id}-sedes`} onKeyDown={flechas}>
          <button type="button" role="radio" aria-checked={!varias} onClick={() => onSedes({ tipo: 'una' })}>Solo esta</button>
          <button type="button" role="radio" aria-checked={varias} onClick={() => { if (!varias) onSedes({ tipo: 'varias', total: 3 }); }}>Varias</button>
          <i className="al-pastilla" style={{ translate: varias ? '100% 0' : '0 0' }} aria-hidden />
        </div>
        {varias && (
          <div className="al-gris al-despl" data-testid="bloque-sedes">
            <p className="al-rot" id={`${id}-total`}>¿Cuántas en total?</p>
            <div className="al-chips" role="radiogroup" aria-labelledby={`${id}-total`} onKeyDown={flechas}>
              {TOTALES_SEDES.map(n => (
                <button key={n} type="button" role="radio" className="al-chip" aria-checked={sedes.total === n} onClick={() => onSedes({ tipo: 'varias', total: n })}>
                  {n >= 5 ? '5 o más' : n}
                </button>
              ))}
            </div>
            <p className="al-que-cadena">
              <b>Ahora montamos la primera</b>, entera y gratis. {sedes.total === 2 ? 'La otra se abre' : `Las otras ${otrasSedes(sedes.total)} se abren`} desde este mismo
              panel con el plan Cadena: {PRECIO_CADENA_MES}{'\u00a0'}€/mes, una sola suscripción para todas. No hace falta decidirlo hoy.
            </p>
          </div>
        )}
      </div>
      <ErrorAlta>{donde.error}</ErrorAlta>
      <div className="al-nav"><div className="al-nav-der"><Seguir type="submit" guardando={donde.trabajando} disabled={saliendo}>Seguir</Seguir></div></div>
    </Pantalla>
  );
}

// ── Horario ──────────────────────────────────────────────────────────────────

export function PantallaHorario({ paso, saliendo, cuando, onAtras, onSeguir }: Comun & {
  cuando: ReturnType<typeof useCuando>; onAtras: () => void; onSeguir: () => void;
}) {
  const id = useId();
  const elegido = HORARIOS_ALTA.findIndex(h => h.id === cuando.horario);
  const esOtro = cuando.horario === 'otro';
  const ocupado = cuando.trabajando || saliendo;
  return (
    <Pantalla paso={paso} onSeguir={() => { if (!ocupado) void cuando.guardar().then(ok => { if (ok) onSeguir(); }); }}>
      <Titulo sub="Es la franja que enseña tu calendario. La afinas por día cuando quieras, en Configuración.">Cuándo abre tu estudio</Titulo>
      <div className="al-junto" role="radiogroup" aria-label="Horario" onKeyDown={flechas}>
        <div className="al-rej">
          {HORARIOS_ALTA.map(h => {
            const eje = enElEje(h);
            return (
              <button key={h.id} type="button" role="radio" className="al-op" aria-checked={cuando.horario === h.id} onClick={() => cuando.setHorario(h.id)}>
                <b>{h.nombre}</b><span>{horaCorta(h.apertura)} – {horaCorta(h.cierre)}</span>
                <span className="al-franja" aria-hidden><i style={{ left: `${eje.desde}%`, width: `${eje.largo}%` }} /></span>
              </button>
            );
          })}
          {elegido >= 0 && <i className="al-sel" style={{ translate: casilla(elegido) }} aria-hidden />}
        </div>
        <button type="button" role="radio" className="al-op" aria-checked={esOtro} onClick={() => cuando.setHorario('otro')}><b>Otro horario</b></button>
      </div>
      {esOtro && (
        <div className="al-gris al-mitades al-despl">
          <div className="al-campo">
            <label htmlFor={`${id}-ap`}>Abre a las</label>
            <input id={`${id}-ap`} type="time" step={900} className="al-ent" value={cuando.otro.apertura} onChange={e => cuando.setOtro(o => ({ ...o, apertura: e.target.value }))} />
          </div>
          <div className="al-campo">
            <label htmlFor={`${id}-ci`}>Cierra a las</label>
            <input
              id={`${id}-ci`} type="time" step={900} className="al-ent" value={cuando.otro.cierre} onChange={e => cuando.setOtro(o => ({ ...o, cierre: e.target.value }))}
              aria-invalid={!!cuando.errores.horario} aria-describedby={`${id}-h`}
            />
          </div>
        </div>
      )}
      <Aviso id={`${id}-h`} error={cuando.errores.horario} />
      <div className="al-junto">
        <p className="al-rot" id={`${id}-dias`}>Días que abres</p>
        <div className="al-dias" role="group" aria-labelledby={`${id}-dias`}>
          {DIAS_ALTA.map((d, i) => (
            <button key={d.nombre} type="button" className="al-dia" aria-pressed={cuando.dias[i]} aria-label={d.nombre} onClick={() => cuando.alternarDia(i)}>{d.letra}</button>
          ))}
        </div>
        <p className={`al-pista${cuando.errores.dias ? ' al-err' : ''}`} aria-live="polite" data-testid="resumen-semana">
          {cuando.errores.dias ? 'Elige al menos un día.' : fraseHorario(cuando.dias, cuando.franja)}
        </p>
      </div>
      <ErrorAlta>{cuando.error}</ErrorAlta>
      <div className="al-nav">
        <Atras onClick={onAtras} disabled={ocupado} />
        <div className="al-nav-der">
          <Seguir type="submit" guardando={cuando.trabajando} disabled={saliendo || !cuando.franja || !!cuando.errores.dias}>Seguir</Seguir>
        </div>
      </div>
    </Pantalla>
  );
}

// ── Clientes ─────────────────────────────────────────────────────────────────

const VIAS: Record<Via, { nombre: string; que: (deSu: string) => string }> = {
  programa: { nombre: 'Desde otro programa', que: deSu => `Te decimos qué archivo sacar${deSu} y lo traes tal cual.` },
  magia: { nombre: 'Migración Mágica', que: () => 'Sube lo que tengas, en CSV o Excel. Ves el plan antes de importar y se puede deshacer.' },
  plantilla: { nombre: 'Con nuestra plantilla', que: () => 'La descargas, la rellenas y la subes. Si una fila no vale, te decimos cuál y por qué.' },
};

export function PantallaClientes({ paso, saliendo, clientes, via, onVia, onAtras, onSeguir }: Comun & {
  clientes: ReturnType<typeof useImportar>; via: Via | null; onVia: (v: Via | null) => void; onAtras: () => void; onSeguir: () => void;
}) {
  const id = useId();
  const [todas, setTodas] = useState(false);
  const { origen, programa } = clientes;
  const elegido = ORIGENES.findIndex(o => o.id === origen);
  const puedeSeguir = !!origen && (origen !== 'programa' || !!programa);
  const suya = via ?? viaRecomendada(origen);
  const ocupado = clientes.trabajando || saliendo;
  return (
    <Pantalla paso={paso} onSeguir={() => { if (!ocupado && puedeSeguir) void clientes.guardar().then(ok => { if (ok) onSeguir(); }); }}>
      <Titulo sub="Dinos de dónde vienes y lo dejamos preparado para traerlo todo al final.">¿Con qué lo llevas ahora?</Titulo>
      <div className="al-rej" role="radiogroup" aria-label="¿Con qué lo llevas ahora?" onKeyDown={flechas}>
        {ORIGENES.map(o => (
          <button key={o.id} type="button" role="radio" className="al-op" aria-checked={origen === o.id} onClick={() => { clientes.elegirOrigen(o.id); onVia(null); setTodas(false); }}>
            <b>{o.etiqueta}</b>
          </button>
        ))}
        {elegido >= 0 && <i className="al-sel" style={{ translate: casilla(elegido) }} aria-hidden />}
      </div>
      {origen === 'programa' && (
        <div className="al-junto al-despl">
          <p className="al-rot" id={`${id}-p`}>Tu programa</p>
          <div className="al-chips" role="radiogroup" aria-labelledby={`${id}-p`} onKeyDown={flechas}>
            {PROGRAMAS.map(p => (
              <button key={p.valor} type="button" role="radio" className="al-chip" aria-checked={programa === p.valor} onClick={() => clientes.elegirPrograma(p.valor)}>{p.etiqueta}</button>
            ))}
          </div>
        </div>
      )}
      {puedeSeguir && origen !== 'cero' && suya && (
        <div className="al-junto al-despl">
          <p className="al-rot" id={`${id}-v`}>¿Cómo los traes?</p>
          <div className="al-junto" role="radiogroup" aria-labelledby={`${id}-v`} onKeyDown={flechas}>
            {(todas ? ordenDeVias(origen) : [suya]).map(v => (
              <button key={v} type="button" role="radio" className="al-op" aria-checked={suya === v} data-testid={`via-${v}`} onClick={() => onVia(v)}>
                <b>{VIAS[v].nombre}</b><span>{VIAS[v].que(deSuPrograma(origen, programa))}</span>
              </button>
            ))}
          </div>
          {suya === 'plantilla' && (
            <div className="al-chips al-despl">
              <button type="button" className="al-btn al-claro al-chico" onClick={() => descargarPlantilla(PLANTILLA_CLIENTAS)}>Descargar la de clientes</button>
              <button type="button" className="al-btn al-claro al-chico" onClick={() => descargarPlantilla(PLANTILLA_HORARIO)}>Descargar la de horario</button>
            </div>
          )}
          <p className="al-pista al-entre">
            <span>Tu programa anterior puede seguir mientras tanto.</span>
            {!todas && <button type="button" className="al-enlace" onClick={() => setTodas(true)}>Otras formas</button>}
          </p>
        </div>
      )}
      {origen === 'cero' && (
        <p className="al-gris al-nota al-despl" role="status">
          Tus clientes se darán de alta al reservar con tu enlace. Si un día quieres traer una lista, está en Clientes › Importar.
        </p>
      )}
      <ErrorAlta>{clientes.error}</ErrorAlta>
      <div className="al-nav">
        <Atras onClick={onAtras} disabled={ocupado} />
        <div className="al-nav-der">
          {/* La respuesta es lo de menos: por «Más tarde» se pasa aunque no se haya podido guardar. */}
          <button type="button" className="al-txt" disabled={ocupado} onClick={() => void clientes.guardar().then(onSeguir)}>Más tarde</button>
          {puedeSeguir && <Seguir type="submit" className="al-despl" guardando={clientes.trabajando} disabled={saliendo}>Seguir</Seguir>}
        </div>
      </div>
    </Pantalla>
  );
}

// ── Marca ────────────────────────────────────────────────────────────────────

export function PantallaMarca({ paso, saliendo, marca, logoUrl, onAtras, onTerminar }: Comun & {
  marca: ReturnType<typeof useMarca>; logoUrl: string | null | undefined; onAtras: () => void; onTerminar: () => void;
}) {
  const id = useId();
  const [nombreAbierto, setNombreAbierto] = useState(false);
  const ocupado = marca.trabajando || marca.subiendo || saliendo;
  const color = marca.valido ? marca.color : marca.publicado?.primary ?? PALETAS_CON_DE_SERIE[0].color;
  const paleta = marca.valido ? paletaDeColor(marca.color) : undefined;
  const propone = marca.delLogo && marca.delLogo.toLowerCase() !== color.toLowerCase() ? marca.delLogo : null;
  const abierto = nombreAbierto || !!marca.errorNombre;
  return (
    <Pantalla paso={paso} onSeguir={() => { if (!ocupado) void marca.guardar().then(ok => { if (ok) onTerminar(); }); }}>
      <Titulo sub="Tus clientes ven tu nombre, tu logo y tu color.">Que se vea tu estudio</Titulo>
      <div className="al-logo-fila">
        <div className="al-av al-muestra" style={{ backgroundColor: color, color: marca.contraste?.texto ?? '#ffffff' }}>
          <Logo nombre={marca.nombre} logoUrl={logoUrl} alt="Tu logo" />
        </div>
        <div className="al-junto">
          <div className="al-chips">
            <label className="al-btn al-claro al-chico al-subir" aria-disabled={ocupado}>
              {marca.subiendo && <span className="al-rueda" aria-hidden />}
              {marca.subiendo ? 'Guardando…' : logoUrl ? 'Cambiar logo' : 'Subir logo'}
              <input
                type="file" accept="image/png,image/jpeg,image/webp" disabled={ocupado} aria-describedby={`${id}-logo`}
                onChange={e => { void marca.elegirLogo(e.target.files?.[0]); e.target.value = ''; }}
              />
            </label>
            {logoUrl && <button type="button" className="al-txt" disabled={ocupado} onClick={() => void marca.quitarLogo()}>Quitar</button>}
          </div>
          <p className={`al-pista${marca.errorLogo ? ' al-err' : ''}`} id={`${id}-logo`} aria-live="polite">
            {marca.errorLogo ?? 'PNG, JPG o WebP, hasta 2 MB. Mejor cuadrado.'}
          </p>
        </div>
      </div>
      <div className="al-junto">
        <div className="al-titulo-fila">
          <p className="al-rot" id={`${id}-color`}>Tu color</p>
          {propone && (
            <button type="button" className="al-chip al-despl" onClick={() => marca.elegirColor(propone)}><i style={{ background: propone }} aria-hidden />El de tu logo</button>
          )}
        </div>
        <div className="al-colores" role="radiogroup" aria-labelledby={`${id}-color`} onKeyDown={flechas}>
          {PALETAS_CON_DE_SERIE.map(p => (
            <button
              key={p.nombre} type="button" role="radio" className="al-color" style={{ backgroundColor: p.color }} aria-checked={paleta?.nombre === p.nombre}
              aria-label={p.nombre} title={p.nombre} onClick={() => marca.elegirColor(p.color)}
            />
          ))}
          <label className={`al-color al-arcoiris${marca.valido && !paleta ? ' al-si' : ''}`} title="Elegir otro color">
            <input type="color" value={color.toLowerCase()} onChange={e => marca.elegirColor(e.target.value)} aria-label="Elegir otro color" />
          </label>
        </div>
        <div className="al-hex">
          <input
            className="al-ent" value={marca.color} maxLength={7} autoComplete="off" spellCheck={false} aria-label="Código del color, por ejemplo #2F6F8F"
            aria-invalid={!!marca.color && !marca.valido}
            onChange={e => { const v = e.target.value.trim(); marca.elegirColor(/^[0-9a-f]{6}$/i.test(v) ? `#${v}` : v); }}
          />
          <p className="al-pista" aria-live="polite" data-testid="contraste">
            {marca.sinTema && !marca.color
              ? 'No hemos podido leer tu color de ahora: lo puedes cambiar luego en Configuración › Marca.'
              : marca.valido && <><b>{paleta?.nombre ?? 'Tu color'}</b><span>{marca.contraste?.frase}</span></>}
          </p>
        </div>
      </div>
      {abierto ? (
        <div className="al-campo al-despl">
          <label htmlFor={`${id}-nombre`}>Nombre que verán tus clientes</label>
          <input
            id={`${id}-nombre`} className="al-ent" value={marca.nombre} maxLength={120} autoComplete="organization" autoFocus={nombreAbierto}
            onChange={e => marca.escribirNombre(e.target.value)} aria-invalid={!!marca.errorNombre} aria-describedby={`${id}-nombre-e`}
          />
          <Aviso id={`${id}-nombre-e`} error={marca.errorNombre ?? undefined} />
        </div>
      ) : (
        <p className="al-veran">
          <span>Te verán como <b>{marca.nombre.trim() || 'Tu estudio'}</b></span>
          <button type="button" className="al-enlace" onClick={() => setNombreAbierto(true)}>Cambiar</button>
        </p>
      )}
      <ErrorAlta>{marca.error}</ErrorAlta>
      <div className="al-nav">
        <Atras onClick={onAtras} disabled={ocupado} />
        <div className="al-nav-der">
          <button type="button" className="al-txt" disabled={ocupado} onClick={() => { marca.descartar(); onTerminar(); }}>Más tarde</button>
          <Seguir type="submit" guardando={marca.trabajando} disabled={marca.subiendo || saliendo}>Terminar</Seguir>
        </div>
      </div>
    </Pantalla>
  );
}

// ── Felicidades ──────────────────────────────────────────────────────────────

export function PantallaFelicidades({ paso, saliendo, nombre, estudio, logros, onSeguir }: Comun & {
  nombre: string; estudio: string; logros: string[]; onSeguir: () => void;
}) {
  const primero = nombre.trim().split(/\s+/)[0];
  return (
    <Pantalla paso={paso} onSeguir={onSeguir}>
      <div className="al-hecha al-gran" role="status">
        <CheckVerde />
        <Titulo sub={`${estudio} ya está en Tentare.`}>{primero ? `¡Felicidades, ${primero}!` : '¡Felicidades!'}</Titulo>
      </div>
      <ul className="al-logros" data-testid="logros">
        {logros.map(l => <li key={l}><IconoOk lado={11} /><span>{l}</span></li>)}
      </ul>
      <div className="al-nav"><Seguir type="submit" className="al-ancho" disabled={saliendo}>Seguir</Seguir></div>
    </Pantalla>
  );
}

// ── Primeros pasos ───────────────────────────────────────────────────────────

export function PantallaPrimerosPasos({ paso, saliendo, ayuda, pasos, onAtras, onSeguir }: Comun & {
  ayuda: ReturnType<typeof useAyuda>; pasos: ReturnType<typeof primerosPasosConLoSuyo>; onAtras: () => void; onSeguir: () => void;
}) {
  const id = useId();
  const ocupado = ayuda.trabajando || saliendo;
  return (
    <Pantalla paso={paso} onSeguir={() => { if (!ocupado) void ayuda.guardar().then(ok => { if (ok) onSeguir(); }); }}>
      <Titulo sub="Lo que falta para tu primera reserva, en este orden. También te espera en tu panel.">Ahora, tus primeros pasos</Titulo>
      <ol className="al-lis" data-testid="primeros-pasos-alta">
        {pasos.map((p, i) => (
          <li key={p.titulo}>
            <span className="al-num" aria-hidden>{i + 1}</span>
            <div className="al-que"><div><b>{p.titulo}</b><span>{p.cuanto}</span></div><p>{p.que}</p></div>
          </li>
        ))}
      </ol>
      <div className="al-junto">
        <p className="al-rot" id={`${id}-a`}>¿En qué te podemos ayudar? <span className="al-opc">Opcional</span></p>
        <div className="al-chips" role="group" aria-labelledby={`${id}-a`} data-testid="opciones-foco">
          {OPCIONES_FOCO.map(o => {
            const si = ayuda.elegidas.includes(o);
            return <button key={o} type="button" className="al-chip" aria-pressed={si} onClick={() => ayuda.alternar(o)}><span aria-hidden>{si ? '✓' : '+'}</span>{o}</button>;
          })}
        </div>
      </div>
      <ErrorAlta>{ayuda.error}</ErrorAlta>
      <div className="al-nav">
        <Atras onClick={onAtras} disabled={ocupado} />
        <Seguir type="submit" className="al-ancho" guardando={ayuda.trabajando} disabled={saliendo}>Crear mi sala</Seguir>
      </div>
    </Pantalla>
  );
}

// ── Tu sala ──────────────────────────────────────────────────────────────────

/** El `id` es suyo desde que aparece en la pantalla, no desde que se guarda; `creada`: ya existe en el estudio. */
export interface FilaSala { id: string; nombre: string; plazas: number; creada?: boolean }

export const salaNueva = (n: number): FilaSala => ({ id: `sala-${uid()}`, nombre: `Sala ${n}`, plazas: 8 });

export const SALAS_MAX = 4;
export const PLAZAS_MAX = 60;

export function PantallaSala({ paso, saliendo, salas, onSalas, guardando, error, onAtras, onSeguir }: Comun & {
  salas: FilaSala[]; onSalas: (f: (s: FilaSala[]) => FilaSala[]) => void; guardando: boolean; error: { id?: string; texto: string } | null;
  onAtras: () => void; onSeguir: () => void;
}) {
  const campo = useId();
  const [tocadas, setTocadas] = useState<ReadonlySet<string>>(new Set());
  const ocupado = guardando || saliendo;
  const cambiar = (id: string, cambios: Partial<FilaSala>) => onSalas(s => s.map(x => (x.id === id ? { ...x, ...cambios } : x)));
  const plazas = (s: FilaSala, mas: number) => {
    setTocadas(t => new Set(t).add(s.id));
    cambiar(s.id, { plazas: Math.min(PLAZAS_MAX, Math.max(1, s.plazas + mas)) });
  };
  return (
    <Pantalla paso={paso} onSeguir={() => { if (!ocupado) onSeguir(); }}>
      <Titulo sub="El espacio donde das clase y cuántas personas caben. Si solo tienes una, déjala así.">Tu sala</Titulo>
      <div className="al-grupo">
        {salas.map((s, i) => {
          const mal = error?.id === s.id ? error.texto : undefined;
          return (
            <div key={s.id} className={`al-junto${i ? ' al-despl' : ''}`} role="group" aria-label={`Sala ${i + 1}`}>
              <div className="al-sala">
                <div className="al-campo">
                  <label htmlFor={`${campo}-${s.id}`}>Nombre</label>
                  <input
                    id={`${campo}-${s.id}`} className="al-ent" value={s.nombre} placeholder={`Sala ${i + 1}`} autoComplete="off" maxLength={60}
                    onChange={e => cambiar(s.id, { nombre: e.target.value })} aria-invalid={!!mal} aria-describedby={`${campo}-${s.id}-e`}
                  />
                </div>
                <div className="al-campo">
                  <span className="al-rot">Plazas</span>
                  <div className="al-mando">
                    <button type="button" aria-label="Una plaza menos" disabled={s.plazas <= 1} onClick={() => plazas(s, -1)}>−</button>
                    <output aria-live="polite" style={tocadas.has(s.id) ? { animation: `al-toque-${s.plazas % 2 ? 'a' : 'b'} 420ms var(--al-muelle)` } : undefined}>{s.plazas}</output>
                    <button type="button" aria-label="Una plaza más" disabled={s.plazas >= PLAZAS_MAX} onClick={() => plazas(s, 1)}>+</button>
                  </div>
                </div>
              </div>
              <Aviso id={`${campo}-${s.id}-e`} error={mal} />
              {/* La que ya existe se borra en Configuración: aquí solo se quita lo que aún no se ha creado. */}
              {i > 0 && !s.creada && <button type="button" className="al-txt al-txt-margen" disabled={ocupado} onClick={() => onSalas(x => x.filter(y => y.id !== s.id))}>Quitar esta sala</button>}
            </div>
          );
        })}
      </div>
      {salas.length < SALAS_MAX && (
        <button
          type="button" className="al-btn al-claro al-chico" disabled={ocupado}
          onClick={() => onSalas(x => [...x, salaNueva(x.length + 1)])}
        >
          Añadir otra sala
        </button>
      )}
      <ErrorAlta>{error && !error.id ? error.texto : null}</ErrorAlta>
      <div className="al-nav">
        <Atras onClick={onAtras} disabled={ocupado} />
        <Seguir type="submit" className="al-ancho" guardando={ocupado}>Crear mi primera clase</Seguir>
      </div>
    </Pantalla>
  );
}
