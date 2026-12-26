import Image from 'next/image';
import Link from 'next/link';
import { BookOpen, Check, Scale, ShieldCheck, Tag } from 'lucide-react';
import { FotoBlog } from '@/components/recursos/FotoBlog';
import { portadaDeGuia } from '@/lib/recursos/imagenes';
import { relacionadasDe } from '@/lib/seo/paginas';
import { paginaDe } from '@/lib/seo/paginas';
import { ANCHOS_ENTERA, ANCHOS_PORTADA, ENTERAS, portadaDe, rutaEntera, rutaPortadaFuncion, slugDe, solucionDe, type Pieza, type Portada } from './portadas';

/** La foto cuadrada de una página (scripts/funcionalidades-portadas.mjs). */
export function FotoCuadrada({ archivo, alt, titulo, encuadre, sizes, prioridad }: { archivo: string; alt: string; titulo?: string; encuadre?: string; sizes: string; prioridad?: boolean }) {
  const srcset = (ext: 'avif' | 'webp') => ANCHOS_PORTADA.map((w) => `${rutaPortadaFuncion(archivo, w, ext)} ${w}w`).join(', ');
  return (
    <picture>
      <source type="image/avif" srcSet={srcset('avif')} sizes={sizes} />
      <img src={rutaPortadaFuncion(archivo, 900, 'webp')} srcSet={srcset('webp')} sizes={sizes} alt={alt} title={titulo} width={900} height={900}
        loading={prioridad ? 'eager' : 'lazy'} fetchPriority={prioridad ? 'high' : undefined} decoding="async" style={encuadre ? { objectPosition: encuadre } : undefined} />
    </picture>
  );
}

/** La foto sin recortar y con el fondo transparente: su color se funde con el de la página. */
function FotoEntera({ archivo, alt, titulo }: { archivo: string; alt: string; titulo?: string }) {
  const { ancho, alto } = ENTERAS[archivo];
  const srcset = (ext: 'avif' | 'webp') => ANCHOS_ENTERA.map((w) => `${rutaEntera(archivo, w, ext)} ${w}w`).join(', ');
  const sizes = '(max-width: 1000px) 112vw, 700px';
  return (
    <picture>
      <source type="image/avif" srcSet={srcset('avif')} sizes={sizes} />
      <img src={rutaEntera(archivo, 960, 'webp')} srcSet={srcset('webp')} sizes={sizes} alt={alt} title={titulo} width={ancho} height={alto} fetchPriority="high" decoding="async" />
    </picture>
  );
}

function PiezaPortada({ pieza }: { pieza: Pieza }) {
  const { titulo, dato, cifra, filas, total, aviso } = pieza;
  return (
    <div className="ft-pieza">
      {titulo && <div className="ft-pieza-cab"><b>{titulo}</b>{dato && <span>{dato}</span>}</div>}
      {cifra && (
        <div className="ft-pieza-cifra">
          <strong>{cifra.valor}</strong><span>{cifra.etiqueta}</span>
          <i><i style={{ width: `${cifra.parte * 100}%` }} /></i>
        </div>
      )}
      {filas?.map((f) => (
        <div key={f.texto} className="ft-pieza-fila">
          {f.hecho && <span className="ft-pieza-check"><Check size={13} strokeWidth={2.6} /></span>}
          <span className="ft-pieza-texto"><b>{f.texto}</b>{f.detalle && <span>{f.detalle}</span>}</span>
          {f.valor && <b className="ft-pieza-valor">{f.valor}</b>}
          {f.estado && <span className={`hx-pastilla hx-pastilla--${f.estado.tono}`}>{f.estado.texto}</span>}
        </div>
      ))}
      {total && <div className="ft-pieza-total"><span>{total.texto}</span><b>{total.valor}</b></div>}
      {aviso && <p className="ft-pieza-aviso">{aviso}</p>}
    </div>
  );
}

/** La imagen de la portada con la pieza del producto encima. */
export function PortadaFuncion({ path, imagen, pieza, descripcion }: { path: string } & Pick<Portada, 'imagen' | 'pieza' | 'descripcion'>) {
  const entera = imagen?.tipo === 'foto' && imagen.archivo in ENTERAS;
  const tipo = entera ? 'entera' : imagen?.tipo ?? 'sola';
  const titulo = paginaDe(path)?.etiqueta;
  return (
    <figure className={`ft-portada ft-portada--${tipo}`} style={imagen?.tipo === 'objeto' ? { background: imagen.fondo } : undefined}>
      {entera && <FotoEntera archivo={imagen.archivo} alt={imagen.alt} titulo={titulo} />}
      {!entera && imagen?.tipo === 'foto' && <FotoCuadrada archivo={imagen.archivo} alt={imagen.alt} titulo={titulo} encuadre={imagen.encuadre} sizes="(max-width: 1000px) 94vw, 600px" prioridad />}
      {imagen?.tipo === 'objeto' && <Image src={imagen.src} alt={imagen.alt} title={titulo} width={880} height={440} sizes="(max-width: 1000px) 94vw, 620px" priority />}
      <div aria-hidden><PiezaPortada pieza={pieza} /></div>
      <figcaption className="hx-oculto">{descripcion}</figcaption>
    </figure>
  );
}

const ICONO: Record<string, typeof Tag> = { '/precios': Tag, '/seguridad': ShieldCheck, '/comparativa': Scale };
/** Páginas sin foto propia: la portada de la guía que habla de lo mismo. */
const GUIA_DE: Record<string, string> = {
  '/funcionalidades/facturacion': 'facturacion-electronica-verifactu',
  '/comparativa': 'bsport-vs-timp',
  '/precios': 'software-pilates-gratis',
};

/**
 * La imagen de una página en pequeño: la suya, la portada de la guía o, si no tiene ninguna, un icono sobre menta. Lleva su `alt` para los
 * buscadores, pero va `aria-hidden`: el enlace que la envuelve ya dice a dónde lleva.
 */
export function MiniaturaFuncion({ path, sizes = '(max-width: 720px) 90vw, 320px' }: { path: string; sizes?: string }) {
  const imagen = (portadaDe(path) ?? solucionDe(path))?.imagen;
  const slug = slugDe(path);
  const slugGuia = GUIA_DE[path] ?? (path.startsWith('/recursos/') ? slug : undefined);
  const guia = slugGuia ? portadaDeGuia(slugGuia) : undefined;
  const Icono = ICONO[path] ?? BookOpen;
  return (
    <span className="ft-mini" aria-hidden="true" style={imagen?.tipo === 'objeto' ? { background: imagen.fondo } : undefined}>
      {imagen?.tipo === 'foto' ? <FotoCuadrada archivo={imagen.archivo} alt={imagen.alt} encuadre={imagen.encuadre} sizes={sizes} />
        : imagen ? <Image src={imagen.src} alt={imagen.alt} width={880} height={440} sizes={sizes} />
        : guia ? <FotoBlog foto={guia} sizes={sizes} decorativa />
        : <Icono size={44} strokeWidth={1.3} aria-hidden />}
    </span>
  );
}

/** «Sigue por aquí»: las páginas relacionadas del registro, cada una con su imagen. */
export function Relacionadas({ path }: { path: string }) {
  const relacionadas = relacionadasDe(path);
  if (relacionadas.length === 0) return null;
  return (
    <section className="ft-rel-zona">
      <div className="hx-rel">
        <h2 className="hx-rel-titulo">Sigue por aquí</h2>
        <div className="ft-rel-rejilla">
          {relacionadas.map((r) => (
            <Link key={r.path} href={r.path} className="hx-rel-card">
              <MiniaturaFuncion path={r.path} />
              <b>{r.etiqueta}</b>
              <span>{r.resumen ?? r.descripcion}</span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
