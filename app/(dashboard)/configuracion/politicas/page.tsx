'use client';

import { useState, type ElementType } from 'react';
import Link from 'next/link';
import { CalendarX2, ChevronRight, Contact, Landmark, Lock, Pencil, RotateCcw, ScrollText, Undo2 } from 'lucide-react';
import { useStudio } from '@/lib/studio-context';
import { useRol } from '@/lib/permisos';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Interruptor } from '@/components/ui/interruptor';
import { Toast, useToast } from '@/components/ui/toast';
import { MenuConfiguracionFuera } from '@/components/configuracion/shell/menu-configuracion-fuera';
import { resumenDevoluciones } from '@/lib/configuracion/resumenes';
import { hrefDeTarjeta } from '@/lib/configuracion/destino';
import { hayPenalizacionConfigurada } from '@/lib/configuracion/penalizacion-activa';
import { politicaPrivacidadPorDefecto, terminosServicioPorDefecto } from '@/lib/legal-textos';

// Políticas, con la estructura de «Configuración › Políticas» de Shopify (16-dic-2026, fundador).
// Solo pinta lo que existe: las reglas se cambian en sus ajustes de siempre y los dos textos
// son los que ya acepta el cliente. «Automatizada» = sin texto propio (se usa el de Tentare).

type Campo = 'politicaPrivacidad' | 'terminosServicio';
const TEXTOS: { campo: Campo; titulo: string; Icono: ElementType; porDefecto: typeof politicaPrivacidadPorDefecto }[] = [
  { campo: 'politicaPrivacidad', titulo: 'Política de privacidad', Icono: Lock, porDefecto: politicaPrivacidadPorDefecto },
  { campo: 'terminosServicio', titulo: 'Términos del servicio', Icono: ScrollText, porDefecto: terminosServicioPorDefecto },
];

// Informativos: se leen en la app (Ayuda), no se aceptan ni entran en el texto que se sella.
type Libre = 'politicaDevoluciones' | 'avisoLegal';
const LIBRES: { campo: Libre; titulo: string; Icono: ElementType }[] = [
  { campo: 'politicaDevoluciones', titulo: 'Política de devoluciones y reembolsos', Icono: Undo2 },
  { campo: 'avisoLegal', titulo: 'Aviso legal', Icono: Landmark },
];

const TARJETA = 'rounded-2xl border border-border bg-card shadow-xs';
const FILA = 'flex min-h-14 w-full flex-wrap items-center gap-3 px-5 py-2 text-left text-sm transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/50';
const PILDORA = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-40';
const ETIQUETA = 'rounded-lg px-2 py-0.5 text-xs font-medium';

export default function PoliticasPage() {
  const rol = useRol();
  const { studio, dataLoaded, updateStudio, tiposClase, textosLegalesPropios, studioConfig, updateStudioConfig } = useStudio();
  const { message, variant, show, dismiss } = useToast();
  const [abierta, setAbierta] = useState<Campo | null>(null);
  const [auto, setAuto] = useState(true);
  const [texto, setTexto] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [libre, setLibre] = useState<Libre | null>(null);

  if (!studio || !dataLoaded || !textosLegalesPropios) return <><MenuConfiguracionFuera /><p role="status" className="p-6 text-sm text-muted-foreground">Cargando…</p></>;
  if (rol !== 'PROPIETARIO') return <p className="p-6 text-sm text-muted-foreground">Esta parte la gestiona el propietario.</p>;

  const doc = TEXTOS.find(t => t.campo === abierta);
  const propio = abierta ? textosLegalesPropios[abierta] : false;
  const cambiado = !!abierta && (auto ? propio : !!texto.trim() && (!propio || texto !== studioConfig[abierta]));

  function abrir(campo: Campo) {
    setAuto(!textosLegalesPropios![campo]);
    setTexto(studioConfig[campo] || '');
    setError(null);
    setAbierta(campo);
  }

  async function guardar() {
    if (!abierta) return;
    setConfirmar(false);
    setGuardando(true);
    setError(null);
    const r = await updateStudioConfig({ [abierta]: auto ? '' : texto });
    setGuardando(false);
    if (!r.ok) { setError(r.error); return; }
    setAbierta(null);
    show('Política guardada');
  }

  const docLibre = LIBRES.find(t => t.campo === libre);
  async function guardarLibre() {
    if (!libre) return;
    setGuardando(true);
    setError(null);
    const r = await updateStudio({ [libre]: texto.trim() || null });
    setGuardando(false);
    if (!r.ok) { setError(r.error); return; }
    setLibre(null);
    show('Política guardada');
  }

  const devoluciones = resumenDevoluciones(studio);
  const horas = studio.cancelacionVentanaHoras;
  const contacto = !!(studio.email || studio.telefono);

  return (
    <div className="mx-auto w-full max-w-[980px] space-y-10 pb-24 pt-6">
      <MenuConfiguracionFuera />
      <h1 className="text-3xl font-semibold tracking-tight">Políticas</h1>

      <section>
        <h2 className="text-lg font-semibold">Reglas de devolución y cancelación</h2>
        <p className="mt-1 text-sm text-muted-foreground">Establece las condiciones para devolver un pago y para cancelar una reserva</p>
        <div className={`${TARJETA} mt-4 divide-y divide-border overflow-hidden`}>
          <Link href={hrefDeTarjeta('devoluciones')} className={FILA}>
            <RotateCcw size={18} className="text-muted-foreground" aria-hidden />
            <span className="font-medium">Devoluciones</span>
            <span className="min-w-0 flex-1 text-right text-muted-foreground">{devoluciones}</span>
            <ChevronRight size={18} className="text-muted-foreground" aria-hidden />
          </Link>
          <Link href={hrefDeTarjeta('cancelar-y-recuperar')} className={FILA}>
            <CalendarX2 size={18} className="text-muted-foreground" aria-hidden />
            <span className="font-medium">Cancelaciones</span>
            <span className="min-w-0 flex-1 text-right text-muted-foreground">{typeof horas === 'number' ? (horas > 0 ? `Cancelar hasta ${horas} h antes` : 'Cancelar hasta que empiece la clase') : null}</span>
            <ChevronRight size={18} className="text-muted-foreground" aria-hidden />
          </Link>
        </div>
      </section>

      <section>
        <h2 className="text-lg font-semibold">Políticas escritas</h2>
        <p className="mt-1 text-sm text-muted-foreground">Tus clientes las leen y las aceptan al darse de alta</p>
        <div className={`${TARJETA} mt-4 divide-y divide-border overflow-hidden`}>
          {TEXTOS.map(({ campo, titulo, Icono }) => (
            <button key={campo} type="button" className={FILA} onClick={() => abrir(campo)}>
              <Icono size={18} className="text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1">{titulo}</span>
              {textosLegalesPropios[campo]
                ? <span className={`${ETIQUETA} bg-muted text-muted-foreground`}>Texto propio</span>
                : <span className="hidden text-muted-foreground sm:inline">Automatizada</span>}
              <span className={`${ETIQUETA} bg-success/15 text-success`}>Publicado</span>
              <ChevronRight size={18} className="text-muted-foreground" aria-hidden />
            </button>
          ))}
          <Link href={hrefDeTarjeta('contacto')} className={FILA}>
            <Contact size={18} className="text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1">Información de contacto</span>
            {contacto
              ? <span className={`${ETIQUETA} bg-success/15 text-success`}>Publicado</span>
              : <span className={`${ETIQUETA} bg-warning/15 text-warning`}>Obligatoria</span>}
            <ChevronRight size={18} className="text-muted-foreground" aria-hidden />
          </Link>
        </div>
        <p className="mt-6 text-sm text-muted-foreground">Estas dos se muestran en tu app, en Ayuda, solo si las escribes</p>
        <div className={`${TARJETA} mt-3 divide-y divide-border overflow-hidden`}>
          {LIBRES.map(({ campo, titulo, Icono }) => (
            <button key={campo} type="button" className={FILA} onClick={() => { setTexto(studio[campo] ?? ''); setError(null); setLibre(campo); }}>
              <Icono size={18} className="text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1">{titulo}</span>
              {studio[campo]?.trim()
                ? <span className={`${ETIQUETA} bg-success/15 text-success`}>Publicado</span>
                : <span className={`${ETIQUETA} bg-muted text-muted-foreground`}>Sin escribir</span>}
              <ChevronRight size={18} className="text-muted-foreground" aria-hidden />
            </button>
          ))}
        </div>
        <p className="mt-4 text-sm text-muted-foreground">Las políticas automatizadas no son asesoramiento legal. Eres responsable de que sean correctas y cumplan la ley.</p>
      </section>

      <Dialog open={!!abierta} onOpenChange={o => { if (!o && !guardando) setAbierta(null); }}>
        <DialogContent className="max-w-[calc(100%-2rem)] gap-4 rounded-3xl p-6 sm:max-w-[775px]">
          <DialogHeader><DialogTitle className="text-lg font-semibold">{doc?.titulo}</DialogTitle></DialogHeader>
          <label className="flex items-center gap-4 rounded-xl border border-border p-5">
            <span className="min-w-0 flex-1 text-sm">
              <span className="block">Usar política automatizada</span>
              <span className="mt-1 block text-muted-foreground">Se usa la plantilla de Tentare, rellena con los datos de tu estudio</span>
            </span>
            <Interruptor on={auto} onChange={v => { setAuto(v); if (!v && doc && !propio) setTexto(doc.porDefecto(studio)); }} ariaLabel="Usar política automatizada" />
          </label>
          {!auto && doc && (
            <div className="flex justify-end">
              <button type="button" className={`${PILDORA} bg-muted hover:bg-muted/70`} onClick={() => setTexto(doc.porDefecto(studio))}>
                <Pencil size={15} aria-hidden />Insertar plantilla
              </button>
            </div>
          )}
          <textarea
            aria-label={doc?.titulo}
            rows={11}
            readOnly={auto}
            value={auto && doc ? doc.porDefecto(studio) : texto}
            onChange={e => setTexto(e.target.value)}
            className="w-full resize-none rounded-xl border border-input p-4 text-base outline-none read-only:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 sm:text-sm"
          />
          {abierta === 'terminosServicio' && !auto && hayPenalizacionConfigurada(studio, tiposClase) && (
            <p className="text-sm text-warning">Con términos propios no se cobra ninguna penalización.</p>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className={`${PILDORA} border border-border shadow-xs hover:bg-muted`} disabled={guardando} onClick={() => setAbierta(null)}>Cancelar</button>
            <button type="button" className={`${PILDORA} bg-foreground text-background hover:bg-foreground/85`} disabled={!cambiado || guardando} onClick={() => (hayPenalizacionConfigurada(studio, tiposClase) ? setConfirmar(true) : void guardar())}>Guardar</button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={!!libre} onOpenChange={o => { if (!o && !guardando) setLibre(null); }}>
        <DialogContent className="max-w-[calc(100%-2rem)] gap-4 rounded-3xl p-6 sm:max-w-[775px]">
          <DialogHeader><DialogTitle className="text-lg font-semibold">{docLibre?.titulo}</DialogTitle></DialogHeader>
          <textarea
            aria-label={docLibre?.titulo}
            rows={13}
            value={texto}
            onChange={e => setTexto(e.target.value)}
            className="w-full resize-none rounded-xl border border-input p-4 text-base outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:text-sm"
          />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className={`${PILDORA} border border-border shadow-xs hover:bg-muted`} disabled={guardando} onClick={() => setLibre(null)}>Cancelar</button>
            <button type="button" className={`${PILDORA} bg-foreground text-background hover:bg-foreground/85`} disabled={guardando || !libre || texto.trim() === (studio[libre] ?? '').trim()} onClick={() => void guardarLibre()}>Guardar</button>
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={confirmar}
        onOpenChange={setConfirmar}
        titulo="¿Cambiar los textos que aceptan tus clientes?"
        descripcion="Solo se cobra una penalización a quien aceptó exactamente el texto vigente. Si lo cambias, a tus clientes actuales no se les cobrará ninguna hasta que acepten el nuevo. Con términos propios no se cobran nunca."
        textoConfirmar="Sí, cambiarlos"
        onConfirm={() => void guardar()}
      />
      {message && <Toast message={message} variant={variant} onDismiss={dismiss} />}
    </div>
  );
}
