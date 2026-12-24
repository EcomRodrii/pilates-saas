'use client';

// «Preferencias» de la web, con la disposición de las de Shopify: un título por
// bloque y debajo su tarjeta. Cada tarjeta usa lo que el software ya tiene; lo
// que allí no tiene equivalente aquí no sale (no hay interruptores de adorno).

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { DetallePaginaPublica } from '@/components/configuracion/pagina-publica';
import { useAvisoAlSalir } from './aviso-al-salir';
import { BuscadorEnLaApp } from '@/components/configuracion/buscador-en-la-app';
import { GestionDominios } from '@/components/widgets/dominios';
import { CamposForm } from '@/components/theme/inspector-campos-form';
import { fetchThemeParaEditar, publicarThemeApi } from '@/lib/api-client';
import { leerPaginaPublica } from '@/lib/pagina-publica-cliente';
import type { EstadoPaginaPublica } from '@/lib/configuracion/pagina-publica';
import { guardarDominiosWidget } from '@/lib/widgets/guardar-dominios';
import { metadatosPublicos } from '@/lib/theme/seo-publico';
import { SEO_DESCRIPCION_MAX, SEO_TITULO_MAX } from '@/lib/theme-schema';
import { useStudio } from '@/lib/studio-context';
import { mensajeSeguro, ERROR_RED } from '@/lib/errores';
import type { MostrarToast } from '@/components/ui/toast';

const campo = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px]';

interface Seo { seoTitulo: string; seoDescripcion: string; seoImagenUrl: string }

function Bloque({ titulo, detalle, children }: { titulo: string; detalle?: string; children: ReactNode }) {
  return (
    <section aria-label={titulo} className="space-y-2">
      <h2 className="text-[14px] font-semibold text-foreground">{titulo}</h2>
      {detalle && <p className="text-[13px] text-muted-foreground">{detalle}</p>}
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm">{children}</div>
    </section>
  );
}

export function Preferencias() {
  const { studio, reflejarStudioGuardado } = useStudio();
  const [aviso, setAviso] = useState<{ texto: string; error: boolean } | null>(null);
  const mostrar: MostrarToast = (texto, o) => setAviso({ texto, error: o?.variant === 'error' });

  // ── Quién ve la página ──
  const [pagina, setPagina] = useState<EstadoPaginaPublica | null>(null);
  const [cargandoPagina, setCargandoPagina] = useState(true);
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    let vivo = true;
    void leerPaginaPublica().then((e) => { if (vivo) { setPagina(e); setCargandoPagina(false); } });
    return () => { vivo = false; };
  }, [intento]);

  // ── Imagen para compartir y buscadores ──
  const [seo, setSeo] = useState<Seo | null>(null);
  const [publicado, setPublicado] = useState<Seo | null>(null);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    let vivo = true;
    fetchThemeParaEditar()
      .then((t) => {
        if (!vivo) return;
        const actual = { seoTitulo: t.seoTitulo ?? '', seoDescripcion: t.seoDescripcion ?? '', seoImagenUrl: t.seoImagenUrl ?? '' };
        setSeo(actual);
        setPublicado(actual);
      })
      // Sin lo publicado no se enseña el formulario: guardar uno vacío lo borraría.
      .catch(() => { if (vivo) setAviso({ texto: 'No hemos podido leer tus datos para buscadores.', error: true }); }); // toast-no-es-error: se pinta en rojo por `error`
    return () => { vivo = false; };
  }, []);
  const haySeo = !!seo && JSON.stringify(seo) !== JSON.stringify(publicado);

  const sePuedeDejar = useAvisoAlSalir(haySeo);

  async function guardarSeo() {
    if (!seo) return;
    setGuardando(true);
    setAviso(null);
    try {
      // Solo lo que ha tocado.
      const cambiado = Object.fromEntries(
        (Object.keys(seo) as (keyof Seo)[]).filter((k) => seo[k] !== publicado?.[k])
          .map((k) => [k, k === 'seoImagenUrl' ? seo[k] || null : seo[k]]),
      );
      const r = await publicarThemeApi(cambiado);
      if (!r.ok) throw new Error(r.errores[0]?.mensaje ?? 'No se ha podido guardar.');
      setPublicado(seo);
      mostrar('Guardado.');
    } catch (e) {
      mostrar(mensajeSeguro((e as Error).message, ERROR_RED), { variant: 'error' });
    } finally {
      setGuardando(false);
    }
  }

  const google = studio && seo ? metadatosPublicos(studio, { ...seo, seoImagenUrl: seo.seoImagenUrl || null }) : null;

  return (
    <div className="mx-auto max-w-3xl space-y-7 pb-16" data-testid="preferencias-web">
      <header className="flex items-center gap-2">
        <Link href="/configuracion?tab=web" aria-label="Volver a Mi web" onClick={(e) => { if (!sePuedeDejar()) e.preventDefault(); }} className="grid size-8 place-items-center rounded-lg hover:bg-muted"><ArrowLeft size={18} /></Link>
        <SlidersHorizontal size={18} aria-hidden />
        <h1 className="text-[18px] font-bold">Preferencias</h1>
      </header>

      {aviso && (
        <p role={aviso.error ? 'alert' : 'status'} className={aviso.error ? 'rounded-lg bg-destructive/10 px-3 py-2 text-[13px] text-destructive' : 'rounded-lg bg-muted px-3 py-2 text-[13px]'}>
          {aviso.texto}
        </p>
      )}

      <Bloque titulo="Acceso a tu página" detalle="Déjala visible o ciérrala con una clave.">
        <DetallePaginaPublica
          estado={pagina} cargando={cargandoPagina}
          onReintentar={() => { setCargandoPagina(true); setIntento((n) => n + 1); }}
          onGuardado={(nuevo, texto) => { setPagina(nuevo); mostrar(texto); }}
        />
      </Bloque>

      <Bloque titulo="Imagen de redes sociales y SEO" detalle="Lo que se ve al compartir tu enlace y en los buscadores.">
        {!seo || !google ? <p className="text-[13px] text-muted-foreground">Cargando…</p> : (
          <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-[240px_1fr]">
              <div>
                <CamposForm
                  campos={[{ tipo: 'imagen', id: 'seoImagenUrl', etiqueta: 'Imagen para compartir', porDefecto: '' }]}
                  valores={{ seoImagenUrl: seo.seoImagenUrl }}
                  prefijoSubida="seo"
                  onChange={(v) => setSeo({ ...seo, seoImagenUrl: String(v.seoImagenUrl ?? '') })}
                />
                <p className="mt-1 text-[12px] text-muted-foreground">Recomendado: 1200 × 628 px</p>
              </div>
              <div className="space-y-3">
                <label className="block text-[13px]">
                  <span className="mb-1 block">Título de la página de inicio</span>
                  <input className={campo} maxLength={SEO_TITULO_MAX} value={seo.seoTitulo} placeholder={google.titulo} onChange={(e) => setSeo({ ...seo, seoTitulo: e.target.value })} />
                  <span className="text-[12px] text-muted-foreground">Has usado {seo.seoTitulo.length} de {SEO_TITULO_MAX} caracteres</span>
                </label>
                <label className="block text-[13px]">
                  <span className="mb-1 block">Meta descripción</span>
                  <textarea className={campo} rows={3} maxLength={SEO_DESCRIPCION_MAX} value={seo.seoDescripcion} placeholder={google.descripcion} onChange={(e) => setSeo({ ...seo, seoDescripcion: e.target.value })} />
                  <span className="text-[12px] text-muted-foreground">Has usado {seo.seoDescripcion.length} de {SEO_DESCRIPCION_MAX} caracteres</span>
                </label>
              </div>
            </div>
            <div className="rounded-lg border border-border p-3" aria-label="Así se ve en un buscador">
              <p className="truncate text-[12px] text-muted-foreground">tentare.app › reservar › {studio?.slug}</p>
              <p className="truncate text-[16px] text-[#1a0dab] dark:text-[#8ab4f8]">{google.titulo}</p>
              <p className="line-clamp-2 text-[13px] text-muted-foreground">{google.descripcion}</p>
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={guardarSeo} disabled={!haySeo || guardando} className="h-8 rounded-lg bg-foreground px-4 text-[13px] font-semibold text-background disabled:opacity-40">
                {guardando ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          </div>
        )}
      </Bloque>

      <Bloque titulo="Protección contra correo no deseado">
        <p className="flex items-start gap-2 text-[13px]">
          <ShieldCheck size={16} className="mt-0.5 shrink-0 text-success" aria-hidden />
          El formulario de contacto de tu página va protegido contra envíos automáticos. Está siempre activado.
        </p>
      </Bloque>

      <div>
        <h2 className="text-[14px] font-semibold">Dónde te encuentran</h2>
        <BuscadorEnLaApp showToast={mostrar} />
      </div>

      <Bloque titulo="Dominios de confianza" detalle="Las webs donde se pueden mostrar tus widgets.">
        <GestionDominios
          dominios={studio?.widgetDominiosAutorizados ?? []}
          onGuardar={async (d) => {
            const r = await guardarDominiosWidget(d);
            if (r.ok) reflejarStudioGuardado({ widgetDominiosAutorizados: r.dominios });
            return r;
          }}
          showToast={mostrar} puedeCambiar
        />
      </Bloque>
    </div>
  );
}
