'use client';

// Tentare Bio dentro del editor común: bloques a la izquierda, la página en el
// centro (el mismo componente que la pública) y el diseño a la derecha.
// «Guardar borrador» no cambia nada público; «Publicar» sí.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ChevronRight, Eye, EyeOff, GripVertical, PlusCircle, Trash2, X } from 'lucide-react';
import { Interruptor } from '@/components/ui/interruptor';
import { ICONOS, IconoBio, PaginaBio } from '@/components/bio/pagina-bio';
import { MarcoIphone, PANTALLA_IPHONE, useEscalaIphone } from '@/components/ui/marco-iphone';
import { authHeader } from '@/lib/api-client';
import { supabase } from '@/lib/db/supabase';
import { redimensionarImagen, LADO_BANNER } from '@/lib/imagen-cliente';
import { crearHistorial, deshacer, registrar, rehacer, type Historial } from '@/lib/editor-web/borrador';
import {
  BIO_ETIQUETA_MAX, BIO_FOTOS_MAX, BIO_SUBTITULO_MAX, BIO_TEXTO_MAX, BUCKET_BORRADOR, DESTINOS, ETIQUETA_DESTINO,
  TEMAS, archivosDe, comparable, embebidoDe, enlaceNuevo, hrefDestino, moverBloque, tituloEnlace, urlPropia,
  type Bloque, type Destino, type DisenoBio, type DocumentoBio,
} from '@/lib/bio/documento';
import type { DatosBio } from '@/lib/bio/servidor';
import { TIPOGRAFIAS } from '@/lib/student/apariencia';
import { tramosQr } from '@/lib/qr/escaparate';
import { useStudio } from '@/lib/studio-context';
import { ERROR_RED } from '@/lib/errores';
import { cn, uid, uuidV4 } from '@/lib/utils';
import { Marco, campo, icono, type PropsPagina } from './marco';

type Respuesta = { borrador: DocumentoBio; publicado: DocumentoBio | null; version: string | null; datos: DatosBio; urls: Record<string, string> };

const NOMBRE_TIPO = { cuadricula: 'Cuadrícula de fotos', carrusel: 'Carrusel', video: 'Vídeo', spotify: 'Spotify', titulo: 'Título de sección', texto: 'Texto', pregunta: 'Pregunta frecuente', proximas: 'Próximas clases', precios: 'Bonos y tarifas', prueba: 'Clase de prueba' } as const;
const iconoDe = (b: Bloque) => (b.tipo === 'enlace' ? (b.destino ? ICONOS[b.destino] : 'enlace') : ({ cuadricula: 'galeria', carrusel: 'galeria', video: 'galeria', spotify: 'musica', proximas: 'horario', precios: 'bonos', prueba: 'prueba', titulo: 'enlace', texto: 'enlace', pregunta: 'enlace' } as const)[b.tipo]);
const MARCAS = ['#6b7f5e', '#b5634a', '#8a5a83', '#2f5d8a', '#1c1c1c'];
const nombreDe = (b: Bloque) => (b.tipo === 'enlace' ? tituloEnlace(b) || 'Enlace' : NOMBRE_TIPO[b.tipo]);

export function PaginaBioEditor({ slug, onPagina }: PropsPagina) {
  const escala = useEscalaIphone();
  const { studio } = useStudio();
  const [datos, setDatos] = useState<DatosBio | null>(null);
  const [hist, setHist] = useState<Historial<DocumentoBio> | null>(null);
  const [guardado, setGuardado] = useState('');
  const [publicado, setPublicado] = useState<DocumentoBio | null>(null);
  // Nombre de archivo → dónde verlo aquí (enlace temporal, o la copia local de lo aún sin subir).
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [elegido, setElegido] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  // Mientras se envía no se edita: la respuesta sustituye el documento.
  const [enviando, setEnviando] = useState(false);
  const version = useRef<string | null>(null);
  const [nota, setNota] = useState<{ texto: string; error: boolean } | null>(null);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        const res = await fetch('/api/bio', { headers: await authHeader() });
        const r = (await res.json()) as Respuesta & { error?: string };
        if (!vivo) return;
        if (!res.ok) { setNota({ texto: r.error ?? ERROR_RED, error: true }); return; }
        setDatos(r.datos);
        version.current = r.version;
        setHist(crearHistorial(r.borrador));
        setGuardado(JSON.stringify(r.borrador));
        setPublicado(r.publicado);
        setUrls(r.urls);
      } catch { if (vivo) setNota({ texto: ERROR_RED, error: true }); }
    })();
    return () => { vivo = false; };
  }, []);

  const doc = hist?.presente ?? null;
  const actual = useMemo(() => (doc ? JSON.stringify(doc) : ''), [doc]);
  const sinGuardar = !!doc && actual !== guardado;
  const sinPublicar = !!doc && (!publicado || comparable(doc) !== comparable(publicado));

  const cambiar = useCallback((f: (d: DocumentoBio) => DocumentoBio, clave?: string) => {
    setNota(null);
    setHist((h) => h && registrar(h, f(h.presente), clave));
  }, []);
  const diseno = (parte: Partial<DisenoBio>, clave?: string) => cambiar((d) => ({ ...d, diseno: { ...d.diseno, ...parte } }), clave);
  const bloque = (id: string, parte: Partial<Bloque>, clave?: string) =>
    cambiar((d) => ({ ...d, bloques: d.bloques.map((b) => (b.id === id ? ({ ...b, ...parte } as Bloque) : b)) }), clave);

  // Lo elegido no se sube hasta guardar, y sube a la zona privada: nada es público hasta publicar.
  const porSubir = useRef(new Map<string, File>());

  async function subirPendientes(d: DocumentoBio): Promise<boolean> {
    if (!studio) return false;
    for (const nombre of archivosDe(d)) {
      const file = porSubir.current.get(nombre);
      if (!file) continue;
      const { error } = await supabase.storage.from(BUCKET_BORRADOR).upload(`${studio.id}/${nombre}`, file, { contentType: file.type, cacheControl: '300', upsert: true });
      if (error) return false;
      porSubir.current.delete(nombre);
    }
    return true;
  }

  async function enviar(publicar: boolean) {
    if (!doc) return;
    setOcupado(true);
    setEnviando(true);
    try {
      if (!(await subirPendientes(doc))) { setNota({ texto: 'No se ha podido subir un archivo. No se ha guardado nada.', error: true }); return; }
      const res = await fetch(publicar ? '/api/bio/publicar' : '/api/bio', {
        method: publicar ? 'POST' : 'PUT', headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
        body: JSON.stringify({ doc, version: version.current }),
      });
      const r = (await res.json()) as { doc: DocumentoBio; publicado: DocumentoBio | null; sinBorrar: boolean; version: string; error?: string };
      if (!res.ok) { setNota({ texto: r.error ?? ERROR_RED, error: true }); return; }
      version.current = r.version;
      // Lo que quedó guardado manda: el servidor descarta lo que no vale (un enlace a medias).
      setHist(crearHistorial(r.doc));
      setGuardado(JSON.stringify(r.doc));
      if (r.publicado) setPublicado(r.publicado);
      setNota(r.sinBorrar
        ? { texto: 'Publicado. Un archivo retirado se borrará en las próximas horas.', error: false }
        : { texto: publicar ? 'Publicado. Ya se ve en tu enlace.' : 'Borrador guardado. Tu página no ha cambiado.', error: false });
    } catch { setNota({ texto: ERROR_RED, error: true }); } finally { setOcupado(false); setEnviando(false); }
  }

  async function subir(file: File, poner: (url: string) => void) {
    setOcupado(true);
    try {
      const listo = file.type.startsWith('image/') ? await redimensionarImagen(file, LADO_BANNER) : file;
      if (listo.size > 8 * 1024 * 1024) { setNota({ texto: 'El archivo pesa más de 8 MB.', error: true }); return; }
      const nombre = `${uuidV4()}.${listo.type.split('/')[1]}`;
      porSubir.current.set(nombre, listo);
      setUrls((u) => ({ ...u, [nombre]: URL.createObjectURL(listo) }));
      poner(nombre);
    } finally { setOcupado(false); }
  }

  function anadir(tipo: 'enlace' | 'destacado' | 'cuadricula' | 'carrusel' | 'video' | 'spotify' | 'proximas' | 'precios' | 'prueba' | 'titulo' | 'texto' | 'pregunta') {
    const id = uid();
    const nuevo: Bloque =
      tipo === 'enlace' || tipo === 'destacado' ? { ...enlaceNuevo(id, 'reservar'), vista: tipo === 'destacado' ? 'foto' : 'normal' }
      : tipo === 'cuadricula' || tipo === 'carrusel' ? { id, tipo, visible: true, fotos: [] }
      : tipo === 'proximas' || tipo === 'precios' || tipo === 'prueba' ? { id, tipo, visible: true }
      : tipo === 'titulo' || tipo === 'texto' || tipo === 'pregunta' ? { id, tipo, visible: true, titulo: '', texto: '' }
      : { id, tipo, visible: true, url: '' };
    cambiar((d) => ({ ...d, bloques: [...d.bloques, nuevo] }));
    setElegido(id);
    setMenu(false);
  }

  const sensores = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  return (
    <Marco
      pagina="bio" onPagina={onPagina}
      historia={{
        puedeDeshacer: !enviando && !!hist?.pasado.length, puedeRehacer: !enviando && !!hist?.futuro.length,
        deshacer: () => setHist((h) => h && deshacer(h)), rehacer: () => setHist((h) => h && rehacer(h)),
      }}
      verHref={`/bio/${slug}`}
      secundario={(
        <button type="button" onClick={() => void enviar(false)} disabled={!sinGuardar || ocupado} className="h-8 rounded-lg border border-border bg-background px-3 text-[13px] font-semibold disabled:opacity-40">
          Guardar borrador
        </button>
      )}
      guardar={{ onClick: () => void enviar(true), disabled: !sinPublicar || ocupado, guardando: ocupado, texto: 'Publicar' }}
      hayCambios={sinGuardar}
      aviso={nota ?? (doc && sinPublicar ? { texto: 'Hay cambios sin publicar: tu página no cambia hasta que pulses Publicar.', error: false } : null)}
      izquierda={!doc || !datos ? <p className="p-4 text-sm text-muted-foreground">Cargando…</p> : (
        <div className="pb-3" inert={enviando}>
          <Grupo titulo="Texto bajo el nombre">
            <textarea className={campo} rows={3} maxLength={BIO_TEXTO_MAX} value={doc.texto} aria-label="Texto bajo el nombre"
              onChange={(e) => cambiar((d) => ({ ...d, texto: e.target.value }), 'texto')} />
            <Fila etiqueta="Mostrar mis redes"><Interruptor on={doc.verRedes} ariaLabel="Mostrar mis redes" onChange={(v) => cambiar((d) => ({ ...d, verRedes: v }))} /></Fila>
          </Grupo>
          <p className="border-t border-border px-4 pb-1 pt-3 text-[13px] font-semibold">Bloques</p>
          <DndContext sensors={sensores} collisionDetection={closestCenter} onDragEnd={({ active, over }) => {
            if (over) cambiar((d) => ({ ...d, bloques: moverBloque(d.bloques, String(active.id), d.bloques.findIndex((b) => b.id === over.id)) }));
          }}>
            <SortableContext items={doc.bloques.map((b) => b.id)} strategy={verticalListSortingStrategy}>
              <ul>
                {doc.bloques.map((b) => (
                  <FilaBloque key={b.id} bloque={b} datos={datos} abierto={elegido === b.id}
                    abrir={() => setElegido(elegido === b.id ? null : b.id)}
                    ver={() => bloque(b.id, { visible: !b.visible })}
                    quitar={() => cambiar((d) => ({ ...d, bloques: d.bloques.filter((x) => x.id !== b.id) }))}>
                    <Ajustes bloque={b} datos={datos} urls={urls} poner={(p, clave) => bloque(b.id, p, clave)} subir={subir} />
                    <label className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">Ocultar después del
                      <input type="date" className={cn(campo, 'w-auto')} value={b.hasta ?? ''} onChange={(e) => bloque(b.id, { hasta: e.target.value || undefined })} />
                    </label>
                  </FilaBloque>
                ))}
              </ul>
            </SortableContext>
          </DndContext>
          <button type="button" onClick={() => setMenu((m) => !m)} aria-expanded={menu} className="flex min-h-10 w-full items-center gap-2 px-4 text-[13px] font-medium text-info">
            <PlusCircle size={16} />Añadir bloque
          </button>
          {menu && (
            <div className="mx-3 rounded-xl border border-border bg-background p-1">
              {([['proximas', 'Próximas clases'], ['precios', 'Bonos y tarifas'], ['prueba', 'Clase de prueba'], ['enlace', 'Enlace'], ['destacado', 'Enlace destacado'], ['cuadricula', 'Cuadrícula de fotos'], ['carrusel', 'Carrusel'], ['video', 'Vídeo de YouTube o TikTok'], ['spotify', 'Spotify'], ['titulo', 'Título de sección'], ['texto', 'Texto'], ['pregunta', 'Pregunta frecuente']] as const).map(([t, n]) => (
                <button key={t} type="button" onClick={() => anadir(t)} className="block min-h-9 w-full rounded-lg px-3 text-left text-[13px] hover:bg-muted">{n}</button>
              ))}
            </div>
          )}
          {publicado && <Grupo titulo="Tu enlace"><a className="break-all text-[13px] text-info" href={`/bio/${slug}`} target="_blank" rel="noreferrer">/bio/{slug}</a><Qr slug={slug} marca={!datos.puedeOcultarMarca || publicado.diseno.verMarca} /></Grupo>}
        </div>
      )}
      derecha={doc && datos && (
        <aside inert={enviando} className="max-h-[45%] shrink-0 overflow-y-auto rounded-xl border border-border bg-background md:max-h-none md:w-[300px]" aria-label="Diseño">
          <p className="px-4 py-3 text-[13px] font-semibold">Diseño</p>
          <Grupo titulo="Tema">
            <div className="grid grid-cols-3 gap-2">
              {TEMAS.map((t) => {
                const puesto = Object.entries(t.diseno).every(([k, v]) => doc.diseno[k as keyof DisenoBio] === v);
                return (
                  <button key={t.id} type="button" aria-pressed={puesto} onClick={() => diseno(t.diseno)} className={cn('rounded-xl border p-1 text-[11.5px]', puesto ? 'border-foreground font-semibold' : 'border-border')}>
                    <span aria-hidden className="mb-1 flex h-14 flex-col justify-end gap-1 rounded-lg p-1.5" style={{ background: 'fondoColor2' in t.diseno ? `linear-gradient(170deg, ${t.diseno.fondoColor}, ${t.diseno.fondoColor2})` : t.diseno.fondoColor, border: '1px solid rgba(0,0,0,.08)' }}>
                      {[0, 1].map((i) => <span key={i} className="h-2.5 w-full" style={{ background: t.diseno.forma === 'contorno' ? 'transparent' : t.diseno.botonFondo, border: `1px solid ${t.diseno.forma === 'contorno' ? t.diseno.botonTexto : 'rgba(0,0,0,.1)'}`, borderRadius: t.diseno.forma === 'recto' ? 1 : 4 }} />)}
                    </span>
                    {t.nombre}
                  </button>
                );
              })}
            </div>
          </Grupo>
          <Grupo titulo="Color de marca">
            <div className="flex flex-wrap items-center gap-2">
              {[datos.color, ...MARCAS.filter((c) => c !== datos.color.toLowerCase())].map((c, i) => {
                const puesto = i === 0 ? doc.diseno.marca === null : doc.diseno.marca === c;
                return <button key={c} type="button" aria-pressed={puesto} aria-label={i === 0 ? 'El color de tu estudio' : `Color ${c}`} onClick={() => diseno({ marca: i === 0 ? null : c })}
                  className={cn('size-8 rounded-full border border-black/10', puesto && 'ring-2 ring-foreground ring-offset-2 ring-offset-background')} style={{ background: c }} />;
              })}
              <input type="color" aria-label="Otro color" value={doc.diseno.marca ?? '#6b7f5e'} onChange={(e) => diseno({ marca: e.target.value }, 'marca')} className="h-8 w-10 rounded-lg border border-border bg-background" />
            </div>
          </Grupo>
          <p className="border-t border-border px-4 pb-1 pt-3 text-[13px] font-semibold">Personalizar</p>
          <Plegable titulo="Cabecera">
            <Opciones valor={doc.diseno.cabecera} opciones={[['inmersiva', 'Inmersiva'], ['banner', 'Panorámica'], ['foto', 'Clásica'], ['portada', 'Portada']]} elegir={(cabecera) => diseno({ cabecera })} />
            <Archivo tipo="image/png,image/jpeg,image/webp" url={doc.diseno.cabeceraArchivo} texto="Subir otra imagen" ocupado={ocupado}
              subir={(f) => void subir(f, (u) => diseno({ cabeceraArchivo: u }))} quitar={() => diseno({ cabeceraArchivo: null })} />
            <Opciones etiqueta="Título" valor={doc.diseno.titulo} opciones={[['s', 'Pequeño'], ['m', 'Mediano'], ['l', 'Grande']]} elegir={(titulo) => diseno({ titulo })} />
          </Plegable>
          <Plegable titulo="Fondo">
            <Opciones valor={doc.diseno.fondo} opciones={[['plano', 'Color'], ['degradado', 'Degradado'], ['imagen', 'Imagen'], ['video', 'Vídeo']]}
              elegir={(fondo) => diseno(fondo === doc.diseno.fondo ? {} : { fondo, fondoArchivo: null })} />
            <Color etiqueta="Color" valor={doc.diseno.fondoColor} poner={(v) => diseno({ fondoColor: v }, 'fondoColor')} />
            {doc.diseno.fondo === 'degradado' && <Color etiqueta="Segundo color" valor={doc.diseno.fondoColor2} poner={(v) => diseno({ fondoColor2: v }, 'fondoColor2')} />}
            {(doc.diseno.fondo === 'imagen' || doc.diseno.fondo === 'video') && (
              <Archivo tipo={doc.diseno.fondo === 'video' ? 'video/mp4,video/webm' : 'image/png,image/jpeg,image/webp'} url={doc.diseno.fondoArchivo}
                texto={doc.diseno.fondo === 'video' ? 'Subir vídeo (máx. 8 MB)' : 'Subir imagen'} ocupado={ocupado}
                subir={(f) => void subir(f, (u) => diseno({ fondoArchivo: u }))} quitar={() => diseno({ fondoArchivo: null })} />
            )}
          </Plegable>
          <Plegable titulo="Botones">
            <Opciones valor={doc.diseno.forma} opciones={[['recto', 'Recto'], ['redondo', 'Redondo'], ['contorno', 'Contorno']]} elegir={(forma) => diseno({ forma })} />
            <p className="pt-1 text-[12px] text-muted-foreground">Sombra</p>
            <Opciones valor={doc.diseno.sombra} opciones={[['ninguna', 'Ninguna'], ['suave', 'Suave'], ['solida', 'Sólida']]} elegir={(sombra) => diseno({ sombra })} />
            <Color etiqueta="Fondo del botón" valor={doc.diseno.botonFondo} poner={(v) => diseno({ botonFondo: v }, 'botonFondo')} />
            <Color etiqueta="Texto del botón" valor={doc.diseno.botonTexto} poner={(v) => diseno({ botonTexto: v }, 'botonTexto')} />
            <Color etiqueta="Texto de la página" valor={doc.diseno.texto} poner={(v) => diseno({ texto: v }, 'colorTexto')} />
          </Plegable>
          <Plegable titulo="Tipografía">
            <select className={campo} aria-label="Tipografía" value={doc.diseno.fuente} onChange={(e) => diseno({ fuente: e.target.value })}>
              {TIPOGRAFIAS.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </select>
          </Plegable>
          <Plegable titulo="Marca de Tentare">
            <Fila etiqueta="Mostrar en la página y en el QR">
              <Interruptor on={doc.diseno.verMarca || !datos.puedeOcultarMarca} disabled={!datos.puedeOcultarMarca} ariaLabel="Mostrar la marca de Tentare" onChange={(verMarca) => diseno({ verMarca })} />
            </Fila>
            {!datos.puedeOcultarMarca && <p className="text-[12px] text-muted-foreground">En Founding Studio no se puede ocultar. Se puede con Estudio o Cadena.</p>}
          </Plegable>
        </aside>
      )}
    >
      <MarcoIphone escala={escala} tinta="auto" indicador="auto" aria-label="Vista previa">
        <div className="overflow-y-auto" style={{ width: PANTALLA_IPHONE.ancho, height: PANTALLA_IPHONE.alto }}>
          {/* Arriba, el hueco de la isla y la hora, como en el teléfono. */}
          {doc && datos && <PaginaBio doc={doc} urls={urls} datos={datos} previa className="min-h-full pt-[54px]" />}
        </div>
      </MarcoIphone>
    </Marco>
  );
}

function Grupo({ titulo, children }: { titulo: string; children: ReactNode }) {
  return <div className="space-y-2 border-t border-border px-4 py-3"><p className="text-[12px] font-semibold">{titulo}</p>{children}</div>;
}
function Plegable({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <details className="group border-t border-border">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 text-[13px] [&::-webkit-details-marker]:hidden">{titulo}<ChevronRight size={16} aria-hidden className="text-muted-foreground group-open:rotate-90" /></summary>
      <div className="space-y-2 px-4 pb-3">{children}</div>
    </details>
  );
}
function Fila({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return <div className="flex items-center justify-between gap-2 text-[13px]"><span>{etiqueta}</span>{children}</div>;
}
function Opciones<T extends string>({ valor, opciones, elegir, etiqueta }: { valor: T; opciones: readonly (readonly [T, string])[]; elegir: (v: T) => void; etiqueta?: string }) {
  return (
    <div>
      {etiqueta && <p className="pb-1 text-[12px] text-muted-foreground">{etiqueta}</p>}
      <div className="grid grid-cols-2 gap-1" role="group" aria-label={etiqueta}>
        {opciones.map(([v, n]) => (
          <button key={v} type="button" aria-pressed={v === valor} onClick={() => elegir(v)}
            className={cn('min-h-9 rounded-lg border px-2 text-[12px]', v === valor ? 'border-foreground bg-muted font-semibold' : 'border-border')}>{n}</button>
        ))}
      </div>
    </div>
  );
}
function Color({ etiqueta, valor, poner }: { etiqueta: string; valor: string; poner: (v: string) => void }) {
  return <label className="flex items-center justify-between gap-2 text-[13px]">{etiqueta}<input type="color" value={valor} onChange={(e) => poner(e.target.value)} className="h-8 w-12 rounded-lg border border-border bg-background" /></label>;
}
function Archivo({ tipo, url, texto, ocupado, subir, quitar }: { tipo: string; url: string | null; texto: string; ocupado: boolean; subir: (f: File) => void; quitar: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <label className="flex min-h-9 flex-1 cursor-pointer items-center justify-center rounded-lg border border-border text-[13px] focus-within:ring-2">
        {ocupado ? 'Subiendo…' : texto}
        <input type="file" accept={tipo} disabled={ocupado} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) subir(f); }} />
      </label>
      {url && <button type="button" onClick={quitar} className={icono} aria-label="Quitar archivo"><X size={16} /></button>}
    </div>
  );
}

function FilaBloque({ bloque: b, datos, abierto, abrir, ver, quitar, children }: {
  bloque: Bloque; datos: DatosBio; abierto: boolean; abrir: () => void; ver: () => void; quitar: () => void; children: ReactNode;
}) {
  const { setNodeRef, attributes, listeners, transform, transition } = useSortable({ id: b.id });
  const falta = b.tipo === 'enlace' && b.destino && !hrefDestino(b.destino, datos.estudio);
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={cn(abierto && 'bg-muted')}>
      <div className="flex min-h-10 items-center gap-1 px-2">
        <button type="button" {...attributes} {...listeners} className={cn(icono, 'cursor-grab touch-none')} aria-label={`Mover ${nombreDe(b)}`}><GripVertical size={14} /></button>
        <IconoBio nombre={iconoDe(b)} className={cn('size-6', !b.visible && 'opacity-40')} />
        <button type="button" onClick={abrir} aria-expanded={abierto} className={cn('min-w-0 flex-1 truncate text-left text-[13px]', !b.visible && 'text-muted-foreground')}>
          {nombreDe(b)}{falta && <span className="block text-[11px] text-muted-foreground">Falta el dato: no se ve</span>}
        </button>
        <button type="button" onClick={ver} className={icono} aria-label={b.visible ? 'Ocultar' : 'Mostrar'}>{b.visible ? <Eye size={15} /> : <EyeOff size={15} />}</button>
        <button type="button" onClick={quitar} className={icono} aria-label="Quitar bloque"><Trash2 size={15} /></button>
      </div>
      {abierto && <div className="space-y-2 px-4 pb-3">{children}</div>}
    </li>
  );
}

function Ajustes({ bloque: b, datos, urls, poner, subir }: {
  bloque: Bloque; datos: DatosBio; urls: Record<string, string>; poner: (p: Partial<Bloque>, clave?: string) => void; subir: (f: File, poner: (url: string) => void) => Promise<void>;
}) {
  if ('fotos' in b) return (
    <>
      <div className="flex flex-wrap gap-2">
        {b.fotos.map((f) => (
          <button key={f} type="button" onClick={() => poner({ fotos: b.fotos.filter((x) => x !== f) })} aria-label="Quitar foto" className="relative size-14 overflow-hidden rounded-lg border border-border">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={urls[f]} alt="" className="size-full object-cover" /><X size={14} className="absolute right-0.5 top-0.5 rounded bg-background" />
          </button>
        ))}
      </div>
      {b.fotos.length < BIO_FOTOS_MAX && <Archivo tipo="image/png,image/jpeg,image/webp" url={null} texto="Añadir foto" ocupado={false} quitar={() => {}}
        subir={(f) => void subir(f, (u) => poner({ fotos: [...b.fotos, u] }))} />}
    </>
  );
  if (b.tipo === 'titulo' || b.tipo === 'texto' || b.tipo === 'pregunta') return (
    <>
      {b.tipo !== 'texto' && <input className={campo} maxLength={BIO_ETIQUETA_MAX} value={b.titulo} aria-label={b.tipo === 'pregunta' ? 'Pregunta' : 'Título'}
        placeholder={b.tipo === 'pregunta' ? '¿Puedo ir sin experiencia?' : 'Empieza aquí'} onChange={(e) => poner({ titulo: e.target.value }, `${b.id}-titulo`)} />}
      {b.tipo !== 'titulo' && <textarea className={campo} rows={3} maxLength={BIO_TEXTO_MAX} value={b.texto} aria-label={b.tipo === 'pregunta' ? 'Respuesta' : 'Texto'}
        placeholder={b.tipo === 'pregunta' ? 'Respuesta' : 'Escribe aquí'} onChange={(e) => poner({ texto: e.target.value }, `${b.id}-texto`)} />}
    </>
  );
  if (b.tipo === 'proximas' || b.tipo === 'precios' || b.tipo === 'prueba') return (
    <p className="text-[12px] text-muted-foreground">{b.tipo === 'proximas' ? 'Sale solo con tus tres próximas clases publicadas.' : b.tipo === 'prueba' ? 'Sale solo si tienes una tarifa de prueba activa.' : 'Sale solo con tus tarifas activas, hasta tres.'}</p>
  );
  if (b.tipo !== 'enlace') {
    const e = embebidoDe(b.url);
    const vale = !!e && (b.tipo === 'spotify') === (e.proveedor === 'spotify');
    return (
      <>
        <input className={campo} value={b.url} onChange={(ev) => poner({ url: ev.target.value }, `url:${b.id}`)} aria-label="Enlace"
          placeholder={b.tipo === 'spotify' ? 'https://open.spotify.com/playlist/…' : 'https://youtu.be/…'} />
        {!vale && <p className="text-[12px] text-muted-foreground">Pega el enlace completo. Sin un enlace válido, este bloque no se guarda.</p>}
      </>
    );
  }
  return (
    <>
      <select className={campo} aria-label="A dónde lleva" value={b.destino ?? 'propio'}
        onChange={(e) => poner(e.target.value === 'propio' ? { destino: null, url: '' } : { destino: e.target.value as Destino, url: null })}>
        {DESTINOS.map((d) => <option key={d} value={d} disabled={!hrefDestino(d, datos.estudio)}>{ETIQUETA_DESTINO[d]}</option>)}
        <option value="propio">Enlace propio</option>
      </select>
      {b.destino === null && (
        <>
          <input className={campo} value={b.url ?? ''} placeholder="https://…" aria-label="Dirección del enlace" onChange={(e) => poner({ url: e.target.value }, `url:${b.id}`)} />
          {!urlPropia(b.url) && <p className="text-[12px] text-muted-foreground">Con https:// y un título. Si no, no se guarda.</p>}
        </>
      )}
      <input className={campo} value={b.etiqueta} maxLength={BIO_ETIQUETA_MAX} aria-label="Título" placeholder={b.destino ? ETIQUETA_DESTINO[b.destino] : 'Título'} onChange={(e) => poner({ etiqueta: e.target.value }, `etiqueta:${b.id}`)} />
      <input className={campo} value={b.subtitulo} maxLength={BIO_SUBTITULO_MAX} aria-label="Subtítulo" placeholder="Subtítulo (opcional)" onChange={(e) => poner({ subtitulo: e.target.value }, `subtitulo:${b.id}`)} />
      <Opciones etiqueta="Formato" valor={b.vista} opciones={[['normal', 'Normal'], ['miniatura', 'Miniatura'], ['foto', 'Foto grande'], ['mosaico', 'Mosaico']]} elegir={(vista) => poner({ vista })} />
      {b.vista !== 'normal' && <Archivo tipo="image/png,image/jpeg,image/webp" url={b.imagen} texto="Subir foto" ocupado={false}
        subir={(f) => void subir(f, (u) => poner({ imagen: u }))} quitar={() => poner({ imagen: null })} />}
    </>
  );
}

/** El QR de la página publicada, como SVG para imprimir. */
function Qr({ slug, marca }: { slug: string; marca: boolean }) {
  function descargar() {
    const { lado, tramos } = tramosQr(`${window.location.origin.replace('//admin.', '//')}/bio/${slug}`);
    const alto = marca ? lado + 4 : lado;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${alto}" width="1024"><rect width="${lado}" height="${alto}" fill="#fff"/>`
      + tramos.map((t) => `<rect x="${t.x}" y="${t.y}" width="${t.ancho}" height="1" fill="#111"/>`).join('')
      + (marca ? `<text x="${lado / 2}" y="${lado + 1.5}" font-family="sans-serif" font-size="2.2" text-anchor="middle" fill="#111">Hecho con Tentare</text>` : '')
      + '</svg>';
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const a = document.createElement('a');
    a.href = url; a.download = `qr-bio-${slug}.svg`; a.click();
    URL.revokeObjectURL(url);
  }
  return <button type="button" onClick={descargar} className="block min-h-9 w-full rounded-lg border border-border text-[13px]">Descargar QR</button>;
}
