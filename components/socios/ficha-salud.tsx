'use client';

// Ficha Clínica Operativa — pestaña "Salud" del detalle de socia.
// FICHA-CLINICA.md §3 (timeline), §2 (restricciones), §4 (semáforo), §5 (riesgo).
// Solo se monta para la PROPIETARIA (`puedeVerFichaClinica`; el gating vive en
// la página). La instructora lee la salud de sus alumnas en la app del estudio.

import type { MostrarToast } from '@/components/ui/toast';
import { useMemo, useState, useId, useEffect } from 'react';
import { useStudio } from '@/lib/studio-context';
import { useAuth } from '@/lib/auth-context';
import { useRol } from '@/lib/permisos';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { cn } from '@/lib/utils';
import {
  Plus, Pencil, Trash2, CheckCircle2, AlertTriangle, Activity, CalendarClock, ShieldCheck, X,
} from 'lucide-react';
import type {
  CondicionSalud, CategoriaCondicion, ZonaCorporal, SeveridadCondicion, PlantillaCuestionarioSalud,
} from '@/lib/types';
import {
  semaforo, nivelRiesgo, SEMAFORO_META, RIESGO_META, RESPUESTA_META,
  RESTRICCIONES, restriccionesLegibles, revisionVencida, diasDesde,
} from '@/lib/ficha-clinica';
import { dbRegistrarLecturaFichaSalud, getCurrentStudioId } from '@/lib/supabase-data';
import { textoConsentimientoSaludPanel } from '@/lib/legal-textos';
import { consentimientoSaludPorEdad, EDAD_MINIMA_CONSENTIMIENTO_SALUD } from '@/lib/datos-salud/edad';
import type { FirmanteConsentimiento } from '@/lib/datos-salud/consentimiento';
import { sugerirAdaptacionesSocio, type AdaptacionSocioIA } from '@/lib/ai/ficha-clinica-socio-client';
import type { ResultadoEscritura } from '@/lib/errores';
import { TentiIcono } from '@/components/tenti/tenti-icono';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { Apartado, Aviso, Boton, Renglon, RenglonMas, Sello, Tarjeta, Vacio } from '@/components/movil/piezas';

// ─── Etiquetas de presentación ───────────────────────────────────────────────

const CATEGORIA_LABEL: Record<CategoriaCondicion, string> = {
  LESION: 'Lesión', EMBARAZO: 'Embarazo', POSTPARTO: 'Postparto',
  CRONICA: 'Condición crónica', PROTESIS: 'Prótesis', OTRO: 'Otro',
};
const ZONA_LABEL: Record<ZonaCorporal, string> = {
  RODILLA: 'Rodilla', COLUMNA: 'Columna', HOMBRO: 'Hombro', CADERA: 'Cadera',
  CUELLO: 'Cuello', MUNECA: 'Muñeca', TOBILLO: 'Tobillo', GENERAL: 'General',
};
const SEVERIDAD_LABEL: Record<SeveridadCondicion, string> = { LEVE: 'Leve', MEDIA: 'Media', ALTA: 'Alta' };
const SEVERIDAD_COLOR: Record<SeveridadCondicion, { bg: string; text: string }> = {
  LEVE: { bg: 'color-mix(in srgb, var(--success) 12%, var(--card))', text: 'var(--success)' },
  MEDIA: { bg: 'color-mix(in srgb, var(--warning) 12%, var(--card))', text: 'var(--warning)' },
  ALTA: { bg: 'color-mix(in srgb, var(--destructive) 12%, var(--card))', text: 'var(--destructive)' },
};

const CATEGORIAS: CategoriaCondicion[] = ['LESION', 'EMBARAZO', 'POSTPARTO', 'CRONICA', 'PROTESIS', 'OTRO'];
const ZONAS: ZonaCorporal[] = ['RODILLA', 'COLUMNA', 'HOMBRO', 'CADERA', 'CUELLO', 'MUNECA', 'TOBILLO', 'GENERAL'];
const SEVERIDADES: SeveridadCondicion[] = ['LEVE', 'MEDIA', 'ALTA'];

function isoHoy(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
function fechaCorta(iso: string | null): string {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

// ─── Formulario (crear / editar condición) ───────────────────────────────────

type FormState = {
  categoria: CategoriaCondicion;
  etiqueta: string;
  zona: ZonaCorporal | null;
  severidad: SeveridadCondicion;
  restricciones: string[];
  inicio: string;
  revisarEn: string;
  notas: string;
};

function formVacio(now: Date): FormState {
  return { categoria: 'LESION', etiqueta: '', zona: null, severidad: 'MEDIA', restricciones: [], inicio: isoHoy(now), revisarEn: '', notas: '' };
}

function CondicionDialog({
  open, onClose, onSave, inicial,
}: {
  open: boolean;
  onClose: () => void;
  onSave: (f: FormState) => void;
  inicial: FormState;
}) {
  const uid = useId();
  const [f, setF] = useState<FormState>(inicial);
  // Reinicia el estado cada vez que cambia la condición editada.
  const [key, setKey] = useState('');
  const k = `${inicial.etiqueta}|${inicial.inicio}|${open}`;
  if (k !== key) { setKey(k); setF(inicial); }

  const catalogo = f.zona ? RESTRICCIONES[f.zona] : [];

  function toggleRestriccion(codigo: string) {
    setF(prev => ({
      ...prev,
      restricciones: prev.restricciones.includes(codigo)
        ? prev.restricciones.filter(c => c !== codigo)
        : [...prev.restricciones, codigo],
    }));
  }

  const puedeGuardar = f.etiqueta.trim().length > 0 && f.inicio;

  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>{inicial.etiqueta ? 'Editar condición' : 'Nueva condición de salud'}</DialogTitle></DialogHeader>
        <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-1">
          {/* Categoría */}
          <div>
            <span id={`${uid}-tipo`} className="text-xs font-semibold text-muted-foreground mb-1.5 block">Tipo</span>
            <div role="group" aria-labelledby={`${uid}-tipo`} className="flex flex-wrap gap-1.5">
              {CATEGORIAS.map(c => (
                <button key={c} type="button" onClick={() => setF(p => ({ ...p, categoria: c }))}
                  className={cn('text-xs font-semibold px-3 py-1.5 rounded-lg border transition-colors',
                    f.categoria === c ? 'border-foreground bg-foreground text-background' : 'border-border text-muted-foreground hover:text-foreground')}>
                  {CATEGORIA_LABEL[c]}
                </button>
              ))}
            </div>
          </div>
          {/* Etiqueta */}
          <div>
            <label htmlFor={`${uid}-1`} className="text-xs font-semibold text-muted-foreground mb-1.5 block">Descripción</label>
            <input id={`${uid}-1`} value={f.etiqueta} onChange={e => setF(p => ({ ...p, etiqueta: e.target.value }))}
              placeholder="Tendinitis hombro derecho, embarazo 22 sem…"
              className="w-full text-sm rounded-lg border border-border bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring" />
          </div>
          {/* Zona + severidad */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${uid}-2`} className="text-xs font-semibold text-muted-foreground mb-1.5 block">Zona corporal</label>
              <select id={`${uid}-2`} value={f.zona ?? ''} onChange={e => setF(p => ({ ...p, zona: (e.target.value || null) as ZonaCorporal | null, restricciones: [] }))}
                className="w-full text-sm rounded-lg border border-border bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring">
                <option value="">Sin zona (general/sistémica)</option>
                {ZONAS.map(z => <option key={z} value={z}>{ZONA_LABEL[z]}</option>)}
              </select>
            </div>
            <div>
              <span id={`${uid}-severidad`} className="text-xs font-semibold text-muted-foreground mb-1.5 block">Severidad</span>
              <div role="group" aria-labelledby={`${uid}-severidad`} className="flex gap-1.5">
                {SEVERIDADES.map(s => (
                  <button key={s} type="button" onClick={() => setF(p => ({ ...p, severidad: s }))}
                    className={cn('flex-1 text-xs font-semibold py-2 rounded-lg border transition-colors',
                      f.severidad === s ? 'border-foreground' : 'border-border text-muted-foreground')}
                    style={f.severidad === s ? { backgroundColor: SEVERIDAD_COLOR[s].bg, color: SEVERIDAD_COLOR[s].text, borderColor: SEVERIDAD_COLOR[s].text } : undefined}>
                    {SEVERIDAD_LABEL[s]}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {/* Restricciones */}
          {f.zona && catalogo.length > 0 && (
            <div>
              <span id={`${uid}-restricciones`} className="text-xs font-semibold text-muted-foreground mb-1.5 block">Restricciones ({ZONA_LABEL[f.zona]})</span>
              <div role="group" aria-labelledby={`${uid}-restricciones`} className="flex flex-wrap gap-1.5">
                {catalogo.map(r => {
                  const on = f.restricciones.includes(r.codigo);
                  const dura = r.codigo.startsWith('NO_');
                  return (
                    <button key={r.codigo} type="button" onClick={() => toggleRestriccion(r.codigo)}
                      className={cn('text-xs font-medium px-3 py-1.5 rounded-full border transition-colors',
                        on ? 'border-transparent' : 'border-border text-muted-foreground hover:text-foreground')}
                      style={on ? { backgroundColor: dura ? 'color-mix(in srgb, var(--destructive) 12%, var(--card))' : 'color-mix(in srgb, var(--warning) 12%, var(--card))', color: dura ? 'var(--destructive)' : 'var(--warning)' } : undefined}>
                      {r.etiqueta}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {/* Fechas */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${uid}-3`} className="text-xs font-semibold text-muted-foreground mb-1.5 block">Inicio</label>
              <input id={`${uid}-3`} type="date" value={f.inicio} onChange={e => setF(p => ({ ...p, inicio: e.target.value }))}
                className="w-full text-sm rounded-lg border border-border bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring" />
            </div>
            <div>
              <label htmlFor={`${uid}-4`} className="text-xs font-semibold text-muted-foreground mb-1.5 block">Revisar el (opcional)</label>
              <input id={`${uid}-4`} type="date" value={f.revisarEn} onChange={e => setF(p => ({ ...p, revisarEn: e.target.value }))}
                className="w-full text-sm rounded-lg border border-border bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring" />
            </div>
          </div>
          {/* Notas */}
          <div>
            <label htmlFor={`${uid}-5`} className="text-xs font-semibold text-muted-foreground mb-1.5 block">Notas (opcional)</label>
            <textarea id={`${uid}-5`} value={f.notas} onChange={e => setF(p => ({ ...p, notas: e.target.value }))} rows={2}
              placeholder="Contexto que no cabe en una restricción…"
              className="w-full text-sm rounded-lg border border-border bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring resize-none" />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button onClick={onClose} className="text-xs font-semibold px-4 py-2 rounded-lg border border-border text-muted-foreground hover:text-foreground">Cancelar</button>
          <button disabled={!puedeGuardar} onClick={() => onSave(f)}
            className="text-xs font-bold px-4 py-2 rounded-lg text-primary-foreground bg-primary hover:brightness-95 disabled:opacity-40 disabled:cursor-not-allowed">
            Guardar
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Tarjeta de condición (hito de la línea de tiempo) ───────────────────────

function CondicionCard({ c, now, onEdit, onAlta, onDelete }: {
  c: CondicionSalud; now: Date;
  onEdit: () => void; onAlta: () => void; onDelete: () => void;
}) {
  const activa = c.estado === 'ACTIVA';
  const sev = SEVERIDAD_COLOR[c.severidad];
  const vencida = revisionVencida(c, now);
  return (
    <div className={cn('relative rounded-xl border p-4', activa ? 'border-border bg-card' : 'border-dashed border-border bg-muted/30')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className={cn('font-semibold text-sm', activa ? 'text-foreground' : 'text-muted-foreground')}>{c.etiqueta}</p>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: sev.bg, color: sev.text }}>{SEVERIDAD_LABEL[c.severidad]}</span>
            {!activa && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">Resuelta</span>}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            {CATEGORIA_LABEL[c.categoria]}{c.zona ? ` · ${ZONA_LABEL[c.zona]}` : ''} · {fechaCorta(c.inicio)}{c.fin ? ` → ${fechaCorta(c.fin)}` : ''}
          </p>
          {c.restricciones.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-2">
              {restriccionesLegibles(c).map((r, i) => (
                <span key={i} className="text-[10px] font-medium px-2 py-0.5 rounded-md border border-border text-muted-foreground">{r}</span>
              ))}
            </div>
          )}
          {c.notas && <p className="text-xs text-muted-foreground mt-2 italic">{c.notas}</p>}
          {activa && c.revisarEn && (
            <p className={cn('text-[11px] mt-2 flex items-center gap-1', vencida ? 'text-destructive font-semibold' : 'text-muted-foreground')}>
              <CalendarClock size={12} />
              {vencida ? `Revisión vencida hace ${diasDesde(c.revisarEn, now)} días` : `Revisar el ${fechaCorta(c.revisarEn)}`}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {activa && (
            <button onClick={onAlta} title="Dar de alta / resolver" className="p-1.5 rounded-lg text-muted-foreground hover:text-success hover:bg-muted"><CheckCircle2 size={15} /></button>
          )}
          <button onClick={onEdit} title="Editar" className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"><Pencil size={14} /></button>
          <button onClick={onDelete} title="Eliminar" className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-muted"><Trash2 size={14} /></button>
        </div>
      </div>
    </div>
  );
}

// ─── Consentimiento de tratamiento de datos de salud (art. 9 RGPD) ───────────
// Se pide UNA vez, antes de guardar la primera condición de esta socia — no en
// el alta general, para no pedirlo a quien nunca va a necesitarlo.
//
// El texto que se enseña es el MISMO que guarda el servidor como prueba
// (`textoConsentimientoSaludPanel`), junto con la fecha del servidor y el
// usuario que lo registra. Aquí solo se teclea la firma.
//
// ⚠️ Menores de 14: firma su padre, madre o tutor legal. El diálogo aplica la
// misma regla que el servidor (`decidirFirmantePanel`) para enseñar el texto y
// la etiqueta correctos, pero quien decide es la ruta, con la fecha de la base.

function ConsentimientoSaludDialog({
  open, onClose, onConfirmar, guardando, error, nombreEstudio, fechaNacimiento, now,
}: {
  open: boolean;
  onClose: () => void;
  onConfirmar: (registradoPor: string, firmante: FirmanteConsentimiento) => void;
  guardando: boolean;
  error: string | null;
  nombreEstudio: string | null;
  fechaNacimiento: string | null;
  now: Date;
}) {
  const [nombre, setNombre] = useState('');
  const [elegido, setElegido] = useState<FirmanteConsentimiento | null>(null);
  const porEdad = consentimientoSaludPorEdad(fechaNacimiento, now);
  const firmante: FirmanteConsentimiento | null =
    porEdad === 'MENOR' ? 'TUTOR_LEGAL' : porEdad === 'PUEDE' ? 'SOCIA' : elegido;
  const tutor = firmante === 'TUTOR_LEGAL';
  const texto = firmante ? textoConsentimientoSaludPanel({ nombre: nombreEstudio }, firmante) : null;

  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Autorización para tratar datos de salud</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm text-foreground">
          <p className="text-muted-foreground">
            Vas a registrar lesiones, embarazo u otra condición médica. Es un dato de categoría
            especial (art. 9 RGPD): antes de guardar el primero, hay que autorizarlo expresamente.
            Léele este texto: es el que quedará guardado como prueba, con la fecha y tu usuario.
          </p>
          {porEdad === 'MENOR' && (
            <p role="note" className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
              <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning" aria-hidden />
              <span>
                Según su fecha de nacimiento tiene menos de {EDAD_MINIMA_CONSENTIMIENTO_SALUD} años. No puede
                autorizarlo ella: tiene que firmar su padre, madre o tutor legal, delante de ti.
              </span>
            </p>
          )}
          {porEdad === 'FALTA_FECHA' && (
            <div>
              <span id="consentimiento-salud-quien" className="text-xs font-semibold text-muted-foreground mb-1.5 block">
                No consta su fecha de nacimiento. ¿Quién autoriza?
              </span>
              <div role="radiogroup" aria-labelledby="consentimiento-salud-quien" className="grid gap-1.5 sm:grid-cols-2">
                {([
                  ['SOCIA', `El propio cliente (${EDAD_MINIMA_CONSENTIMIENTO_SALUD} años o más)`],
                  ['TUTOR_LEGAL', 'Su padre, madre o tutor legal'],
                ] as const).map(([valor, etiqueta]) => (
                  <button
                    key={valor} type="button" role="radio" aria-checked={elegido === valor}
                    onClick={() => setElegido(valor)}
                    className={cn('text-xs font-semibold px-3 py-2 rounded-lg border text-left transition-colors',
                      elegido === valor ? 'border-foreground bg-foreground text-background' : 'border-border text-muted-foreground hover:text-foreground')}
                  >
                    {etiqueta}
                  </button>
                ))}
              </div>
            </div>
          )}
          {texto ? (
            <div
              role="document"
              aria-label="Texto de la autorización que se registra"
              className="max-h-48 overflow-y-auto whitespace-pre-line rounded-lg border border-border bg-muted/40 p-3 text-xs leading-relaxed text-foreground"
            >
              {texto}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Elige quién autoriza para ver el texto que se registrará.</p>
          )}
          <div>
            <label htmlFor="consentimiento-salud-nombre" className="text-xs font-semibold text-muted-foreground mb-1.5 block">
              {tutor
                ? 'Nombre completo del padre, madre o tutor legal (delante de ti)'
                : 'Nombre completo de quien autoriza (el propio cliente, delante de ti)'}
            </label>
            <input
              id="consentimiento-salud-nombre"
              value={nombre}
              onChange={e => setNombre(e.target.value)}
              placeholder="Nombre completo…"
              className="w-full text-sm rounded-lg border border-border bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 pt-4">
          <button onClick={onClose} className="text-xs font-semibold px-4 py-2 rounded-lg border border-border text-muted-foreground hover:text-foreground">Cancelar</button>
          <button
            disabled={!nombre.trim() || !firmante || guardando}
            onClick={() => { if (firmante) onConfirmar(nombre.trim(), firmante); }}
            className="flex items-center gap-1.5 text-xs font-bold px-4 py-2 rounded-lg text-primary-foreground bg-primary hover:brightness-95 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ShieldCheck size={14} /> {guardando ? 'Guardando…' : 'Autoriza y continuar'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Cuestionario de salud (Fase 1) — una pregunta, guarda al perder el foco
// (texto) o al elegir (booleano/selección), sin botón "Guardar" aparte: mismo
// lenguaje que el Toggle de "Activo" en la lista de preguntas.
function PreguntaCuestionario({
  pregunta, respuesta, onGuardar,
}: {
  pregunta: PlantillaCuestionarioSalud;
  respuesta: string | null;
  onGuardar: (valor: string | null) => Promise<ResultadoEscritura>;
}) {
  const [valor, setValor] = useState(respuesta ?? '');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Ajuste de estado durante el render (no en un efecto, mismo patrón que
  // `socioIdPrevio` en FichaSalud): evita el cascading-render que bloquea el
  // linter de React Compiler.
  const [respuestaPrevia, setRespuestaPrevia] = useState(respuesta);
  if (respuesta !== respuestaPrevia) {
    setRespuestaPrevia(respuesta);
    setValor(respuesta ?? '');
  }

  async function guardarSiCambio(nuevo: string | null) {
    if ((nuevo ?? '') === (respuesta ?? '')) return;
    setGuardando(true);
    setError(null);
    const res = await onGuardar(nuevo);
    setGuardando(false);
    // Sin esto, un fallo de escritura (RLS, red) hacía desaparecer "Guardando…"
    // como si hubiera ido bien — la instructora se iba creyendo que la
    // respuesta quedó guardada cuando el servidor había dicho que no. Mismo
    // patrón de bug que #500/#505/#560 ya documentados en este repo.
    if (!res.ok) { setError(res.error); setValor(respuesta ?? ''); }
  }

  const opciones = pregunta.tipoRespuesta === 'seleccion_multiple' ? valor.split(',').filter(Boolean) : [];

  return (
    <div>
      <label className="text-xs font-medium text-foreground mb-1 block">{pregunta.pregunta}</label>
      {pregunta.tipoRespuesta === 'texto' && (
        <textarea
          className="w-full text-sm rounded-lg border border-border bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring"
          rows={2}
          value={valor}
          onChange={e => setValor(e.target.value)}
          onBlur={() => guardarSiCambio(valor.trim() || null)}
        />
      )}
      {pregunta.tipoRespuesta === 'booleano' && (
        <div className="flex gap-2">
          {(['Sí', 'No'] as const).map(op => (
            <button key={op} type="button"
              onClick={() => { setValor(op); guardarSiCambio(op); }}
              className={cn(
                'text-xs font-semibold px-3 py-1.5 rounded-lg border transition-colors',
                valor === op ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:text-foreground',
              )}
            >
              {op}
            </button>
          ))}
        </div>
      )}
      {pregunta.tipoRespuesta === 'seleccion_unica' && (
        <select
          className="w-full text-sm rounded-lg border border-border bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring"
          value={valor}
          onChange={e => { setValor(e.target.value); guardarSiCambio(e.target.value || null); }}
        >
          <option value="">Sin responder</option>
          {pregunta.opciones.map(o => <option key={o} value={o}>{o}</option>)}
        </select>
      )}
      {pregunta.tipoRespuesta === 'seleccion_multiple' && (
        <div className="flex flex-wrap gap-1.5">
          {pregunta.opciones.map(o => {
            const marcada = opciones.includes(o);
            return (
              <button key={o} type="button"
                onClick={() => {
                  const nuevas = marcada ? opciones.filter(x => x !== o) : [...opciones, o];
                  const nuevo = nuevas.join(',');
                  setValor(nuevo);
                  guardarSiCambio(nuevo || null);
                }}
                className={cn(
                  'text-[11px] font-semibold px-2.5 py-1 rounded-full border transition-colors',
                  marcada ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:text-foreground',
                )}
              >
                {o}
              </button>
            );
          })}
        </div>
      )}
      {guardando && <p className="text-[10px] text-muted-foreground mt-1">Guardando…</p>}
      {error && <p role="alert" className="text-[10px] text-destructive mt-1">{error}</p>}
    </div>
  );
}

// ─── Pestaña completa ────────────────────────────────────────────────────────

export function FichaSalud({ socioId, now, onToast }: { socioId: string; now: Date; onToast: MostrarToast }) {
  const movil = usePanelMovil();
  const {
    socios, condicionesSalud, respuestasSesion, addCondicion, updateCondicion, deleteCondicion, instructores, studio,
    registrarConsentimientoSalud, revocarConsentimientoSalud,
    cargarFichaClienta,
    plantillasCuestionarioSalud, respuestasCuestionarioSalud, guardarRespuestaCuestionarioSalud,
  } = useStudio();
  // Las notas internas y las respuestas de sesión no vienen en el arranque
  // (#1375 las sacó y nadie escribió la carga posterior). Se piden aquí.
  useEffect(() => { cargarFichaClienta(); }, [cargarFichaClienta]);

  const { user } = useAuth();
  const rol = useRol();
  const socio = useMemo(() => socios.find(s => s.id === socioId) ?? null, [socios, socioId]);

  // En el panel solo la propietaria abre esta ficha (`puedeVerFichaClinica`);
  // la instructora ve la salud de sus alumnas en la app del estudio.

  // Auditoría RGPD de LECTURA (no de escritura): quién abre esta pestaña, de
  // qué socia, y cuándo. Best-effort — un fallo aquí no debe impedir ver la
  // ficha. Una vez por montaje (abrir/cerrar y volver a abrir es una lectura
  // nueva legítima, no hace falta deduplicar). Solo si de verdad se enseña.
  useEffect(() => {
    if (!user?.id) return;
    const yo = instructores.find(i => i.authUserId === user.id);
    const studioId = getCurrentStudioId();
    if (!studioId) return;
    dbRegistrarLecturaFichaSalud({
      studioId, socioId,
      leidoPorUserId: user.id,
      leidoPorNombre: yo?.nombre ?? 'Propietario',
      leidoPorRol: rol,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socioId, user?.id]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editando, setEditando] = useState<CondicionSalud | null>(null);
  // Borrar una condición de la ficha clínica es destructivo y sobre dato de
  // salud: se confirma en un diálogo accesible, no con el confirm() nativo.
  const [aBorrar, setABorrar] = useState<CondicionSalud | null>(null);
  const [consentimientoDialogOpen, setConsentimientoDialogOpen] = useState(false);
  // Qué hacer justo después de autorizar — por defecto abre el formulario de
  // condición (comportamiento de siempre); el cuestionario de salud lo
  // sobrescribe para simplemente cerrar el diálogo y dejar rellenar.
  const [trasConsentimiento, setTrasConsentimiento] = useState<(() => void) | null>(null);
  const [guardandoConsentimiento, setGuardandoConsentimiento] = useState(false);
  const [errorConsentimiento, setErrorConsentimiento] = useState<string | null>(null);
  const [adaptacionIA, setAdaptacionIA] = useState<AdaptacionSocioIA | null>(null);
  const [adaptacionIALoading, setAdaptacionIALoading] = useState(false);
  const [adaptacionIAError, setAdaptacionIAError] = useState(false);
  // Se descarta al cambiar de socia — es una sugerencia efímera, no se
  // persiste (mismo criterio que "Preparar clase con IA" en Calendario).
  // Ajuste de estado durante el render (no en un efecto): evita el
  // cascading-render que bloquea el linter de React Compiler.
  const [socioIdPrevio, setSocioIdPrevio] = useState(socioId);
  if (socioId !== socioIdPrevio) {
    setSocioIdPrevio(socioId);
    setAdaptacionIA(null);
    setAdaptacionIAError(false);
  }

  const condiciones = useMemo(
    () => condicionesSalud.filter(c => c.socioId === socioId).sort((a, b) => b.inicio.localeCompare(a.inicio)),
    [condicionesSalud, socioId],
  );

  // Evolución post-clase (§8): más recientes primero; las últimas alimentan el riesgo.
  const respuestas = useMemo(
    () => respuestasSesion.filter(r => r.socioId === socioId).sort((a, b) => b.creadoEn.localeCompare(a.creadoEn)),
    [respuestasSesion, socioId],
  );

  const preguntasActivas = useMemo(
    () => plantillasCuestionarioSalud.filter(p => p.activo).sort((a, b) => a.orden - b.orden),
    [plantillasCuestionarioSalud],
  );
  const respuestasCuestionario = useMemo(
    () => respuestasCuestionarioSalud.filter(r => r.socioId === socioId),
    [respuestasCuestionarioSalud, socioId],
  );

  const nivel = semaforo(condiciones);
  const meta = SEMAFORO_META[nivel];
  const riesgo = nivelRiesgo(condiciones, respuestas.slice(0, 3), now);
  const rmeta = RIESGO_META[riesgo.nivel];
  const activas = condiciones.filter(c => c.estado === 'ACTIVA');

  function abrirNueva() {
    // Art. 9 RGPD: no se guarda ninguna condición sin el consentimiento
    // específico de la socia — si aún no consta, se pide antes de nada.
    if (!socio?.consentimientoSalud) {
      setTrasConsentimiento(() => () => { setEditando(null); setDialogOpen(true); });
      setConsentimientoDialogOpen(true);
      return;
    }
    setEditando(null);
    setDialogOpen(true);
  }
  async function resolver(c: CondicionSalud) {
    const res = await updateCondicion(c.id, { estado: 'RESUELTA', fin: isoHoy(now) });
    if (!res.ok) onToast(res.error, { variant: 'error' });
  }
  function abrirEditar(c: CondicionSalud) { setEditando(c); setDialogOpen(true); }

  // Retirar el consentimiento desde la ficha (la clienta lo pide en mostrador).
  const [confirmarRevocar, setConfirmarRevocar] = useState(false);
  const [revocando, setRevocando] = useState(false);

  async function adaptarConIA() {
    setAdaptacionIALoading(true);
    setAdaptacionIA(null);
    setAdaptacionIAError(false);
    try {
      const r = await sugerirAdaptacionesSocio(socioId, activas);
      setAdaptacionIA(r);
    } catch {
      setAdaptacionIAError(true);
    } finally {
      setAdaptacionIALoading(false);
    }
  }

  async function confirmarConsentimiento(registradoPor: string, firmante: FirmanteConsentimiento) {
    setGuardandoConsentimiento(true);
    setErrorConsentimiento(null);
    // Fecha, autor y texto los pone el servidor; aquí solo viaja la firma.
    const r = await registrarConsentimientoSalud(socioId, registradoPor, firmante);
    setGuardandoConsentimiento(false);
    if (!r.ok) { setErrorConsentimiento(r.error); return; }
    setConsentimientoDialogOpen(false);
    const cb = trasConsentimiento;
    setTrasConsentimiento(null);
    if (cb) cb(); else { setEditando(null); setDialogOpen(true); }
  }

  async function revocarConsentimiento() {
    setRevocando(true);
    const r = await revocarConsentimientoSalud(socioId);
    setRevocando(false);
    if (!r.ok) { onToast(r.error, { variant: 'error' }); return; }
    setConfirmarRevocar(false);
    onToast('Consentimiento de salud retirado. Sus datos de salud quedan bloqueados.');
  }

  async function guardar(f: FormState) {
    const payload = {
      socioId,
      categoria: f.categoria,
      etiqueta: f.etiqueta.trim(),
      zona: f.zona,
      severidad: f.severidad,
      restricciones: f.zona ? f.restricciones : [],
      estado: 'ACTIVA' as const,
      inicio: f.inicio,
      fin: null,
      revisarEn: f.revisarEn || null,
      notas: f.notas.trim() || null,
      creadoPor: null,
    };
    const res = editando
      ? await updateCondicion(editando.id, { ...payload, estado: editando.estado, fin: editando.fin })
      : await addCondicion(payload);
    if (!res.ok) { onToast(res.error, { variant: 'error' }); return; }
    setDialogOpen(false);
    setEditando(null);
  }

  const inicial: FormState = editando
    ? {
        categoria: editando.categoria, etiqueta: editando.etiqueta, zona: editando.zona,
        severidad: editando.severidad, restricciones: editando.restricciones,
        inicio: editando.inicio.slice(0, 10), revisarEn: editando.revisarEn?.slice(0, 10) ?? '',
        notas: editando.notas ?? '',
      }
    : formVacio(now);

  const dialogos = (
    <>
      <CondicionDialog open={dialogOpen} onClose={() => { setDialogOpen(false); setEditando(null); }} onSave={guardar} inicial={inicial} />

      <ConsentimientoSaludDialog
        key={socioId}
        open={consentimientoDialogOpen}
        onClose={() => { setConsentimientoDialogOpen(false); setErrorConsentimiento(null); }}
        onConfirmar={confirmarConsentimiento}
        guardando={guardandoConsentimiento}
        error={errorConsentimiento}
        nombreEstudio={studio?.nombre ?? null}
        fechaNacimiento={socio?.fechaNacimiento ?? null}
        now={now}
      />

      <ConfirmDialog
        open={confirmarRevocar}
        onOpenChange={abierto => { if (!abierto && !revocando) setConfirmarRevocar(false); }}
        titulo="¿Retirar el consentimiento de salud?"
        descripcion="Hazlo solo si el cliente lo pide. Desde ese momento nadie del estudio verá sus datos de salud (condiciones, notas de sesión, cuestionario): quedan bloqueados, no se borran, y no se podrán añadir nuevos. Si además quiere que se eliminen, es una solicitud de supresión aparte. Queda registrado quién lo retiró y cuándo."
        textoConfirmar={revocando ? 'Retirando…' : 'Retirar consentimiento'}
        destructivo
        onConfirm={() => { if (!revocando) void revocarConsentimiento(); }}
      />

      <ConfirmDialog
        open={aBorrar !== null}
        onOpenChange={abierto => { if (!abierto) setABorrar(null); }}
        titulo={aBorrar ? `¿Eliminar "${aBorrar.etiqueta}" de la ficha?` : ''}
        descripcion="Se borra de la línea de tiempo clínica del cliente. No se puede deshacer."
        textoConfirmar="Eliminar"
        destructivo
        onConfirm={async () => {
          if (aBorrar) {
            const res = await deleteCondicion(aBorrar.id);
            if (!res.ok) { onToast(res.error, { variant: 'error' }); return; }
          }
          setABorrar(null);
        }}
      />
    </>
  );

  if (movil) return (
    <div className="mv">
      <Tarjeta rayas>
        <Renglon texto={<><i className="mv-punto" style={{ background: meta.color }} aria-hidden />{meta.label}</>} nota={activas.length === 0 ? 'Sin condiciones activas' : `${activas.length} ${activas.length === 1 ? 'condición activa' : 'condiciones activas'}`} />
        <div className="mv-renglon">
          <span data-centro>
            <span className="mv-linea"><b>{rmeta.label}</b><b className="mv-importe">{riesgo.score}/10</b></span>
            <span className="mv-raya"><i style={{ width: `${riesgo.score * 10}%`, background: rmeta.color }} /></span>
            <small>Severidad {riesgo.desglose.severidad} · Restricciones {riesgo.desglose.restriccionesDuras} · Revisiones {riesgo.desglose.revisiones} · Últimas clases {riesgo.desglose.respuestas}<br />Ayuda de atención, no un diagnóstico médico.</small>
          </span>
        </div>
      </Tarjeta>

      {activas.length > 0 && !adaptacionIA && (
        <Boton onClick={() => void adaptarConIA()} disabled={adaptacionIALoading} aria-busy={adaptacionIALoading}>
          <TentiIcono ancho={20} estado={adaptacionIALoading ? 'pensando' : 'reposo'} />{adaptacionIALoading ? 'Adaptando…' : 'Adaptar ejercicios con IA'}
        </Boton>
      )}
      {adaptacionIAError && <Aviso tono="amarillo"><b>No se pudo generar la adaptación.</b> Inténtalo de nuevo.</Aviso>}
      {adaptacionIA && (
        <Apartado titulo="Adaptación sugerida" accion={{ texto: 'Cerrar', alPulsar: () => setAdaptacionIA(null) }} nota="La ha escrito la IA: revísala antes de aplicarla. No es consejo médico.">
          <Tarjeta rayas>
            <Renglon texto={adaptacionIA.resumen} />
            {adaptacionIA.evitar.length > 0 && <Renglon texto="Evitar" nota={adaptacionIA.evitar.map((x, i) => <span key={i}>· {x}<br /></span>)} />}
            {adaptacionIA.variantes.length > 0 && <Renglon texto="Variantes sugeridas" nota={adaptacionIA.variantes.map((x, i) => <span key={i}>· {x}<br /></span>)} />}
          </Tarjeta>
        </Apartado>
      )}

      <Apartado titulo="Condiciones de salud" n={condiciones.length || undefined} accion={{ texto: 'Añadir', etiqueta: 'Añadir condición', alPulsar: abrirNueva }}>
        <Tarjeta rayas>
          {condiciones.length === 0 ? <Vacio titulo="Ficha de salud vacía">Registra lesiones, embarazo o condiciones que influyan en la clase.</Vacio> : condiciones.map(c => {
            const activa = c.estado === 'ACTIVA';
            const vencida = revisionVencida(c, now);
            return (
              <RenglonMas
                key={c.id} de={c.etiqueta} texto={<span className={activa ? undefined : 'mv-gris'}>{c.etiqueta}</span>}
                sello={<Sello tono={!activa ? undefined : c.severidad === 'ALTA' ? 'rosa' : c.severidad === 'MEDIA' ? 'amarillo' : 'verde'}>{activa ? SEVERIDAD_LABEL[c.severidad] : 'Resuelta'}</Sello>}
                nota={(
                  <>
                    {CATEGORIA_LABEL[c.categoria]}{c.zona ? ` · ${ZONA_LABEL[c.zona]}` : ''} · {fechaCorta(c.inicio)}{c.fin ? ` → ${fechaCorta(c.fin)}` : ''}{!activa && ` · ${SEVERIDAD_LABEL[c.severidad]}`}
                    {c.restricciones.length > 0 && <><br />{restriccionesLegibles(c).join(' · ')}</>}
                    {c.notas && <><br />«{c.notas}»</>}
                    {activa && c.revisarEn && <span className={vencida ? 'mv-mal' : undefined}><br />{vencida ? `Revisión vencida hace ${diasDesde(c.revisarEn, now)} días` : `Revisar el ${fechaCorta(c.revisarEn)}`}</span>}
                  </>
                )}
                acciones={[
                  ...(activa ? [{ texto: 'Dar de alta', nota: 'La marca como resuelta', icono: CheckCircle2, alElegir: () => void resolver(c) }] : []),
                  { texto: 'Editar', icono: Pencil, alElegir: () => abrirEditar(c) },
                  { texto: 'Eliminar', icono: Trash2, peligro: true, alElegir: () => setABorrar(c) },
                ]}
              />
            );
          })}
        </Tarjeta>
      </Apartado>

      {respuestas.length > 0 && (
        <Apartado titulo="Tras las últimas clases" nota="La más reciente, arriba. Las últimas influyen en la atención.">
          <Tarjeta rayas>
            {respuestas.slice(0, 12).map(r => <Renglon key={r.id} texto={<>{RESPUESTA_META[r.respuesta].emoji} {RESPUESTA_META[r.respuesta].label}</>} nota={`${fechaCorta(r.creadoEn)}${r.nota ? ` · ${r.nota}` : ''}`} />)}
          </Tarjeta>
        </Apartado>
      )}

      {preguntasActivas.length > 0 && (
        <Apartado titulo="Cuestionario de salud">
          {!socio?.consentimientoSalud
            ? <Boton onClick={() => { setTrasConsentimiento(() => () => {}); setConsentimientoDialogOpen(true); }}>Autorizar para responder</Boton>
            : (
              <Tarjeta dentro>
                <div className="mv-adapta">
                  {preguntasActivas.map(p => (
                    <PreguntaCuestionario
                      key={p.id} pregunta={p} respuesta={respuestasCuestionario.find(r => r.preguntaId === p.id)?.respuesta ?? null}
                      onGuardar={valor => guardarRespuestaCuestionarioSalud(socioId, p.id, valor)}
                    />
                  ))}
                </div>
              </Tarjeta>
            )}
        </Apartado>
      )}

      {socio?.consentimientoSalud && (
        <Tarjeta rayas>
          <Renglon Icono={ShieldCheck} texto="Autorización de datos de salud" nota={`Registrada el ${fechaCorta(socio.consentimientoSalud.fecha)}`} />
          <Renglon texto={<span className="mv-mal">Retirar consentimiento de salud</span>} flecha={false} alPulsar={() => setConfirmarRevocar(true)} />
        </Tarjeta>
      )}
      {dialogos}
    </div>
  );

  return (
    <div>
      {/* Cabecera: semáforo + riesgo */}
      <div className="grid sm:grid-cols-2 gap-3 mb-5">
        <div className="rounded-xl border border-border p-4 flex items-center gap-3">
          <span className="text-2xl" aria-hidden>{meta.emoji}</span>
          <div>
            <p className="text-sm font-bold" style={{ color: meta.color }}>{meta.label}</p>
            <p className="text-xs text-muted-foreground">{activas.length === 0 ? 'Sin condiciones activas' : `${activas.length} condición(es) activa(s)`}</p>
          </div>
        </div>
        <div className="rounded-xl border border-border p-4">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1"><Activity size={14} /> {rmeta.label}</p>
            <span className="text-xs font-bold" style={{ color: rmeta.color }}>{riesgo.score}/10</span>
          </div>
          <div className="h-2 rounded-full bg-muted overflow-hidden" title={`Severidad ${riesgo.desglose.severidad} · Restricciones ${riesgo.desglose.restriccionesDuras} · Revisiones ${riesgo.desglose.revisiones}`}>
            <div className="h-full rounded-full transition-all" style={{ width: `${riesgo.score * 10}%`, backgroundColor: rmeta.color }} />
          </div>
          <p className="text-[10px] text-muted-foreground mt-1.5">Ayuda de atención, no un diagnóstico médico.</p>
        </div>
      </div>

      {/* Adaptar con IA (§9, individual) — solo si hay algo activo que adaptar */}
      {activas.length > 0 && (
        <div className="mb-5">
          {!adaptacionIA && (
            <button
              onClick={adaptarConIA}
              disabled={adaptacionIALoading}
              aria-busy={adaptacionIALoading}
              className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-[11px] font-bold text-primary-foreground bg-primary hover:brightness-95 [&:disabled:not([aria-busy=true])]:opacity-50 transition-colors"
            >
              {/* Tenti en sus dos estados, en vez de un robot que se convierte en
                un spinner genérico: es el MISMO objeto, primero quieto y
                después pensando. Un icono distinto mientras trabaja decía que
                había empezado otra cosa. Ocupado no es deshabilitado: no se
                atenúa. Solo en el botón, nunca junto a la adaptación que
                redacta el modelo; sobre bg-primary, con la silueta del color
                del texto. */}
              <TentiIcono ancho={18} sobre="invertida" estado={adaptacionIALoading ? 'pensando' : 'reposo'} />
              {adaptacionIALoading ? 'Adaptando…' : 'Adaptar ejercicios con IA'}
            </button>
          )}
          {adaptacionIAError && <p className="text-[11px] text-destructive mt-1.5">No se pudo generar la adaptación. Inténtalo de nuevo.</p>}
          {adaptacionIA && (
            <div className="rounded-xl border border-border bg-card p-3 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs text-foreground leading-snug">{adaptacionIA.resumen}</p>
                <button onClick={() => setAdaptacionIA(null)} title="Cerrar" className="text-muted-foreground hover:text-foreground shrink-0"><X size={14} /></button>
              </div>
              {adaptacionIA.evitar.length > 0 && (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground mb-1">Evitar</p>
                  <ul className="space-y-0.5">{adaptacionIA.evitar.map((e, i) => <li key={i} className="text-[11px] text-foreground leading-snug">· {e}</li>)}</ul>
                </div>
              )}
              {adaptacionIA.variantes.length > 0 && (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground mb-1">Variantes sugeridas</p>
                  <ul className="space-y-0.5">{adaptacionIA.variantes.map((v, i) => <li key={i} className="text-[11px] text-foreground leading-snug">· {v}</li>)}</ul>
                </div>
              )}
              <p className="text-[9px] text-muted-foreground italic">Sugerencia generada por IA: revísala antes de aplicarla. No es consejo médico.</p>
            </div>
          )}
        </div>
      )}

      {/* Evolución post-clase (§8) */}
      {respuestas.length > 0 && (
        <div className="rounded-xl border border-border p-4 mb-5">
          <p className="text-xs font-semibold text-muted-foreground mb-2.5">Evolución tras las últimas clases</p>
          <div className="flex items-center gap-1.5 flex-wrap">
            {respuestas.slice(0, 12).reverse().map(r => {
              const rm = RESPUESTA_META[r.respuesta];
              return (
                <span key={r.id} title={`${rm.label} · ${fechaCorta(r.creadoEn)}${r.nota ? ` · ${r.nota}` : ''}`}
                  className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-sm"
                  style={{ backgroundColor: rm.bg }} aria-label={rm.label}>
                  {rm.emoji}
                </span>
              );
            })}
          </div>
          <p className="text-[10px] text-muted-foreground mt-2">De la más antigua (izq.) a la más reciente (der.). Las últimas influyen en el riesgo.</p>
        </div>
      )}

      {/* Cuestionario de salud (Fase 1, ficha Lorari-vs-Tentare) — plantilla
          configurable en Configuración > Alta de alumnas > Cuestionario de salud; solo staff
          rellena aquí, nunca la propia clienta. */}
      {preguntasActivas.length > 0 && (
        <div className="rounded-xl border border-border p-4 mb-5">
          <p className="text-xs font-semibold text-muted-foreground mb-3">Cuestionario de salud</p>
          {!socio?.consentimientoSalud ? (
            <button
              onClick={() => { setTrasConsentimiento(() => () => {}); setConsentimientoDialogOpen(true); }}
              className="text-xs font-bold px-3.5 py-2 rounded-lg text-primary-foreground bg-primary hover:brightness-95 transition-colors"
            >
              Autorizar para responder
            </button>
          ) : (
            <div className="space-y-3">
              {preguntasActivas.map(p => (
                <PreguntaCuestionario
                  key={p.id}
                  pregunta={p}
                  respuesta={respuestasCuestionario.find(r => r.preguntaId === p.id)?.respuesta ?? null}
                  onGuardar={valor => guardarRespuestaCuestionarioSalud(socioId, p.id, valor)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Consentimiento de salud vigente: cuándo consta y cómo retirarlo
          (la clienta puede pedirlo en mostrador; también lo tiene en su app). */}
      {socio?.consentimientoSalud && (
        <div className="rounded-xl border border-border px-4 py-3 mb-5 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
            <ShieldCheck size={13} className="shrink-0" aria-hidden />
            Autorización de datos de salud registrada el {fechaCorta(socio.consentimientoSalud.fecha)}
          </p>
          <button
            onClick={() => setConfirmarRevocar(true)}
            className="text-[11px] font-semibold text-destructive hover:underline"
          >
            Retirar consentimiento de salud
          </button>
        </div>
      )}

      {/* Línea de tiempo */}
      <div className="flex items-center justify-between mb-4">
        <p className="text-xs font-medium text-muted-foreground">{condiciones.length} registro(s) en la ficha</p>
        <button onClick={abrirNueva} className="flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-lg text-primary-foreground bg-primary hover:brightness-95 transition-colors">
          <Plus size={14} /> Añadir condición
        </button>
      </div>

      {condiciones.length === 0 ? (
        <div className="py-16 text-center border border-dashed border-border rounded-xl">
          <AlertTriangle size={28} className="mx-auto text-muted-foreground mb-3" />
          <p className="text-sm font-semibold text-muted-foreground">Ficha de salud vacía</p>
          <p className="text-xs text-muted-foreground mt-1">Registra lesiones, embarazo o condiciones que influyan en la clase.</p>
          <button onClick={abrirNueva} className="mt-4 text-xs font-bold px-4 py-2 rounded-lg text-primary-foreground bg-primary hover:brightness-95 transition-colors">Añadir la primera</button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {condiciones.map(c => (
            <CondicionCard key={c.id} c={c} now={now}
              onEdit={() => abrirEditar(c)}
              onAlta={() => void resolver(c)}
              onDelete={() => setABorrar(c)}
            />
          ))}
        </div>
      )}

      {dialogos}
    </div>
  );
}
