import { analizarDeterminista } from '@/lib/migracion/clasificador';
import { EJEMPLOS } from '@/lib/migracion/ejemplos';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, CalendarCheck, CalendarClock, Check, FileText, LayoutGrid, Receipt, Ticket, Users } from 'lucide-react';
import { FOTOS, rutaFoto } from '@/components/landing/fotos';
import { PageShell } from '@/components/recursos/PageShell';
import { HubShell } from '@/components/web/hub/Hub';
import { ArticleFaq } from '@/components/recursos/ArticleFaq';
import { FaqStructuredData, PageBreadcrumb } from '@/components/recursos/ArticleStructuredData';
import { OrganizationStructuredData } from '@/components/OrganizationStructuredData';
import { CTA_ALTA } from '@/lib/landing/founding-gratis';
import { WHATSAPP_SOPORTE } from '@/components/landing/enlaces';
import { enlaceWhatsApp } from '@/lib/decision/mensajes-socia';
import { paginaDe, relacionadasDe, urlDe } from '@/lib/seo/paginas';
import { SE_LLEVA } from '@/lib/landing/migracion';

// ─────────────────────────────────────────────────────────────────────────────
// «Cambiarte a Tentare» (22-oct-2026): la maqueta que mandó el fundador, llevada al
// sistema de la web. Lo que la maqueta traía y aquí NO está, a propósito:
//  · el testimonio de «Clara M.» con cinco estrellas: no es de una clienta real;
//  · la tabla del final con bsport y Mindbody en gris en «Reservas» o «App»: los dos
//    tienen reservas y app, así que sería falso. En su lugar, las comparativas de verdad;
//  · «En pocas horas»: no lo hemos medido;
//  · la lista de espera entre lo que se importa: el importador no la trae.
// Las cifras de las piezas («1.248 filas»…) son de muestra, como en el resto de la web.
// Los logos son los de /comparativa, y lo que dicen es cierto: el importador lee el CSV
// que exporta cualquiera de ellos (lib/migracion/ejemplos.ts, clasificador.ts).
// ─────────────────────────────────────────────────────────────────────────────

const PATH = '/soluciones/cambiar-de-software';
const pagina = paginaDe(PATH)!;

export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe(PATH) },
  openGraph: {
    siteName: 'Tentare',
    type: 'website',
    title: pagina.titulo,
    description: 'Lo haces tú misma en el panel. Nada se importa sin que lo revises antes.',
    url: urlDe(PATH),
  },
};

// Los seis tipos de dato del importador real: el TÍTULO sale de SE_LLEVA
// (lib/landing/migracion.ts, la misma lista que la home), y aquí solo se le pone
// icono y una línea, en el mismo orden.
const DETALLE = [
  { icono: Users, texto: 'Con su historial, su asistencia y sus datos de contacto.' },
  { icono: Ticket, texto: 'Lo que le queda a cada una, cuándo caduca y de qué tipo es.' },
  { icono: LayoutGrid, texto: 'Tu calendario, con sus instructores, salas y aforos.' },
  { icono: CalendarCheck, texto: 'Quién va a cada clase, y quién vino o canceló.' },
  { icono: CalendarClock, texto: 'Las sesiones privadas, con su servicio y su precio.' },
  { icono: Receipt, texto: 'Lo que pagó cada cliente: fecha, importe y concepto.' },
] as const;
const LO_QUE_TE_LLEVAS = SE_LLEVA.map((titulo, i) => ({ titulo: titulo.split(' — ')[0], ...DETALLE[i] }));

const LOGOS = [
  // Alto de cada uno a ojo, para que pesen lo mismo (las proporciones de /comparativa).
  { src: '/comparativa/logos/bsport.svg', alt: 'bsport', ancho: 69, alto: 24 },
  { src: '/comparativa/logos/momence.svg', alt: 'Momence', ancho: 122, alto: 15 },
  { src: '/comparativa/logos/eversports.svg', alt: 'Eversports', ancho: 118, alto: 24 },
  { src: '/comparativa/logos/mindbody.svg', alt: 'Mindbody', ancho: 115, alto: 24 },
  { src: '/comparativa/logos/timp.webp', alt: 'TIMP', ancho: 89, alto: 24 },
] as const;

const PASOS = [
  { titulo: 'Sube tus datos', texto: 'Los CSV que exporta tu programa actual.' },
  { titulo: 'Revisa la vista previa', texto: 'Qué se va a crear, qué queda en cuarentena y por qué.' },
  { titulo: 'Confirma', texto: 'Se importa con acta, y cada lote tiene botón de deshacer.' },
  { titulo: 'Empieza a trabajar', texto: 'Tu programa anterior sigue funcionando hasta que tú decidas.' },
] as const;

// La misma puerta que el pie (PieWeb): el WhatsApp de soporte, con la pregunta ya empezada.
const ENLACE_WA = enlaceWhatsApp(WHATSAPP_SOPORTE, 'Hola, tengo una duda sobre cambiarme a Tentare:') ?? `https://wa.me/${WHATSAPP_SOPORTE.replace(/\D/g, '')}`;

const COMPARATIVAS = [
  { slug: 'bsport', nombre: 'bsport' },
  { slug: 'momence', nombre: 'Momence' },
  { slug: 'eversports', nombre: 'Eversports' },
  { slug: 'mindbody', nombre: 'Mindbody' },
  { slug: 'timp', nombre: 'TIMP' },
] as const;

const FAQ = [
  {
    q: '¿En qué formato tengo que exportar mis datos?',
    a: 'CSV — el importador detecta comas, punto y coma (el formato habitual de Excel en español) o tabuladores.',
  },
  {
    q: '¿Se pierden las tarjetas guardadas de mis clientes?',
    a: 'Como en cualquier cambio de proveedor de pagos, las tarjetas guardadas no se migran automáticamente — ningún software puede leer el número de tarjeta que otro tiene tokenizado. Cada cliente tendrá que volver a introducir su tarjeta una vez, la primera vez que le cobres con Tentare.',
  },
  {
    q: '¿Qué pasa si algo se importa mal?',
    a: 'Nada se toca sin que lo revises primero: antes de ejecutar nada ves una muestra de lo que se va a crear, qué filas van en cuarentena (duplicadas o con error) y qué avisos hay. Y todo lote importado tiene un botón de deshacer.',
  },
  {
    q: '¿Tengo que dejar de usar mi software actual mientras migro?',
    a: 'No. Tu software actual sigue funcionando exactamente igual mientras preparas el cambio — no hay un corte ni una ventana de mantenimiento.',
  },
];

function ActaCsv() {
  const filas = [['Clientes', '1.248'], ['Bonos', '320'], ['Clases', '185'], ['Pagos', '2.341']] as const;
  return (
    <div className="cs-acta" aria-hidden="true">
      <div className="cs-acta-cab">
        <span className="cs-acta-doc"><FileText size={18} /></span>
        <span><b>clientas.csv</b>CSV · 2,4 MB</span>
        <span className="cs-acta-ok"><Check size={13} strokeWidth={2.8} /></span>
      </div>
      <ul>
        {filas.map(([n, f]) => <li key={n}><span>{n}</span><span>{f} filas</span><Check size={14} strokeWidth={2.6} /></li>)}
      </ul>
    </div>
  );
}

// Solo fixtures. La página recibe los resultados del clasificador, nunca CSV de visitantes.
function MuestrasMigracion() {
  const formatos = [
    ['excel', 'Excel · Clientes y bonos', 'Una sola hoja contiene tanto los datos de las alumnas como sus bonos. El número de fila excluye la cabecera.'],
    ['timp', 'CSV en español · Dos archivos', 'Formato orientativo para estudios que salen de TIMP u otro programa. Las columnas de tu exportación pueden variar.'],
    ['eversports', 'Eversports', 'Ejemplo con nombres de columna en inglés y archivos separados.'],
    ['momence', 'Momence', 'Ejemplo basado en los campos de su API. Tu CSV puede tener otras cabeceras.'],
  ] as const;

  return (
    <section className="cs-muestras" id="ejemplos-migracion" aria-labelledby="titulo-muestras">
      <h2 className="cs-h3" id="titulo-muestras">¿Qué detecta el importador?</h2>
      <p className="cs-lead">Elige un archivo de muestra. Verás qué filas acepta Tentare y cuáles necesitan revisión. Sin registro y con datos ficticios.</p>
      {formatos.map(([id, titulo, nota]) => {
        const ejemplo = EJEMPLOS.find((item) => item.id === id);
        if (!ejemplo) return null;
        const plan = analizarDeterminista(ejemplo.archivos);
        return (
          <details key={id}>
            <summary>{titulo}</summary>
            <p>{nota}</p>
            {plan.archivos.map((archivo) => (
              <div className="cs-resultado" key={archivo.nombre}>
                <strong>{archivo.entidadEtiqueta ?? 'Sin clasificar'} · {archivo.ok} de {archivo.total} filas válidas</strong>
                <p>Columnas del archivo · {archivo.columnas.join(' · ')}</p>
                {archivo.cuarentena.map(({ fila, motivo }) => <p key={fila}>Fila {fila} · {motivo}</p>)}
              </div>
            ))}
            {id === 'excel' && <p>Corrige el correo en la hoja original y vuelve a comprobar tanto la ficha como el bono antes de confirmar.</p>}
          </details>
        );
      })}
      <a href="#comprobar-migracion">Revisar saldos, reservas y cobros →</a>
    </section>
  );
}

export default function CambiarDeSoftwarePage() {
  const relacionadas = relacionadasDe(PATH);
  return (
    <PageShell>
      <OrganizationStructuredData />
      <FaqStructuredData items={FAQ} />
      <PageBreadcrumb path={PATH} name="Cambiarte de software" />
      <HubShell fija="soluciones">

      <header className="cs-heroe">
        <div className="cs-ancho cs-heroe-rejilla">
          <div>
            <p className="cs-pildora">Cambiarte de software</p>
            <h1 className="cs-h1">Cámbiate a Tentare <span>con tus datos revisados.</span></h1>
            <p className="cs-entrada">
              Tu <strong>estudio de Pilates</strong> se lleva sus clientes, sus bonos, su calendario y su historial. Lo haces tú misma en
              el panel. Revisa los saldos y las reservas antes de abrir la nueva agenda.
            </p>
            <div className="cs-acciones">
              <Link href="/crear-estudio" className="cs-boton cs-boton-oscuro">{CTA_ALTA} <ArrowRight size={16} /></Link>
              <a href="#ejemplos-migracion" className="cs-boton cs-boton-borde">Ver ejemplos CSV</a>
            </div>
            <ul className="cs-sellos">
              <li><Check size={14} />Sin parar tu estudio</li>
              <li><Check size={14} />Tus datos, siempre exportables</li>
              <li><Check size={14} />Te responde una persona</li>
            </ul>
          </div>
          <MuestrasMigracion />
        </div>
        <div className="cs-ancho cs-logos">
          <p>Trae el CSV que exporta tu programa actual</p>
          <ul>
            {LOGOS.map((l) => (
              // eslint-disable-next-line @next/next/no-img-element
              <li key={l.alt}><img src={l.src} alt={l.alt} width={l.ancho} height={l.alto} style={{ width: l.ancho, height: l.alto }} loading="lazy" /></li>
            ))}
            <li className="cs-logos-mas">y más</li>
          </ul>
        </div>
      </header>

      <section className="cs-seccion">
        <div className="cs-ancho cs-llevas">
          <div>
            <p className="cs-pildora">Todo lo que te llevas</p>
            <h2 className="cs-h2">Qué puedes importar</h2>
            <ul className="cs-llevas-lista">
              {LO_QUE_TE_LLEVAS.map(({ titulo, texto, icono: Icono }) => (
                <li key={titulo}>
                  <span className="cs-icono"><Icono size={19} /></span>
                  <span><b>{titulo}</b>{texto}</span>
                </li>
              ))}
            </ul>
          </div>
          <figure className="cs-foto">
            <picture>
              <source type="image/avif" srcSet={`${rutaFoto(FOTOS.anoche, 'movil', 828, 'avif')} 828w, ${rutaFoto(FOTOS.anoche, 'movil', 480, 'avif')} 480w`} sizes="(max-width: 900px) 92vw, 420px" />
              <img
                src={rutaFoto(FOTOS.anoche, 'movil', 828, 'webp')}
                srcSet={`${rutaFoto(FOTOS.anoche, 'movil', 828, 'webp')} 828w, ${rutaFoto(FOTOS.anoche, 'movil', 480, 'webp')} 480w`}
                sizes="(max-width: 900px) 92vw, 420px"
                width={828}
                height={1035}
                alt={FOTOS.anoche.alt}
                loading="lazy"
                decoding="async"
              />
            </picture>
            <figcaption className="cs-foto-ficha">
              <span className="cs-candado"><Check size={16} strokeWidth={2.6} /></span>
              <span><b>Nada se importa sin tu visto bueno</b>Primero ves la muestra; luego confirmas.</span>
            </figcaption>
          </figure>
        </div>
      </section>

      <section className="cs-seccion cs-seccion-corta">
        <div className="cs-ancho">
          <div className="cs-panel">
            <div>
              <h2 className="cs-h3">Tú misma, en el panel.</h2>
              <p>
                Subes tus exports en CSV y el sistema te enseña el plan antes de tocar nada: una muestra de lo que va a crear, qué filas
                quedan en cuarentena y qué avisos hay. Solo cuando lo confirmas, se ejecuta — con acta y botón de deshacer.
              </p>
              <Link href="/ayuda/clientes/importar-clientes" className="cs-boton cs-boton-oscuro">Ver cómo funciona <ArrowRight size={16} /></Link>
            </div>
            <ActaCsv />
          </div>
        </div>
      </section>

      <section className="cs-seccion">
        <div className="cs-ancho">
          <h2 className="cs-h2 cs-h2-medio">Cómo cambiar de programa</h2>
          <p className="cs-lead">Puedes seguir usando tu agenda actual mientras revisas los datos.</p>
          <ol className="cs-pasos">
            {PASOS.map((p, i) => (
              <li key={p.titulo}>
                <span className="cs-paso-n">{i + 1}</span>
                <b>{p.titulo}</b>
                <span>{p.texto}</span>
              </li>
            ))}
          </ol>
          <fieldset id="comprobar-migracion" className="cs-revision">
            <legend>Antes de cerrar tu programa anterior</legend>
            {[
              'He guardado la exportación original y revisado las filas duplicadas o pendientes.',
              'He comparado el saldo y la caducidad de un bono, una cuota y una recuperación, si corresponde.',
              'He cotejado las reservas de la próxima semana por sala y las plazas fijas de cada grupo.',
              'He revisado las reservas y cancelaciones recibidas después de exportar los datos.',
              'He confirmado en qué sistema se cobrará cada próxima cuota para evitar cargos duplicados.',
              'He avisado a mis clientes del nuevo enlace de reservas y de que tendrán que volver a introducir la tarjeta.',
            ].map((texto) => (
              <label key={texto}><input type="checkbox" autoComplete="off" /><span>{texto}</span></label>
            ))}
            <p>Esta lista es para tu revisión manual. Marcarla no importa datos, no cambia cobros ni cancela tu contrato.</p>
            <Link href="/ayuda/clientes/importar-clientes" className="cs-enlace">Revisar los pasos de importación <ArrowRight size={16} /></Link>
          </fieldset>
        </div>
      </section>

      <section className="cs-seccion cs-seccion-corta">
        <div className="cs-ancho">
          <p className="cs-pildora">Preguntas frecuentes</p>
          <div className="cs-faq-cab">
            <h2 className="cs-h2 cs-h2-medio">Resolvemos tus dudas.</h2>
            <a href={ENLACE_WA} target="_blank" rel="noopener noreferrer" className="cs-enlace">¿Tienes otra pregunta? Escríbenos <ArrowRight size={15} /></a>
          </div>
          <ArticleFaq items={FAQ} />
        </div>
      </section>

      <section className="cs-seccion-corta cs-final-zona">
        <div className="cs-ancho">
          <div className="cs-final">
            <div>
              <h2 className="cs-h2">¿Prefieres verlo antes de decidir?</h2>
              <p>Compara Tentare con tu software actual, punto por punto.</p>
              <Link href="/comparativa" className="cs-boton cs-boton-claro">Ver la comparativa <ArrowRight size={16} /></Link>
            </div>
            <ul className="cs-comparativas">
              {COMPARATIVAS.map((c) => (
                <li key={c.slug}>
                  <Link href={`/comparativa/tentare-vs-${c.slug}`}>
                    <span>Tentare <i>vs</i> {c.nombre}</span>
                    <ArrowRight size={16} />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {relacionadas.length > 0 && (
        <section className="cs-seccion-corta">
          <div className="cs-ancho">
            <h2 className="cs-sigue">Sigue por aquí</h2>
            <div className="cs-rel">
              {relacionadas.map((r) => (
                <Link key={r.path} href={r.path} className="cs-rel-card">
                  <span className="cs-rel-nombre">{r.etiqueta}</span>
                  <span className="cs-rel-resumen">{r.resumen ?? r.descripcion}</span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      </HubShell>

      <style>{`
        .cs-ancho { max-width: 1180px; margin: 0 auto; padding: 0 var(--w-margen); }
        .cs-seccion { padding: clamp(56px,7vw,96px) 0; }
        .cs-seccion-corta { padding: clamp(28px,4vw,48px) 0; }
        .cs-pildora { margin: 0 0 16px; font-size: 15px; font-weight: 600; color: var(--w-olive); }
        .cs-h1 { margin: 0 0 20px; font-weight: var(--w-peso-titular); font-size: clamp(38px,4.3vw,58px); line-height: 1.02; letter-spacing: var(--w-track-h1); color: var(--w-texto); }
        .cs-h1 span, .cs-h2 span { color: var(--w-olive); display: block; }
        .cs-h2 { margin: 0 0 14px; font-weight: var(--w-peso-titular); font-size: var(--w-fs-h2); line-height: 1.06; letter-spacing: var(--w-track-h2); color: var(--w-texto); }
        .cs-h2-medio { font-size: clamp(26px,2.8vw,38px); }
        .cs-h3 { margin: 0 0 12px; font-weight: var(--w-peso-titular); font-size: clamp(24px,2.4vw,32px); letter-spacing: -.025em; color: var(--w-texto); }
        .cs-entrada, .cs-lead { margin: 0; font-size: clamp(17px,1.4vw,19px); line-height: 1.55; color: var(--w-texto-2); max-width: 560px; }
        .cs-entrada strong { color: var(--w-texto); }
        .cs-lead { margin-bottom: 34px; }

        .cs-heroe { padding: clamp(112px,12vw,148px) 0 clamp(32px,4vw,48px); background: var(--w-cream); }
        .cs-heroe-rejilla { display: grid; grid-template-columns: minmax(0,1.1fr) minmax(0,1fr); gap: clamp(28px,5vw,72px); align-items: start; }
        .cs-acciones { display: flex; flex-wrap: wrap; gap: 12px 22px; margin: 30px 0 22px; }
        .cs-boton { display: inline-flex; align-items: center; gap: 8px; min-height: 48px; padding: 10px 20px; justify-content: center; border-radius: 8px; font-size: 15px;
          font-weight: 500; text-decoration: none; transition: background .2s, border-color .2s; }
        .cs-boton-oscuro { background: var(--w-olive); color: #fff; }
        .cs-boton-oscuro:hover { background: var(--w-olive-hondo); }
        .cs-boton-borde { padding: 10px 0; color: var(--w-olive); text-decoration: underline; text-underline-offset: 4px; }
        .cs-boton-borde:hover { text-decoration-thickness: 2px; }
        .cs-heroe :is(a, summary):focus-visible { outline: 3px solid var(--w-olive); outline-offset: 4px; }
        .cs-boton-claro { background: var(--w-cream); color: var(--w-olive); }
        .cs-sellos { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px 20px; font-size: 14px; color: var(--w-texto-2); }
        .cs-sellos li { display: inline-flex; align-items: center; gap: 6px; }
        .cs-sellos svg { color: var(--w-olive); }

        .cs-foto-ficha b { display: block; font-size: 13.5px; color: var(--w-texto); margin-bottom: 2px; }
        .cs-candado { flex-shrink: 0; display: grid; place-items: center; width: 38px; height: 38px; border-radius: 10px; background: var(--w-olive); color: var(--w-sand); }

        .cs-logos { display: flex; flex-wrap: wrap; align-items: center; gap: 14px 40px; margin-top: clamp(36px,5vw,56px); }
        .cs-logos p { margin: 0; font-size: 13.5px; font-weight: 600; color: var(--w-texto-3); }
        .cs-logos ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 18px 40px; }
        .cs-logos img { display: block; max-width: none; filter: brightness(0); opacity: .72; }
        .cs-logos-mas { font-size: 14px; color: var(--w-texto-3); }

        .cs-llevas { display: grid; grid-template-columns: minmax(0,1.35fr) minmax(0,1fr); gap: clamp(32px,6vw,88px); align-items: center; }
        .cs-llevas-lista { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 26px 28px; }
        .cs-llevas-lista li { display: flex; gap: 14px; align-items: flex-start; font-size: 14.5px; line-height: 1.5; color: var(--w-texto-2); }
        .cs-llevas-lista b { display: block; font-size: 16px; color: var(--w-texto); margin-bottom: 3px; font-weight: 600; }
        .cs-icono { flex-shrink: 0; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 999px; background: var(--w-papel);
          border: 1px solid var(--w-linea); color: var(--w-olive); }
        .cs-foto { position: relative; margin: 0; }
        .cs-foto picture, .cs-foto img { display: block; width: 100%; height: auto; border-radius: var(--w-r-tarjeta); }
        .cs-foto img { aspect-ratio: 4 / 5; object-fit: cover; }
        .cs-foto-ficha { position: absolute; left: -24px; right: 24px; bottom: -28px; display: flex; gap: 12px; align-items: center; padding: 16px 18px;
          background: var(--w-papel); border: 1px solid var(--w-linea); border-radius: 18px; box-shadow: var(--w-sombra-suave); font-size: 13px; color: var(--w-texto-2); }

        .cs-panel { display: grid; grid-template-columns: minmax(0,1.3fr) minmax(0,1fr); gap: clamp(28px,5vw,64px); align-items: center;
          padding: clamp(28px,4vw,48px); border-radius: 28px; background: #EDF3F0; }
        .cs-panel p { margin: 0 0 26px; font-size: 16px; line-height: 1.6; color: var(--w-texto-2); max-width: 560px; }
        .cs-acta { padding: 18px; border-radius: 18px; background: var(--w-papel); border: 1px solid var(--w-linea); box-shadow: var(--w-sombra-suave); }
        .cs-acta-cab { display: flex; align-items: center; gap: 12px; padding: 4px 4px 14px; border-bottom: 1px solid var(--w-linea); font-size: 12px; color: var(--w-texto-3); }
        .cs-acta-cab b { display: block; font-size: 14px; color: var(--w-texto); }
        .cs-acta-doc { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 9px; border: 1px solid var(--w-linea); color: var(--w-texto-2); }
        .cs-acta-ok { margin-left: auto; display: grid; place-items: center; width: 22px; height: 22px; border-radius: 999px; background: var(--w-exito); color: #fff; }
        .cs-acta ul { list-style: none; margin: 0; padding: 8px 4px; }
        .cs-acta li { display: grid; grid-template-columns: 1fr auto 18px; gap: 12px; align-items: center; padding: 9px 0; font-size: 13.5px; color: var(--w-texto); }
        .cs-acta li + li { border-top: 1px solid var(--w-linea); }
        .cs-acta li span:nth-child(2) { color: var(--w-texto-3); font-size: 12.5px; }
        .cs-acta li svg { color: var(--w-exito); }

        .cs-muestras, .cs-revision { scroll-margin-top: 120px; }
        .cs-muestras { padding: clamp(18px, 3vw, 36px); border-top: 3px solid var(--w-olive); background: var(--w-papel); color: var(--w-texto); line-height: 1.55; overflow-wrap: anywhere; }
        .cs-muestras details { border-top: 1px solid var(--w-linea-fuerte); }
        .cs-muestras .cs-lead { font-size: 16px; margin-bottom: 20px; }
        .cs-muestras summary { display: flex; align-items: center; justify-content: space-between; gap: 12px; cursor: pointer; padding: 15px 0; font-size: 16px; font-weight: 600; }
        .cs-muestras summary::-webkit-details-marker { display: none; }
        .cs-muestras summary::after { content: ''; flex: none; width: 9px; height: 9px; margin-right: 4px; border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); }
        .cs-muestras details[open] summary::after { transform: rotate(225deg); }
        .cs-muestras details:last-of-type { border-bottom: 1px solid var(--w-linea-fuerte); }
        .cs-muestras details > p { margin: 0 0 16px; }
        .cs-resultado { border-left: 3px solid var(--w-olive); padding: 0 14px; margin: 18px 0; }
        .cs-resultado p { margin: 4px 0; font-size: 15px; color: var(--w-texto-2); }
        .cs-muestras > a { display: inline-block; font-size: 15px; margin-top: 20px; text-decoration: underline; text-underline-offset: 4px; }
        .cs-revision { max-width: 760px; min-width: 0; margin: 56px auto 0; padding: 16px 0; border: 0; color: var(--w-texto); }
        .cs-revision legend { padding: 0 8px; max-width: 100%; font-size: clamp(20px, 3vw, 26px); font-weight: 600; line-height: 1.2; }
        .cs-revision label { border-bottom: 1px solid var(--w-linea); display: flex; gap: 12px; align-items: flex-start; padding: 12px 0; cursor: pointer; line-height: 1.5; }
        .cs-revision input { flex: none; width: 20px; height: 20px; margin: 2px 0 0; accent-color: var(--w-olive); }
        .cs-revision p { margin: 12px 0 16px; font-size: 14px; color: var(--w-texto-2); }
        .cs-pasos { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 28px; counter-reset: paso; }
        .cs-pasos li { position: relative; display: flex; flex-direction: column; gap: 6px; font-size: 14.5px; line-height: 1.5; color: var(--w-texto-2); }
        .cs-pasos li:not(:last-child)::after { content: ''; position: absolute; top: 18px; left: 52px; right: -16px; border-top: 1.5px dashed var(--w-linea-fuerte); }
        .cs-pasos b { margin-top: 12px; font-size: 16.5px; color: var(--w-texto); font-weight: 600; }
        .cs-paso-n { font-size: 24px; font-variant-numeric: tabular-nums; color: var(--w-olive); }

        .cs-faq-cab { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 12px; }
        .cs-enlace { display: inline-flex; align-items: center; gap: 6px; font-size: 15px; font-weight: 600; color: var(--w-olive); text-decoration: none; }
        .cs-enlace:hover { text-decoration: underline; text-underline-offset: 4px; }

        .cs-final-zona { padding-bottom: clamp(48px,6vw,80px); }
        .cs-final { display: grid; grid-template-columns: minmax(0,1fr) minmax(0,1fr); gap: clamp(28px,5vw,64px); align-items: center;
          padding: clamp(32px,5vw,56px); border-radius: 28px; background: var(--w-olive); color: var(--w-sobre-noche); }
        .cs-final .cs-h2 { color: var(--w-sobre-noche); }
        .cs-final p { margin: 0 0 26px; font-size: 17px; line-height: 1.55; color: var(--w-sobre-noche-2); }
        .cs-comparativas { list-style: none; margin: 0; padding: 8px; border-radius: 20px; background: var(--w-papel); }
        .cs-comparativas a { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 16px; border-radius: 12px;
          font-size: 15.5px; font-weight: 600; color: var(--w-texto); text-decoration: none; }
        .cs-comparativas a:hover { background: var(--w-cream); }
        .cs-comparativas i { font-style: normal; font-weight: 400; color: var(--w-texto-3); }
        .cs-comparativas li + li { border-top: 1px solid var(--w-linea); }
        .cs-comparativas svg { color: var(--w-olive); }

        .cs-sigue { margin: 0 0 18px; font-size: 14px; font-weight: 600; color: var(--w-olive); }
        .cs-rel { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 16px; }
        .cs-rel-card { display: block; padding: 18px 0; border-top: 1px solid var(--w-linea-fuerte); text-decoration: none; }
        .cs-rel-card:hover .cs-rel-nombre { text-decoration: underline; text-underline-offset: 4px; }
        .cs-rel-nombre { display: block; font-size: 15.5px; font-weight: 600; color: var(--w-texto); margin-bottom: 6px; }
        .cs-rel-resumen { display: block; font-size: 13.5px; line-height: 1.5; color: var(--w-texto-2); }

        @media (max-width: 960px) {
          .cs-heroe-rejilla, .cs-llevas, .cs-panel, .cs-final { grid-template-columns: minmax(0,1fr); }
          .cs-foto { max-width: 460px; }
          .cs-foto-ficha { left: 16px; right: 16px; }
          .cs-pasos { grid-template-columns: repeat(2,minmax(0,1fr)); }
          .cs-pasos li::after { display: none; }
          .cs-rel { grid-template-columns: minmax(0,1fr); }
        }
        @media (max-width: 600px) {
          .cs-acciones { gap: 0 18px; margin: 18px 0; }
          .cs-acciones .cs-boton-borde { font-size: 14px; }
          .cs-heroe-rejilla { gap: 28px; }
          .cs-llevas-lista, .cs-pasos { grid-template-columns: minmax(0,1fr); }
          .cs-logos ul { gap: 16px 28px; }
          .cs-logos img { transform: scale(.85); transform-origin: left center; }
        }
        @media (prefers-reduced-motion: reduce) { .cs-boton { transition: none; } }
      `}</style>
    </PageShell>
  );
}
