import Link from 'next/link';
import { ArrowUpRight, BadgeCheck, Check, CircleDollarSign, Contact, GitFork, Minus, MousePointerClick, Plus, ShieldCheck } from 'lucide-react';
import { FAQ_ITEMS } from '@/components/landing/data';
import { FRASE_FOUNDING, GRATIS_CON_LIMITES, LIMITES_GRATIS, SI_PASAS, TOPE_GRATIS } from '@/lib/landing/founding-gratis';
import { PLAN_INFO, precioAnual } from '@/lib/billing/entitlements';
import { euros } from '@/lib/billing/intervalo-ui';
import { anualDisponible } from '@/lib/billing/billing';
import { rutaAlta } from '@/lib/alta/intencion-plan';
import { SelectorPreciosHome } from './selector-precios-home';
import type { LogoCliente } from '@/lib/landing/logos-clientes';
import { BadgeAppStore } from '@/components/web/BadgeAppStore';
import { PestanasCliente } from '@/components/web/home/PestanasCliente';
import { NO_SE_LLEVA, SE_LLEVA } from '@/lib/landing/migracion';
import { APP, CAMBIO, CONFIANZA, CONTACTO, CTA, DIA, FAQ, HERO, PRECIOS, PRODUCTO } from './contenido';
import { AppAlumna, CAPTURAS_APP } from '@/components/web/home/piezas';
import { Foto } from './foto';
import { FormularioContacto } from './formulario-contacto';

// La maqueta del diseño de Figma, sección a sección y SIN reinterpretar: misma estructura, mismos saltos de línea, mismos colores
// (verde del diseño y fondo menta) y misma tipografía. Texto en ./contenido.ts; fotos en ./foto.tsx (las que aportó el
// fundador). Las diferencias con el Figma están listadas arriba en ./contenido.ts: la mayor, UnDia, Producto y Cambio.

function Etiqueta({ icono, children, oscuro }: { icono: React.ReactNode; children: React.ReactNode; oscuro?: boolean }) {
  return <span className={oscuro ? 'lf-etiqueta lf-etiqueta--oscura' : 'lf-etiqueta'}>{icono}{children}</span>;
}

/** Botón pastilla del diseño: texto + círculo con flecha. */
function Boton({ href, children, tipo = 'claro' }: { href: string; children: React.ReactNode; tipo?: 'claro' | 'verde' | 'vidrio' }) {
  const Enlace = /^\/(crear-estudio|login)(?:[/?#]|$)/.test(href) ? 'a' : Link;
  if (tipo === 'vidrio') return <Enlace href={href} className="lf-boton lf-boton--vidrio">{children}</Enlace>;
  return (
    <Enlace href={href} className={`lf-boton lf-boton--${tipo}`}>
      <span>{children}</span>
      <span className="lf-boton-flecha" aria-hidden="true"><ArrowUpRight size={18} strokeWidth={1.8} /></span>
    </Enlace>
  );
}

/** La tranquilidad de entrada, bajo los botones (la home anterior la llevaba y la nueva la perdió). Sale de las constantes del plan gratis: si el tope cambia, cambia aquí. */
const GARANTIA = [GRATIS_CON_LIMITES, 'Sin tarjeta', 'Sin permanencia'] as const;

function Garantia() {
  return <p className="lf-garantia">{GARANTIA.map(t => <span key={t}>{t}</span>)}</p>;
}

/** `demoHref`: la demo personalizada (/demo) si está abierta a todos; si no, el contacto de la propia página. */
export function Heroe({ demoHref }: { demoHref: string }) {
  return (
    <section className="lf-heroe" aria-labelledby="lf-h1">
      <div className="lf-fondo" aria-hidden="true">
        {/* Escritorio: con object-fit: cover sobre un héroe alto la foto se muestra a ~2100 px de ancho, así que va la grande.
            Móvil (≤ 600 px): recorte vertical de 40 KB (lo decide <Foto>, `movil`). */}
        <Foto nombre="hierba" sizes="2400px" prioridad />
      </div>
      <div className="lf-heroe-texto">
        <Etiqueta icono={<GitFork size={16} strokeWidth={1.6} />} oscuro>{HERO.etiqueta}</Etiqueta>
        <h1 id="lf-h1">
          <span className="lf-h1-categoria">{HERO.categoria}</span>{' '}
          <span className="lf-h1-promesa">{HERO.promesa[0]} <br className="lf-salto" />{HERO.promesa[1]}</span>
        </h1>
        <p>{HERO.texto}</p>
        <div className="lf-heroe-botones">
          <Boton href={HERO.empezar.href}>{HERO.empezar.texto}</Boton>
          <Boton href={HERO.como.href} tipo="vidrio">{HERO.como.texto}</Boton>
        </div>
        <Garantia />
        <Link href={demoHref} className="lf-heroe-demo">{HERO.demo.texto}</Link>
      </div>
      <div className="lf-ordenador" role="img" aria-label={HERO.panel}>
        <div className="lf-ordenador-pantalla">
          <Foto nombre="panel" sizes="(max-width: 1100px) 96vw, 1160px" prioridad />
        </div>
      </div>
    </section>
  );
}

export function Confianza({ logos }: { logos: readonly LogoCliente[] }) {
  // Los logos del diseño eran de marcas de relleno. Con estudios reales (los que dieron su consentimiento) la frase es
  // cierta; sin ninguno, la sección no se pinta.
  if (logos.length === 0) return null;
  const copias = Math.max(1, Math.ceil(1800 / (logos.length * 250)));
  return (
    <section className="lf-confianza" aria-label={CONFIANZA.titulo}>
      <h2>{CONFIANZA.titulo}</h2>
      <div className="lf-carril">
        <div className="lf-pista">
          {Array.from({ length: 2 * copias }, (_, g) => (
            <ul key={g} className="lf-logos" aria-hidden={g > 0 || undefined}>
              {logos.map(l => (
                <li key={l.logoUrl}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- logos de Supabase Storage de forma libre */}
                  <img src={l.logoUrl} alt={g === 0 ? l.nombre : ''} width={182} height={88} loading="lazy" fetchPriority="low" decoding="async" />
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Lo que hace Tentare en cada momento del día, dibujado con los textos del producto. Decorativo: lo mismo está escrito debajo de la foto. */
function Pieza({ momento }: { momento: (typeof DIA.momentos)[number]['id'] }) {
  if (momento === 'reserva') {
    const p = DIA.piezas.reserva;
    const ocupados: readonly number[] = p.ocupados;
    return (
      <div className="lf-pieza">
        <p className="lf-pieza-cab"><b>{p.clase}</b><span>{p.pie}</span></p>
        <div className="lf-puestos">
          {Array.from({ length: p.puestos }, (_, i) => i + 1).map(n => (
            <span key={n} className={n === p.elegido ? 'lf-puesto--elegido' : ocupados.includes(n) ? 'lf-puesto--ocupado' : undefined}>{n}</span>
          ))}
        </div>
      </div>
    );
  }
  if (momento === 'lista') {
    const p = DIA.piezas.lista;
    return (
      <div className="lf-pieza">
        <p className="lf-pieza-cab"><b>{p.clase}</b><span>{p.cuenta}</span></p>
        <ul className="lf-lista">
          {p.filas.map(f => <li key={f.nombre}><span>{f.nombre}</span><small>{f.plan}</small><Check size={16} strokeWidth={2.4} /></li>)}
        </ul>
      </div>
    );
  }
  if (momento === 'bono') {
    const p = DIA.piezas.bono;
    return (
      <div className="lf-pieza">
        <p className="lf-pieza-cab"><b>{p.nombre}</b><span>{p.caduca}</span></p>
        <p className="lf-bono"><b>{p.quedan}</b> sesiones por usar</p>
        <div className="lf-sesiones">{Array.from({ length: p.total }, (_, i) => <span key={i} className={i < p.quedan ? 'lf-sesion--queda' : undefined} />)}</div>
      </div>
    );
  }
  const p = DIA.piezas.espera;
  return (
    <div className="lf-pieza">
      <p className="lf-pieza-cab"><b>{p.clase}</b><span>{p.estado}</span></p>
      <p className="lf-aviso"><Check size={16} strokeWidth={2.4} />{p.texto}</p>
    </div>
  );
}

/** Conserva el ancla `#funciones`: es a donde baja «Ver cómo funciona» del héroe. */
export function UnDia() {
  return (
    <section id="funciones" className="lf-dia" aria-labelledby="lf-dia-t">
      <div className="lf-dia-cab">
        <h2 id="lf-dia-t">{DIA.titulo}</h2>
        <p>{DIA.texto}</p>
      </div>
      {/* En móvil se desliza en horizontal; dentro hay enlaces, así que con el teclado se recorre sin hacerla enfocable. */}
      <ol className="lf-dia-fila">
        {DIA.momentos.map(m => (
          <li key={m.id} className="lf-momento">
            <p className="lf-momento-hora"><time dateTime={m.hora}>{m.hora}</time></p>
            <div className="lf-momento-foto">
              <Foto nombre={m.foto} sizes="(max-width: 720px) 80vw, (max-width: 1100px) 46vw, 320px" />
              <div aria-hidden="true"><Pieza momento={m.id} /></div>
            </div>
            <h3>{m.titulo}</h3>
            <p>{m.texto}</p>
            <Link className="lf-enlace-funcion" href={m.enlace.href}>{m.enlace.texto}</Link>
          </li>
        ))}
      </ol>
      <p className="lf-ejemplos">{DIA.nota}</p>
    </section>
  );
}

export function Producto() {
  return (
    <section id="producto" className="lf-producto" aria-labelledby="lf-producto-t">
      <div className="lf-cabeza">
        <h2 id="lf-producto-t">{PRODUCTO.titulo}</h2>
        <p>{PRODUCTO.texto}</p>
      </div>
      <PestanasCliente
        etiqueta={PRODUCTO.etiqueta}
        pestanas={PRODUCTO.pestanas.map((p, i) => ({
          id: p.id,
          etiqueta: p.etiqueta,
          panel: (
            <>
              <div className="lf-captura"><Foto nombre={p.foto} sizes="(max-width: 1320px) 92vw, 1200px" oculta={i > 0} /></div>
              <div className="lf-producto-texto">
                <h3>{p.titulo}</h3>
                <ul>{p.puntos.map(x => <li key={x}>{x}</li>)}</ul>
                <Link className="lf-enlace-funcion" href={p.enlace.href}>{p.enlace.texto}</Link>
              </div>
            </>
          ),
        }))}
      />
    </section>
  );
}

export function Cambio() {
  return (
    <section id="cambiar" className="lf-cambio" aria-labelledby="lf-cambio-t">
      <div className="lf-cambio-texto">
        <h2 id="lf-cambio-t">{CAMBIO.titulo}</h2>
        <p>{CAMBIO.texto}</p>
        <dl>
          <div>
            <dt>{CAMBIO.llevas}</dt>
            {SE_LLEVA.map(x => <dd key={x}><Check size={17} strokeWidth={2.2} aria-hidden="true" />{x.replace(' — ', ', ')}</dd>)}
          </div>
          <div>
            <dt>{CAMBIO.noLlevas}</dt>
            <dd><Minus size={17} strokeWidth={2.2} aria-hidden="true" /><span>{NO_SE_LLEVA.titulo}. {NO_SE_LLEVA.texto}</span></dd>
          </div>
        </dl>
        <Link className="lf-enlace-funcion" href={CAMBIO.enlace.href}>{CAMBIO.enlace.texto}</Link>
      </div>
      <div className="lf-cambio-foto"><Foto nombre="traerDatos" sizes="(max-width: 1100px) 88vw, 640px" /></div>
    </section>
  );
}

export function AppTentare() {
  return (
    <section id="app" className="lf-app" aria-labelledby="lf-app-t">
      <div className="lf-cabeza">
        <h2 id="lf-app-t">{APP.titulo}</h2>
        <p>{APP.texto}</p>
        <BadgeAppStore alto={52} />
        <Link className="lf-enlace-funcion" href={APP.enlace.href}>{APP.enlace.texto}</Link>
      </div>
      {/* En móvil se desliza en horizontal: por eso es enfocable y tiene nombre. */}
      <ul className="lf-app-fila" tabIndex={0} aria-label="Pantallas de la app">
        {APP.pantallas.map(p => (
          <li key={p} role="img" aria-label={CAPTURAS_APP[p].alt}><AppAlumna captura={p} escala={0.54} /></li>
        ))}
      </ul>
    </section>
  );
}

export function LlamadaFinal() {
  return (
    <section className="lf-cta" aria-labelledby="lf-cta-t">
      <svg className="lf-flor lf-flor--1" viewBox="0 0 100 100" aria-hidden="true"><path d="M50 50C50 20 70 0 100 0c0 30-20 50-50 50Zm0 0c30 0 50 20 50 50-30 0-50-20-50-50Zm0 0c0 30-20 50-50 50 0-30 20-50 50-50Zm0 0C20 50 0 30 0 0c30 0 50 20 50 50Z" /></svg>
      <svg className="lf-flor lf-flor--2" viewBox="0 0 100 100" aria-hidden="true"><path d="M50 50C50 20 70 0 100 0c0 30-20 50-50 50Zm0 0c30 0 50 20 50 50-30 0-50-20-50-50Zm0 0c0 30-20 50-50 50 0-30 20-50 50-50Zm0 0C20 50 0 30 0 0c30 0 50 20 50 50Z" /></svg>
      <div className="lf-cta-texto">
        <Etiqueta icono={<MousePointerClick size={16} strokeWidth={1.6} />} oscuro>{CTA.etiqueta}</Etiqueta>
        <h2 id="lf-cta-t">{CTA.titulo}</h2>
        <p>{CTA.texto}</p>
        <Boton href={CTA.boton.href}>{CTA.boton.texto}</Boton>
        <Garantia />
      </div>
      <div className="lf-cta-foto">
        <Foto nombre="comunidad" sizes="(max-width: 1100px) 92vw, 560px" />
      </div>
    </section>
  );
}

// El precio sale de PLAN_INFO (el mismo número que cobra Stripe); el texto de ./contenido.ts es el de respaldo del diseño.
function precioDe(nombre: string, texto: string): string {
  if (nombre === 'Estudio') return `${PLAN_INFO.ESTUDIO.precioMes} €`;
  if (nombre === 'Cadena') return `${PLAN_INFO.CADENA.precioMes} €`;
  return texto;
}

/** Lo que se paga al año de un plan de pago (el mismo «2 meses gratis» que /precios), o null si no es de pago. */
function precioAnualDe(nombre: string): string | null {
  if (nombre === 'Estudio') return `${euros(precioAnual(PLAN_INFO.ESTUDIO.precioMes))} €`;
  if (nombre === 'Cadena') return `${euros(precioAnual(PLAN_INFO.CADENA.precioMes))} €`;
  return null;
}

export function Precios() {
  // El selector solo se ofrece si el pago anual se puede contratar de verdad.
  const anual = anualDisponible();
  return (
    <section id="precio" className="lf-precios" aria-labelledby="lf-precios-t">
      <div className="lf-cabeza">
        <Etiqueta icono={<CircleDollarSign size={15} strokeWidth={1.6} />}>{PRECIOS.etiqueta}</Etiqueta>
        <h2 id="lf-precios-t">{PRECIOS.titulo}</h2>
      </div>
      {anual && <SelectorPreciosHome />}
      <div className="lf-planes" id="lf-planes" data-intervalo="mensual">
        {PRECIOS.planes.map(p => (
          <article key={p.nombre} className={p.destacado ? 'lf-plan lf-plan--destacado' : 'lf-plan'}>
            {p.destacado && <p className="lf-plan-cinta">{PRECIOS.etiquetaDestacado}</p>}
            <div className="lf-plan-cuerpo">
              <h3>{p.nombre}</h3>
              <p>{p.texto}</p>
              <p className="lf-plan-precio">
                <b className={anual && precioAnualDe(p.nombre) ? 'lf-p-mes' : undefined}>{precioDe(p.nombre, p.precio)}</b>{' '}<span className={anual && precioAnualDe(p.nombre) ? 'lf-p-mes' : undefined}>{p.periodo}</span>
                {anual && precioAnualDe(p.nombre) && (<><b className="lf-p-anio">{precioAnualDe(p.nombre)}</b>{' '}<span className="lf-p-anio">/ año</span></>)}
              </p>
              {p.nombre === 'Founding Studio' && (
                // Los límites y lo que pasa al superarlos, enteros (la regla de precios de la web: el gratis no se vende sin sus topes), y la frase del fundador.
                <p className="lf-plan-limites">{TOPE_GRATIS}; {SI_PASAS}. <span>{FRASE_FOUNDING}</span></p>
              )}
              {anual && p.nombre === 'Estudio' ? (
                <>
                  <a href={rutaAlta('ESTUDIO', 'mensual')} className={`${p.destacado ? 'lf-plan-boton lf-plan-boton--verde' : 'lf-plan-boton'} lf-boton-mes`}>{p.boton} <ArrowUpRight size={16} strokeWidth={1.8} aria-hidden="true" /></a>
                  <a href={rutaAlta('ESTUDIO', 'anual')} className={`${p.destacado ? 'lf-plan-boton lf-plan-boton--verde' : 'lf-plan-boton'} lf-boton-anio`}>{p.boton} <ArrowUpRight size={16} strokeWidth={1.8} aria-hidden="true" /></a>
                </>
              ) : (
                <a href={p.nombre === 'Cadena' ? 'mailto:soporte@tentare.app?subject=Plan%20Cadena' : rutaAlta(p.nombre === 'Estudio' ? 'ESTUDIO' : 'BASE', 'mensual')} className={p.destacado ? 'lf-plan-boton lf-plan-boton--verde' : 'lf-plan-boton'}>{p.boton} <ArrowUpRight size={16} strokeWidth={1.8} aria-hidden="true" /></a>
              )}
            </div>
            <ul className="lf-plan-lista">
              {p.lista.map(l => (
                <li key={l}>{p.destacado ? <BadgeCheck size={18} fill="currentColor" stroke="#fff" aria-hidden="true" /> : <BadgeCheck size={18} strokeWidth={1.4} aria-hidden="true" />}{l}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}

export function Preguntas() {
  // Las preguntas son las REALES de la web (FAQ_ITEMS, las mismas que marca el JSON-LD `FAQPage` de StructuredData): enteras y con su
  // respuesta en el HTML (un <details> pliega sin JavaScript). Nada de botones al alta aquí (e2e/landing-ronda-3).
  return (
    <section id="faq" className="lf-faq" aria-labelledby="lf-faq-t">
      <div className="lf-faq-izq" id="que-es">
        <Etiqueta icono={<ShieldCheck size={15} strokeWidth={1.6} />}>{FAQ.etiqueta}</Etiqueta>
        <h2 id="lf-faq-t">{FAQ.titulo}</h2>
        <h3 className="lf-faq-que">¿Qué es Tentare?</h3>
        <p id="que-es-tentare">
          Tentare es el software de gestión para estudios y centros de Pilates, yoga y barre en España que reúne en un solo panel las{' '}
          <Link href="/funcionalidades/reservas-online">reservas online</Link> con lista de espera, la{' '}
          <Link href="/funcionalidades/app-para-alumnas">app de tus clientes</Link>, los bonos y los{' '}
          <Link href="/funcionalidades/cobros-recurrentes">cobros recurrentes</Link>, el{' '}
          <Link href="/funcionalidades/calendario-y-salas">calendario</Link> y el equipo. Está hecho para estudios de Pilates (
          <Link href="/soluciones/estudio-de-pilates-reformer">reformer</Link> y mat), de <Link href="/soluciones/estudio-de-yoga">yoga</Link> y de barre, no para gimnasios generalistas.
          {' '}Consulta el <Link href="/soluciones/programa-de-gestion-para-estudio-de-pilates">programa de gestión para estudios de Pilates</Link> para ver cómo se conectan las reservas, los cobros y el equipo.
        </p>
        <dl className="lf-faq-datos">
          <div><dt>Para quién</dt><dd>Estudios y centros de Pilates, yoga y barre, independientes o con varias sedes</dd></div>
          <div><dt>Dónde</dt><dd>España: interfaz y soporte en español, base de datos en la Unión Europea</dd></div>
          <div><dt>Cuánto</dt><dd><Link href="/precios">Gratis</Link> {LIMITES_GRATIS}, sin permanencia</dd></div>
        </dl>
        <Link href={FAQ.boton.href} className="lf-faq-boton">{FAQ.boton.texto}<span aria-hidden="true"><ArrowUpRight size={16} strokeWidth={1.8} /></span></Link>
      </div>
      <div className="lf-faq-lista">
        {FAQ_ITEMS.map((p, i) => (
          <details key={p.q} open={i === FAQ.abierta}>
            <summary>
              <span>{p.q}</span>
              <span className="lf-faq-mas" aria-hidden="true"><Plus className="lf-mas-icono" size={20} strokeWidth={1.4} /><Minus className="lf-menos-icono" size={20} strokeWidth={1.4} /></span>
            </summary>
            <p>{p.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function Contacto() {
  return (
    <section id="contacto" className="lf-contacto" aria-labelledby="lf-contacto-t">
      <div className="lf-fondo" aria-hidden="true">
        <Foto nombre="retrato" sizes="100vw" />
      </div>
      <div className="lf-contacto-texto">
        <Etiqueta icono={<Contact size={15} strokeWidth={1.6} />} oscuro>{CONTACTO.etiqueta}</Etiqueta>
        <h2 id="lf-contacto-t">{CONTACTO.titulo}</h2>
        <p>{CONTACTO.texto}</p>
        <div className="lf-contacto-pie">
          <p>{CONTACTO.listos}</p>
          <Boton href={CONTACTO.boton.href}>{CONTACTO.boton.texto}</Boton>
        </div>
      </div>
      <FormularioContacto />
    </section>
  );
}
