// Las secciones del portal /estudios, en el orden de la referencia. Todo en el HTML del servidor:
// los buscadores son formularios GET y funcionan sin JavaScript.
import Link from 'next/link';
import { Armchair, CalendarCheck, Dumbbell, Flower2, Layers, MapPin, Music2, Search, Ticket } from 'lucide-react';
import { LogoTentare } from '@/components/marca/logo-tentare';
import { BadgeAppStore } from '@/components/web/BadgeAppStore';
import { tituloResultados, type CategoriaDirectorio, type FiltroDirectorio } from '@/lib/descubrir/portal';
import type { EstudioEnDirectorio } from '@/lib/descubrir/servidor';
import { Carrusel } from './Carrusel';
import { TarjetaEstudio } from './TarjetaEstudio';
import { CAPTURAS_APP, rutaCapturaApp } from '@/components/web/home/capturas-app';

export const ANCHO = 'mx-auto w-[min(1130px,calc(100%-32px))]';
const TITULAR = '[font-family:var(--font-titular,var(--font-figtree))]';
export const H2 = `text-[26px] font-medium leading-[39px] ${TITULAR}`;
const CHIP = 'inline-flex h-[42px] items-center rounded-[8px] border border-[#4d4d4d] bg-[rgba(20,20,20,.7)] px-3 text-[16px] text-[#f2f2f2] hover:bg-[rgba(20,20,20,.85)] focus-visible:outline-2 focus-visible:outline-white aria-[current]:border-white aria-[current]:bg-white aria-[current]:text-black';
const CAMPO = 'block min-w-0 px-4 py-4 focus-within:bg-[#f7faf8] focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-[var(--w-olive)] sm:px-[30px]';
const ROTULO = 'flex items-center gap-1.5 text-[14px] font-semibold';
// El verde de la portada y el brillo de abajo a la izquierda, con los colores de Tentare.
const FONDO = 'bg-[color-mix(in_srgb,var(--w-olive)_72%,var(--w-olive-hondo))]';
const FONDO_LG = 'lg:bg-[color-mix(in_srgb,var(--w-olive)_72%,var(--w-olive-hondo))]';
const BRILLO = 'bg-[radial-gradient(ellipse_88%_50%_at_30%_108%,#4f9c74_0%,rgba(79,156,116,.45)_45%,transparent_74%)]';
const ENTRADA = 'mt-1 h-6 w-full bg-transparent text-[16px] outline-none placeholder:text-[var(--w-texto-3)]';

export type Disciplina = { id: CategoriaDirectorio; nombre: string };
const ICONOS: Record<CategoriaDirectorio, typeof MapPin> = { reformer: Dumbbell, mat: Layers, yoga: Flower2, barre: Music2 };

export function Heroe({ filtro, disciplinas, lugares }: { filtro: FiltroDirectorio; disciplinas: Disciplina[]; lugares: string[] }) {
  const pedida = disciplinas.find((c) => c.id === filtro.disciplina)?.nombre;
  // Cambiar de disciplina no borra la ciudad; volver a tocar la elegida la quita.
  const acceso = (id: CategoriaDirectorio) => {
    const q = new URLSearchParams();
    if (filtro.donde) q.set('donde', filtro.donde);
    if (filtro.disciplina !== id) q.set('disciplina', id);
    const texto = q.toString();
    return `/estudios${texto ? `?${texto}` : ''}#resultados`;
  };
  return (
    <section className={`relative overflow-hidden lg:h-[515px] lg:text-white ${FONDO_LG}`}>
      <span aria-hidden className={`pointer-events-none absolute inset-0 hidden lg:block ${BRILLO}`} />
      <div className={`${ANCHO} relative z-10 pt-6 lg:pt-[60px]`}>
        <h1 className={`text-[30px] font-bold leading-[1.2] lg:text-[32px] lg:leading-[39px] ${TITULAR}`}>Encuentra y reserva clases en estudios de Pilates y yoga</h1>
        <p className="pb-6 pt-2 text-[16px] leading-6 text-[var(--w-texto-2)] lg:text-white/90">Pilates Reformer, mat, yoga y barre: elige el estudio que mejor te encaje.</p>
      </div>

      {/* En móvil el buscador monta sobre el borde del bloque verde. */}
      <div className={`relative z-10 flow-root ${FONDO} lg:bg-transparent`}>
        <div className={ANCHO}>
          <form id="buscador-principal" action="/estudios#resultados" role="search" className="group relative -mt-4 grid overflow-hidden rounded-[8px] border border-[#c4c4c4] bg-white text-[var(--w-texto)] sm:grid-cols-[2fr_3fr] lg:mt-0 lg:w-[min(600px,56%)]">
            <label className={`${CAMPO} border-b border-[#c4c4c4] sm:border-b-0 sm:border-r`}>
              <span className={ROTULO}><MapPin size={13} aria-hidden />Ubicación</span>
              <input key={filtro.donde} name="donde" list="estudios-lugares" defaultValue={filtro.donde} placeholder="Ciudad o provincia" autoComplete="off" className={ENTRADA} />
            </label>
            <label className={`${CAMPO} pr-14 sm:pr-16`}>
              <span className={ROTULO}><Search size={13} aria-hidden />Disciplina o estudio</span>
              <input key={filtro.que || pedida} name="que" list="estudios-que" defaultValue={filtro.que || pedida} placeholder="Buscar disciplina o estudio" autoComplete="off" className={ENTRADA} />
            </label>
            {/* Como la referencia, en reposo no hay botón: asoma al escribir. Intro busca siempre. */}
            <button type="submit" aria-label="Buscar" className="pointer-events-none absolute bottom-3.5 right-3 flex h-11 w-11 items-center justify-center rounded-[8px] bg-[var(--w-olive)] text-white opacity-0 hover:bg-[var(--w-olive-hondo)] group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-has-[input:not(:placeholder-shown)]:pointer-events-auto group-has-[input:not(:placeholder-shown)]:opacity-100">
              <Search size={18} aria-hidden />
            </button>
          </form>
          <datalist id="estudios-lugares">{lugares.map((l) => <option key={l} value={l} />)}</datalist>
          <datalist id="estudios-que">{disciplinas.map((c) => <option key={c.id} value={c.nombre} />)}</datalist>
          <ul className="flex flex-wrap gap-x-[13px] gap-y-2 pt-4 lg:w-[min(600px,56%)]">
            {disciplinas.map((c) => (
              <li key={c.id}><Link href={acceso(c.id)} aria-current={filtro.disciplina === c.id ? 'page' : undefined} className={CHIP}>{c.nombre}</Link></li>
            ))}
            <li><Link href="/estudios?ver=todos#resultados" className={CHIP}>Ver todos los estudios</Link></li>
          </ul>
        </div>
      </div>

      <div className={`relative ${FONDO} lg:static lg:bg-transparent`}>
        <span aria-hidden className={`pointer-events-none absolute inset-0 lg:hidden ${BRILLO}`} />
        <div className="relative mx-auto h-[350px] w-[min(430px,100%)] overflow-hidden pt-2 lg:absolute lg:bottom-0 lg:right-[max(8px,calc((100%-1130px)/2-40px))] lg:h-[345px] lg:w-[min(500px,44%)] lg:pt-0">
          {/* eslint-disable-next-line @next/next/no-img-element -- recorte ya optimizado, se ancla arriba y se corta abajo */}
          <img src="/portal-estudios/portada.webp" alt="Dos mujeres en ropa deportiva riéndose" width={993} height={1130} fetchPriority="high" className="h-full w-full object-cover object-top" />
        </div>
        <div className="absolute inset-x-4 bottom-3 lg:inset-x-0 lg:bottom-4">
          <div className="lg:mx-auto lg:w-[min(1130px,calc(100%-32px))]">
            <Link href="#publicar-tu-estudio" className={`relative z-10 block rounded-[8px] border border-[color-mix(in_srgb,var(--w-sand)_35%,var(--w-olive))] px-4 py-2 text-[13px] leading-5 text-white/85 hover:border-white/70 focus-visible:outline-2 focus-visible:outline-white lg:w-[358px] ${FONDO}`}>
              <b className="block font-semibold text-white">¿Quieres publicar tu estudio aquí?</b>
              Créalo en Tentare y sal en este directorio.
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

const QUE_PUEDES = [
  { Icono: MapPin, titulo: 'Encuentra tu estudio', texto: 'Busca por ciudad o provincia y por el tipo de clase que quieres.' },
  { Icono: CalendarCheck, titulo: 'Reserva online', texto: 'Mira el horario y los precios de cada estudio y reserva tu plaza.' },
  { Icono: Ticket, titulo: 'Tus bonos a la vista', texto: 'Consulta cuántas clases te quedan y hasta cuándo sirven.' },
];

export function QuePuedesHacer() {
  return (
    <section className={`${ANCHO} py-[60px]`}>
      <div className="flex flex-col items-start gap-3 lg:flex-row lg:items-center lg:justify-center">
        <LogoTentare formato="isotipo" alto={26} decorativo />
        <h2 className={H2}>Qué puedes hacer con Tentare</h2>
      </div>
      <ul className="flex snap-x gap-4 overflow-x-auto pt-6 lg:grid lg:grid-cols-3">
        {QUE_PUEDES.map(({ Icono, titulo, texto }) => (
          <li key={titulo} className="relative min-h-[168px] w-[85%] shrink-0 snap-start rounded-[16px] bg-[var(--w-piedra)] px-4 pb-8 pt-6 sm:w-[60%] lg:w-auto">
            {/* La pestaña del icono, recortada en la esquina. */}
            <span aria-hidden className="absolute right-0 top-0 rounded-bl-[16px] bg-white pb-2 pl-2">
              <span className="flex h-14 w-12 items-center justify-center rounded-[12px] bg-[var(--w-piedra)] text-[var(--w-olive)]"><Icono size={26} /></span>
            </span>
            <h3 className="pr-14 text-[21px] font-semibold leading-8">{titulo}</h3>
            <p className="pt-1 text-[16px] leading-6">{texto}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

const REJILLA = 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3';

export function Resultados({ filtro, estudios, sinClases }: { filtro: FiltroDirectorio; estudios: EstudioEnDirectorio[]; sinClases: boolean }) {
  return (
    <section className={`${ANCHO} py-[46px]`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6">
        <h2 className={H2}>{tituloResultados(filtro)}</h2>
        <Link href="/estudios" className="inline-flex h-11 items-center text-[14px] underline underline-offset-4">Quitar la búsqueda</Link>
      </div>
      {estudios.length
        ? <ul className={`${REJILLA} pt-4`}>{estudios.map((e) => <li key={e.slug}><TarjetaEstudio e={e} marcada={filtro.disciplina} /></li>)}</ul>
        : <p className="pt-2 text-[var(--w-texto-2)]">{sinClases ? 'Ahora mismo no podemos buscar por tipo de clase. Vuelve en un rato.' : 'No hay ningún estudio con esa búsqueda. Prueba con otra ciudad o disciplina.'}</p>}
    </section>
  );
}

// Cada provincia ocupa tantas columnas como estudios tiene (hasta tres): las de uno comparten fila.
const HUECO = ['', '', 'sm:col-span-2', 'sm:col-span-2 lg:col-span-3'];
const DENTRO = ['', '', 'sm:grid-cols-2', 'sm:grid-cols-2 lg:grid-cols-3'];

/** En la portada del directorio: una sola fila, con los recomendados delante. */
export function EstudiosEnTuCiudad({ estudios, provincias }: { estudios: EstudioEnDirectorio[]; provincias: string[] }) {
  return (
    <section className={`${ANCHO} pb-[60px] pt-5`}>
      <h2 className={H2}>Estudios por provincia</h2>
      <p className="text-[16px] text-[var(--w-texto-2)]">Elige tu provincia o desliza para ver más.</p>
      <ul className="flex gap-2 overflow-x-auto pb-1 pt-4 lg:flex-wrap">
        {provincias.map((p) => (
          <li key={p} className="shrink-0">
            <Link href={`/estudios?donde=${encodeURIComponent(p)}#resultados`} className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-[#e0e0e0] bg-white px-3 text-[14px] hover:border-[var(--w-olive)]">
              <MapPin size={14} aria-hidden />{p}
            </Link>
          </li>
        ))}
      </ul>
      <div className="pt-4">
        <Carrusel etiqueta="Estudios" flechas={estudios.length > 3}>
          {estudios.map((e) => <li key={e.slug} className="w-[82%] shrink-0 snap-start sm:w-[calc(50%-8px)] lg:w-[calc((100%-32px)/3)]"><TarjetaEstudio e={e} /></li>)}
        </Carrusel>
      </div>
      <div className="flex justify-center pt-4">
        <Link href="/estudios?ver=todos#resultados" className="inline-flex h-9 items-center rounded-[8px] bg-[#141414] px-5 text-[14px] text-white hover:bg-black">Ver todos los estudios</Link>
      </div>
    </section>
  );
}

export function TodosLosEstudios({ grupos }: { grupos: readonly (readonly [string, EstudioEnDirectorio[]])[] }) {
  return (
    <section className={`${ANCHO} py-[46px]`}>
      <h2 className={H2}>Todos los estudios</h2>
      <div className={`${REJILLA} gap-y-6 pt-4`}>
        {grupos.map(([provincia, suyos]) => {
          const n = Math.min(suyos.length, 3);
          return (
            <section key={provincia} className={`flex flex-col ${HUECO[n]}`}>
              <h3 className="pb-2 text-[16px] font-semibold">{provincia}</h3>
              <ul className={`grid flex-1 gap-4 ${DENTRO[n]}`}>{suyos.map((e) => <li key={e.slug}><TarjetaEstudio e={e} /></li>)}</ul>
            </section>
          );
        })}
      </div>
    </section>
  );
}

// Cómo llega un estudio a la lista (`directorioDeEstudios`): creado en Tentare, con dirección, equipo y clases por delante.
const PASOS = [
  { titulo: 'Crea tu estudio en Tentare', texto: 'Te das de alta y ya tienes tu panel.' },
  { titulo: 'Completa lo imprescindible', texto: 'La dirección, un instructor y clases programadas.' },
  { titulo: 'Ya sales aquí', texto: 'Con tu ficha, tu horario y tus precios. Puedes quitarlo cuando quieras desde el panel.' },
];

export function PublicaTuEstudio() {
  return (
    <section id="publicar-tu-estudio" className={`${ANCHO} scroll-mt-16 py-[60px]`}>
      <h2 className={H2}>¿Quieres publicar tu estudio aquí?</h2>
      <p className="text-[16px] text-[var(--w-texto-2)]">Para salir en este directorio, tu estudio tiene que estar creado en Tentare.</p>
      <ol className="grid gap-3 pt-4 lg:grid-cols-3">
        {PASOS.map((paso, i) => (
          <li key={paso.titulo} className="rounded-[8px] border border-[#e0e0e0] p-4">
            <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--w-olive)] text-[14px] font-semibold text-white">{i + 1}</span>
            <h3 className="pt-3 text-[16px] font-semibold">{paso.titulo}</h3>
            <p className="pt-1 text-[16px] leading-6 text-[var(--w-texto-2)]">{paso.texto}</p>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-5">
        <Link href="/crear-estudio" className="inline-flex h-11 items-center rounded-[8px] bg-[var(--w-olive)] px-6 text-[14px] text-white hover:bg-[var(--w-olive-hondo)]">Crear mi estudio</Link>
        <Link href="/precios" className="inline-flex h-11 items-center text-[14px] underline underline-offset-4">Empieza gratis: ver precios</Link>
      </div>
    </section>
  );
}

const SELECTOR = 'h-11 rounded-[8px] border border-[#d9d9d9] bg-white px-3 text-[16px] sm:h-9 sm:text-[14px]';

export function ProbarAlgoNuevo({ disciplinas, lugares, conFoto }: { disciplinas: Disciplina[]; lugares: string[]; conFoto: EstudioEnDirectorio[] }) {
  return (
    <section className="bg-[#f7faf8] py-[46px]">
      <div className={ANCHO}>
        <div className="grid items-center gap-8 lg:grid-cols-[1fr_500px]">
          <div>
            <h2 className={H2}>¿Te apetece cambiar de clase?</h2>
            <p className="max-w-[550px] pt-2 text-[16px] leading-6 text-[var(--w-texto-2)]">Elige dónde y qué quieres practicar y mira qué estudios hay.</p>
            <form action="/estudios#resultados" className="flex flex-wrap items-center gap-2 pt-8 lg:pt-16">
              <span className="text-[16px] font-semibold">Ver estudios en</span>
              <select name="donde" aria-label="Provincia" className={`${SELECTOR} w-[200px]`}>
                <option value="">Cualquier provincia</option>
                {lugares.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
              <select name="disciplina" aria-label="Disciplina" className={`${SELECTOR} w-[190px]`}>
                <option value="">Cualquier disciplina</option>
                {disciplinas.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
              </select>
              <button type="submit" className="h-9 rounded-[8px] bg-[var(--w-olive)] px-4 text-[14px] text-white hover:bg-[var(--w-olive-hondo)]">Ver</button>
            </form>
          </div>
          {conFoto.length > 0 && (
            <div className="relative h-[230px]">
              {conFoto.map((e, i) => (
                <span key={e.slug} className={`absolute block w-[55%] bg-white p-2 shadow-md ${i ? 'right-0 top-11 rotate-3' : 'left-0 top-0 -rotate-3'}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- foto del estudio, de un host que no está en la lista de next/image */}
                  <img src={e.foto!} alt={`Foto de ${e.nombre}`} loading="lazy" decoding="async" className="aspect-[3/2] w-full object-cover" />
                </span>
              ))}
            </div>
          )}
        </div>
        <ul className="flex gap-4 overflow-x-auto pt-12">
          {[{ href: '/estudios?ver=todos#resultados', nombre: 'Estudios', Icono: MapPin }, ...disciplinas.map((d) => ({ href: `/estudios?disciplina=${d.id}#resultados`, nombre: d.nombre, Icono: ICONOS[d.id] }))].map(({ href, nombre, Icono }) => (
            <li key={nombre} className="shrink-0">
              <Link href={href} className="flex h-[106px] w-[148px] flex-col justify-center gap-3 rounded-[8px] border border-[#e0e0e0] bg-white px-4 text-[14px] shadow-sm hover:border-[var(--w-olive)]">
                <Icono size={20} aria-hidden />{nombre}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

// Capturas reales de la app de la alumna con datos de muestra (las de la web de Tentare).
const DESDE_LA_APP = [
  { captura: CAPTURAS_APP.reservar, encuadre: 'object-[50%_52%]', Icono: CalendarCheck, titulo: 'Reserva en un momento', texto: 'Elige día y hora. Si está completa y tu estudio tiene lista de espera, apúntate.' },
  { captura: CAPTURAS_APP.elegirReformer, encuadre: 'object-[50%_68%]', Icono: Armchair, titulo: 'Elige tu sitio', texto: 'En los estudios que lo tienen activado, escoges tu reformer antes de llegar.' },
  { captura: CAPTURAS_APP.miPlan, encuadre: 'object-[50%_20%]', Icono: Ticket, titulo: 'Tu bono, a la vista', texto: 'Cuántas clases te quedan, hasta cuándo sirven y para qué clases.' },
];

export function DesdeLaApp() {
  return (
    <section className={`${ANCHO} py-[60px]`}>
      <h2 className={H2}>Reserva sin llamar ni escribir</h2>
      <p className="text-[16px] text-[var(--w-texto-2)]">Lo que haces desde la app de tu estudio.</p>
      <ul className="grid gap-3 pt-4 lg:grid-cols-3">
        {DESDE_LA_APP.map(({ captura, encuadre, Icono, titulo, texto }) => (
          <li key={captura.n} className="rounded-[8px] border border-[#e0e0e0] p-4">
            <span className="block h-[140px] overflow-hidden rounded-[8px] border border-[#e0e0e0]">
              {/* eslint-disable-next-line @next/next/no-img-element -- captura propia ya optimizada */}
              <img src={rutaCapturaApp(captura.n, 780, 'webp')} alt="" loading="lazy" decoding="async" className={`h-full w-full object-cover ${encuadre}`} />
            </span>
            <h3 className="flex items-center gap-2 pt-3 text-[16px] font-semibold"><Icono size={16} aria-hidden />{titulo}</h3>
            <p className="pt-1 text-[16px] leading-6 text-[var(--w-texto-2)]">{texto}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function LaApp({ estudio }: { estudio?: EstudioEnDirectorio }) {
  return (
    <section className={`${ANCHO} grid items-center gap-10 py-[60px] lg:grid-cols-[1fr_1fr]`}>
      <div>
        <h2 className={H2}>Llévate tu estudio en el iPhone</h2>
        <p className="max-w-[560px] pb-5 pt-1 text-[16px] leading-6 text-[var(--w-texto-2)]">Descarga la app de Tentare y entra con el correo que usas en tu estudio.</p>
        <BadgeAppStore alto={50} />
      </div>
      <div className="relative mx-auto h-[500px] w-full max-w-[420px]">
        {estudio?.foto && (
          <span className="absolute right-0 top-[150px] block w-[62%] rotate-6 bg-white p-2 shadow-md">
            {/* eslint-disable-next-line @next/next/no-img-element -- foto del estudio, de un host que no está en la lista de next/image */}
            <img src={estudio.foto} alt={`Foto de ${estudio.nombre}`} loading="lazy" decoding="async" className="aspect-[3/2] w-full object-cover" />
          </span>
        )}
        <span className="absolute left-1/2 top-0 block w-[236px] -translate-x-1/2 overflow-hidden rounded-[38px] border-8 border-[#141414] bg-white shadow-xl">
          {/* eslint-disable-next-line @next/next/no-img-element -- captura propia ya optimizada */}
          <img src={rutaCapturaApp(CAPTURAS_APP.inicio.n, 780, 'webp')} alt="La app de Tentare en un iPhone" width={780} height={1696} loading="lazy" decoding="async" className="block h-auto w-full" />
        </span>
      </div>
    </section>
  );
}
