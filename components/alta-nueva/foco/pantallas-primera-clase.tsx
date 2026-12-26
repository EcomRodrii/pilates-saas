'use client';

// ─────────────────────────────────────────────────────────────────────────────
// Las seis preguntas de «Tu primera clase» con el marco del alta: qué clase es,
// cuándo, quién la da y dónde, cuánto cuesta, cómo se paga y publicar. La app de
// al lado enseña la clase según se escribe.
//
// Solo pintan. Qué vale, qué se crea y qué se dice si falla, en
// ../use-primera-clase.ts y lib/alta/primera-clase.ts; en qué orden van, en
// primera-clase-foco.tsx.
// ─────────────────────────────────────────────────────────────────────────────

import { useState } from 'react';
import { DIAS_ALTA } from '@/lib/alta/tu-estudio';
import { DURACIONES_PRIMERA_CLASE, MAX_PLAZAS, TIPOS_PRIMERA_CLASE, nombreDelDia, type Venta } from '@/lib/alta/primera-clase';
import { finConDuracion } from '@/lib/calendario/nueva-clase';
import { AVISO_ONLINE_SIN_STRIPE, COBROS, VENTAS, type Campo, type PrimeraClaseLogica } from '../use-primera-clase';
import { horaCorta } from './escena-alta';
import { Atras, Aviso, ErrorAlta, flechas, Interruptor, Pantalla, Segmento, Seguir, Titulo } from './piezas-alta';
import type { Paso } from './use-paso';

export interface PropsPregunta {
  clase: PrimeraClaseLogica;
  paso: Paso;
  /** El `id` de cada campo: quien ordena las pantallas lleva el foco al que falta. */
  id: (c: Campo | string) => string;
  onAtras: () => void;
  onSeguir: () => void;
}

const COMO_SE_VENDE: Record<Venta, string> = {
  suelta: 'Se paga cada clase.',
  bono: 'Varias clases, pagadas por adelantado.',
  cuota: 'Un precio al mes.',
};

function Campos({ clase, campo, id, rotulo, ayuda, valor, onCambio, grande, ...resto }: Pick<PropsPregunta, 'clase' | 'id'> & {
  campo: Campo; rotulo: string; ayuda?: string; valor: string; onCambio: (v: string) => void;
  maxLength?: number; placeholder?: string; autoComplete?: string; type?: string; step?: number; inputMode?: 'numeric';
  /** Más grande que los demás. El panel deja en 16 px los campos al tacto, menos los que llevan `data-campo-grande`. */
  grande?: boolean;
}) {
  const mal = clase.ver(campo);
  const delServidor = clase.errorEn === campo;
  return (
    <div className="al-campo">
      <label htmlFor={id(campo)}>{rotulo}</label>
      <input
        autoComplete="off" {...resto} id={id(campo)} className={`al-ent${grande ? ' al-gr' : ''}`} data-campo-grande={grande || undefined} value={valor} onChange={e => onCambio(e.target.value)}
        onBlur={() => clase.tocar(campo)} aria-invalid={!!mal || delServidor} aria-describedby={`${id(campo)}-e ${id(campo)}-s${ayuda ? ` ${id(campo)}-a` : ''}`}
      />
      <Aviso id={`${id(campo)}-e`} error={mal} />
      <DelServidor clase={clase} id={id} campo={campo} />
      {ayuda && !mal && !delServidor && <p className="al-pista" id={`${id(campo)}-a`}>{ayuda}</p>}
    </div>
  );
}

/** Lo que ha dicho el servidor al publicar, junto a lo que hay que corregir: el foco va al campo y se lo lee. */
function DelServidor({ clase, id, campo }: Pick<PropsPregunta, 'clase' | 'id'> & { campo: Campo }) {
  return clase.errorEn === campo ? <p className="al-aviso-error" id={`${id(campo)}-s`} data-testid="error-guardar">{clase.error}</p> : null;
}

export function PreguntaClase({ clase, paso, id, onSeguir }: PropsPregunta) {
  const { form } = clase;
  return (
    <Pantalla paso={paso} onSeguir={onSeguir}>
      <Titulo sub="Elige el tipo y ponle nombre. Lo demás ya viene puesto.">¿Qué clase vas a dar?</Titulo>
      <div className="al-campo">
        <span className="al-rot" id={id('tipo')}>Tipo de clase</span>
        <Segmento etiqueta={id('tipo')} opciones={TIPOS_PRIMERA_CLASE.map(t => ({ valor: t, texto: t }))} valor={form.tipo} onElegir={clase.elegirTipo} />
      </div>
      <Campos
        clase={clase} id={id} campo="nombre" rotulo="Nombre de la clase" valor={form.nombre} onCambio={nombre => clase.cambiar({ nombre })}
        maxLength={60} placeholder="Ej. Reformer iniciación" ayuda="Así sale en tu app. Puedes añadir el nivel: «para principiantes», «intermedio»."
      />
      <div className="al-campo">
        <span className="al-rot" id={id('duracion')}>Duración</span>
        <Segmento
          etiqueta={id('duracion')} opciones={DURACIONES_PRIMERA_CLASE.map(d => ({ valor: d, texto: `${d} min` }))}
          valor={form.duracion} onElegir={duracion => clase.cambiar({ duracion })}
        />
      </div>
      <div className="al-nav"><Seguir type="submit" className="al-ancho">Seguir</Seguir></div>
    </Pantalla>
  );
}

/** La letra del día, con la semana del calendario (X = miércoles). */
const letraDe = (fecha: string) => DIAS_ALTA.find(d => d.nombre.toLowerCase() === nombreDelDia(fecha))?.letra ?? '';

export function PreguntaCuando({ clase, paso, id, onAtras, onSeguir }: PropsPregunta) {
  const { form, dias } = clase;
  const elegido = dias.find(d => d.fecha === form.fecha);
  const fin = finConDuracion(form.hora, form.duracion);
  const malDia = clase.ver('fecha');
  return (
    <Pantalla paso={paso} onSeguir={onSeguir}>
      <Titulo sub="El día y la hora de la primera. Si se repite, lo dejamos listo.">¿Cuándo es?</Titulo>
      <div className="al-campo">
        <span className="al-rot" id={id('dia')}>Día</span>
        <div className="al-dias" role="radiogroup" aria-labelledby={id('dia')} onKeyDown={flechas}>
          {dias.map(d => (
            <button
              key={d.fecha} type="button" role="radio" className="al-dia al-fecha" aria-checked={d.fecha === form.fecha} aria-label={d.etiqueta}
              id={d.fecha === form.fecha ? id('fecha') : undefined} aria-describedby={d.fecha === form.fecha ? `${id('fecha')}-e ${id('fecha')}-s` : undefined}
              onClick={() => clase.cambiar({ fecha: d.fecha })}
            >
              <span>{letraDe(d.fecha)}</span><b>{Number(d.fecha.slice(8))}</b>
            </button>
          ))}
        </div>
        <Aviso id={`${id('fecha')}-e`} error={malDia} />
        <DelServidor clase={clase} id={id} campo="fecha" />
        {!malDia && clase.errorEn !== 'fecha' && <p className="al-pista">{elegido?.etiqueta}</p>}
      </div>
      <Campos
        clase={clase} id={id} campo="hora" rotulo="Hora" valor={form.hora} onCambio={hora => clase.cambiar({ hora })} type="time" step={300} grande
        ayuda={fin && fin !== '23:59' ? `Termina a las ${horaCorta(fin)}.` : undefined}
      />
      <Interruptor titulo="Repetir cada semana" activo={form.semanal} onCambio={semanal => clase.cambiar({ semanal })}>
        Clase semanal: cada {elegido ? nombreDelDia(form.fecha) : 'semana'} a esta hora. La paras desde el calendario.
      </Interruptor>
      <Nav onAtras={onAtras} />
    </Pantalla>
  );
}

export function PreguntaDonde({ clase, paso, id, onAtras, onSeguir }: PropsPregunta) {
  const { form, yo } = clase;
  const [tocadas, setTocadas] = useState(false);
  const plazas = (n: number) => { setTocadas(true); clase.cambiar({ plazas: Math.min(MAX_PLAZAS, Math.max(1, form.plazas + n)) }); };
  return (
    <Pantalla paso={paso} onSeguir={onSeguir}>
      <Titulo sub="Tú, una sala y cuántas plazas tiene.">¿Quién la da y dónde?</Titulo>
      <div className="al-campo">
        <span className="al-rot" id={id('quien')}>Quién la da</span>
        <Segmento
          etiqueta={id('quien')} valor={form.quien} onElegir={quien => clase.cambiar({ quien })}
          opciones={[{ valor: 'yo', texto: yo ? `Yo (${yo})` : 'Yo' }, { valor: 'otra', texto: 'Otra persona' }] as const}
        />
      </div>
      {clase.pideNombre && (
        <div className="al-despl">
          <Campos
            clase={clase} id={id} campo="nombrePropio" rotulo="Cómo te llamas" valor={clase.nombrePropio} onCambio={clase.escribirNombrePropio}
            maxLength={80} autoComplete="given-name" placeholder="Tu nombre" ayuda="Para tu ficha de instructor: así sale en tu app."
          />
        </div>
      )}
      {form.quien === 'otra' && (
        <div className="al-despl">
          <Campos
            clase={clase} id={id} campo="otraPersona" rotulo="Nombre de quien la da" valor={form.otraPersona} onCambio={otraPersona => clase.cambiar({ otraPersona })}
            maxLength={80} placeholder="Ej. Marta" ayuda="Desde Equipo le pones su email y le mandas la invitación cuando quieras."
          />
        </div>
      )}
      <div className="al-junto">
        <div className="al-sala">
          <Campos clase={clase} id={id} campo="sala" rotulo="Sala" valor={form.sala} onCambio={sala => clase.cambiar({ sala })} maxLength={60} />
          <div className="al-campo" role="group" aria-labelledby={id('plazas-r')}>
            <span className="al-rot" id={id('plazas-r')}>Plazas</span>
            <div className="al-mando">
              <button type="button" aria-label="Una plaza menos" disabled={form.plazas <= 1} onClick={() => plazas(-1)}>−</button>
              <output
                aria-live="polite" data-testid="plazas"
                style={tocadas ? { animation: `al-toque-${form.plazas % 2 ? 'a' : 'b'} 420ms var(--al-muelle)` } : undefined}
              >
                {form.plazas}
              </output>
              <button type="button" id={id('plazas')} aria-label="Una plaza más" disabled={form.plazas >= MAX_PLAZAS} onClick={() => plazas(1)}>+</button>
            </div>
            <Aviso id={id('plazas-e')} error={clase.ver('plazas')} />
          </div>
        </div>
        <DelServidor clase={clase} id={id} campo="plazas" />
        <p className="al-pista">Si solo tienes una sala, déjala así. En plazas, cuántos clientes caben: las máquinas o esterillas que hay en ella.</p>
      </div>
      <Nav onAtras={onAtras} />
    </Pantalla>
  );
}

export function PreguntaPrecio({ clase, paso, id, onAtras, onSeguir }: PropsPregunta) {
  const { form, precio } = clase;
  const venta = VENTAS.find(v => v.id === form.venta) ?? VENTAS[0];
  const mal = precio.bloquea && clase.tocado('precio');
  // Sin escribirlo todavía, para qué es; un precio raro avisa y deja seguir (decisión del fundador).
  const texto = precio.estado === 'falta' && !mal ? 'Lo que paga el cliente.' : precio.texto;
  return (
    <Pantalla paso={paso} onSeguir={onSeguir}>
      <Titulo sub="Es lo único que no ponemos por ti.">¿Cuánto cuesta?</Titulo>
      {!form.gratis && (
        <div className="al-campo">
          <span className="al-rot" id={id('venta')}>Cómo la vendes</span>
          <Segmento etiqueta={id('venta')} opciones={VENTAS.map(v => ({ valor: v.id, texto: v.texto }))} valor={form.venta} onElegir={v => clase.cambiar({ venta: v })} />
          <p className="al-pista">{COMO_SE_VENDE[form.venta]}</p>
        </div>
      )}
      <div className="al-campo">
        {!form.gratis && (
          <>
            <label htmlFor={id('precio')}>{venta.etiquetaPrecio}</label>
            <div className="al-precio">
              <input
                id={id('precio')} className="al-ent" data-campo-grande inputMode="decimal" autoComplete="off" placeholder="Ej. 20,00" value={form.precio}
                onChange={e => clase.cambiar({ precio: e.target.value })} onBlur={() => clase.tocar('precio')} aria-invalid={mal || clase.errorEn === 'precio'} aria-describedby={`${id('precio-m')} ${id('precio')}-s`}
              />
              <span aria-hidden>€</span>
            </div>
          </>
        )}
        <div className="al-vivo" id={id('precio-m')} aria-live="polite">
          <p
            data-testid="mensaje-precio" data-estado={precio.estado}
            className={precio.estado === 'raro' ? 'al-gris al-nota al-amarillo' : `al-pista${mal ? ' al-err' : ''}`}
          >
            {texto}
          </p>
        </div>
        <DelServidor clase={clase} id={id} campo="precio" />
      </div>
      {!form.gratis && form.venta === 'bono' && (
        <div className="al-despl">
          <Campos
            clase={clase} id={id} campo="bonoClases" rotulo="Clases del bono" valor={form.bonoClases} onCambio={bonoClases => clase.cambiar({ bonoClases })}
            inputMode="numeric" maxLength={3}
          />
        </div>
      )}
      <Interruptor titulo="Esta clase es gratis" activo={form.gratis} onCambio={gratis => clase.cambiar({ gratis })}>Tus clientes la reservan sin pagar nada.</Interruptor>
      <Nav onAtras={onAtras} />
    </Pantalla>
  );
}

export function PreguntaCobro({ clase, paso, id, onAtras, onSeguir }: PropsPregunta) {
  const { form } = clase;
  return (
    <Pantalla paso={paso} onSeguir={onSeguir}>
      <Titulo sub="Al llegar al estudio o por la app, con tarjeta.">¿Cómo te pagan?</Titulo>
      <div className="al-grupo" role="radiogroup" aria-label="¿Cómo te pagan?" onKeyDown={flechas}>
        {COBROS.map(([valor, texto, que]) => (
          <button key={valor} type="button" role="radio" className="al-op al-op-gr" aria-checked={form.cobro === valor} onClick={() => clase.cambiar({ cobro: valor })}>
            <b>{texto}</b><span>{que}</span>
          </button>
        ))}
      </div>
      <div className="al-vivo" id={id('cobro-a')} aria-live="polite">
        {form.cobro === 'online' && clase.sinStripe && (
          <p className="al-gris al-nota al-amarillo al-despl" role="note" data-testid="aviso-online-sin-stripe">{AVISO_ONLINE_SIN_STRIPE}</p>
        )}
      </div>
      <Nav onAtras={onAtras} />
    </Pantalla>
  );
}

export function PreguntaPublicar({ clase, paso, onAtras, onSeguir }: PropsPregunta) {
  return (
    <Pantalla paso={paso} onSeguir={onSeguir}>
      <Titulo sub="Esto es lo que se crea. Tus clientes ya podrán reservar.">Revisa y publica</Titulo>
      <div className="al-junto" data-testid="resumen-primera-clase">
        <p className="al-rot">Al publicar se crea, todo a la vez</p>
        <ul className="al-crea">{clase.resumen.map(l => <li key={l}>{l}</li>)}</ul>
      </div>
      <ErrorAlta>{clase.error}</ErrorAlta>
      <div className="al-nav">
        <Atras onClick={onAtras} disabled={clase.ocupado} />
        <Seguir type="submit" className="al-ancho" guardando={clase.ocupado} mientras="Publicando…">Publicar mi primera clase</Seguir>
      </div>
    </Pantalla>
  );
}

function Nav({ onAtras }: { onAtras: () => void }) {
  return <div className="al-nav"><Atras onClick={onAtras} /><div className="al-nav-der"><Seguir type="submit">Seguir</Seguir></div></div>;
}
