'use client';

import { useState } from 'react';
import { Plus, Pencil, Sparkles } from 'lucide-react';
import { TarjetaAjuste } from '@/components/configuracion/shell/tarjeta-ajuste';
import { useStudio } from '@/lib/studio-context';
import { ACHIEVEMENT_METRICS } from '@/lib/engines/achievement-engine';
import type { AchievementDefinition, AchievementMetric } from '@/lib/types';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { Field, inputCls, btnPrimary, btnSecondary, cardCls } from '@/components/configuracion/estilos';
import type { MostrarToast } from '@/components/ui/toast';
import { MiniaturaInsignia, SelectorInsignia } from '@/components/configuracion/selector-insignia';

// Punto de partida opcional (botón "Cargar logros sugeridos") — no se
// insertan solos, el estudio decide si los quiere y puede editarlos después.
const LOGROS_SUGERIDOS: Omit<AchievementDefinition, 'id' | 'studioId' | 'creadoEn'>[] = [
  { metric: 'RESERVAS_TOTALES', nombre: 'Primera reserva', descripcion: 'Tu primera clase reservada.', umbral: 1, icono: 'calendario', creditosRecompensa: 20, activo: true },
  { metric: 'CLASES_ASISTIDAS', nombre: 'Primera clase', descripcion: 'Has asistido a tu primera clase.', umbral: 1, icono: 'hecho', creditosRecompensa: 15, activo: true },
  { metric: 'CLASES_ASISTIDAS', nombre: '5 clases', descripcion: 'Has asistido a 5 clases.', umbral: 5, icono: 'estrella', creditosRecompensa: 25, activo: true },
  { metric: 'CLASES_ASISTIDAS', nombre: '10 clases', descripcion: 'Has asistido a 10 clases.', umbral: 10, icono: 'medalla', creditosRecompensa: 40, activo: true },
  { metric: 'CLASES_ASISTIDAS', nombre: '25 clases', descripcion: 'Has asistido a 25 clases.', umbral: 25, icono: 'premio', creditosRecompensa: 75, activo: true },
  { metric: 'CLASES_ASISTIDAS', nombre: '50 clases', descripcion: 'Has asistido a 50 clases.', umbral: 50, icono: 'trofeo', creditosRecompensa: 150, activo: true },
  { metric: 'CLASES_ASISTIDAS', nombre: '100 clases', descripcion: 'Has asistido a 100 clases.', umbral: 100, icono: 'corona', creditosRecompensa: 300, activo: true },
  { metric: 'SEMANAS_CONSECUTIVAS', nombre: 'Entrenar 4 semanas', descripcion: '4 semanas seguidas entrenando.', umbral: 4, icono: 'racha', creditosRecompensa: 60, activo: true },
  { metric: 'SEMANAS_CONSECUTIVAS', nombre: 'Entrenar 10 semanas', descripcion: '10 semanas seguidas entrenando.', umbral: 10, icono: 'destellos', creditosRecompensa: 150, activo: true },
  { metric: 'RESERVAS_TOTALES', nombre: '100 reservas', descripcion: 'Has hecho 100 reservas en total.', umbral: 100, icono: 'medalla', creditosRecompensa: 200, activo: true },
  { metric: 'ASISTENCIA_MENSUAL_COMPLETA', nombre: '100% asistencia mensual', descripcion: 'Un mes completo sin ninguna falta.', umbral: 1, icono: 'hecho', creditosRecompensa: 50, activo: true },
  { metric: 'ASISTENCIA_CUMPLEANOS', nombre: 'Feliz cumpleaños', descripcion: 'Has entrenado el día de tu cumpleaños.', umbral: 1, icono: 'cumpleanos', creditosRecompensa: 100, activo: true },
];

const emptyForm = (): Omit<AchievementDefinition, 'id' | 'studioId' | 'creadoEn'> => ({
  metric: 'CLASES_ASISTIDAS', nombre: '', descripcion: '', umbral: 5, icono: 'trofeo', creditosRecompensa: 0, activo: true,
});

export function TabLogros({ showToast }: { showToast: MostrarToast }) {
  const { achievementDefinitions, addAchievementDefinition, updateAchievementDefinition } = useStudio();
  const [modal, setModal] = useState<'nuevo' | 'editar' | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm());
  // Auditoría 2026-09-16 (FE-7): sin este cerrojo, dos clics en una conexión
  // lenta creaban dos filas idénticas. Mismo patrón que ya usa
  // app/(dashboard)/citas/page.tsx (`if (guardando) return;` + `disabled`).
  const [guardando, setGuardando] = useState(false);

  function openNuevo() { setForm(emptyForm()); setEditId(null); setModal('nuevo'); }
  function openEditar(a: AchievementDefinition) {
    setForm({ metric: a.metric, nombre: a.nombre, descripcion: a.descripcion ?? '', umbral: a.umbral, icono: a.icono, creditosRecompensa: a.creditosRecompensa, activo: a.activo });
    setEditId(a.id);
    setModal('editar');
  }
  async function guardar() {
    if (!form.nombre.trim() || form.umbral <= 0) return;
    if (guardando) return;
    setGuardando(true);
    try {
      const res = modal === 'nuevo' ? await addAchievementDefinition(form) : editId ? await updateAchievementDefinition(editId, form) : { ok: true as const };
      if (!res.ok) { showToast(res.error, { variant: 'error' }); return; }
      setModal(null);
      showToast(modal === 'nuevo' ? 'Logro creado' : 'Logro actualizado');
    } finally { setGuardando(false); }
  }
  async function cargarSugeridos() {
    const existentes = new Set(achievementDefinitions.map(a => a.nombre));
    const nuevos = LOGROS_SUGERIDOS.filter(l => !existentes.has(l.nombre));
    const resultados = await Promise.all(nuevos.map(addAchievementDefinition));
    const fallos = resultados.filter(r => !r.ok).length;
    showToast(
      nuevos.length === 0 ? 'Ya tienes todos los logros sugeridos'
        : fallos > 0 ? `${nuevos.length - fallos} de ${nuevos.length} logros añadidos: reintenta los que faltan`
          : `${nuevos.length} logros añadidos`,
    );
  }

  const metricLabel = (m: AchievementMetric) => ACHIEVEMENT_METRICS.find(x => x.metric === m)?.nombre ?? m;

  return (
    <TarjetaAjuste
      id="logros"
      marco={false}
      acciones={
        <>
          <button onClick={cargarSugeridos} className={btnSecondary}>
            <Sparkles size={14} className="inline mr-1" aria-hidden />Cargar sugeridos
          </button>
          <button onClick={openNuevo} className={btnPrimary}>
            <Plus size={14} aria-hidden /> Nuevo logro
          </button>
        </>
      }
    >
    <div className="space-y-4">
      <p className="text-[12px] text-muted-foreground">
        El umbral de cada logro lo defines tú (5 clases, 10 clases, lo que sea), nunca está fijo en el código.
      </p>

      {achievementDefinitions.length === 0 ? (
        <div className={cn(cardCls, 'p-8 text-center')}>
          <p className="text-[13px] text-muted-foreground">Aún no hay logros configurados.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 @md/config:grid-cols-2 gap-3">
          {achievementDefinitions.map(a => (
            <div key={a.id} className={cn(cardCls, 'p-4 flex items-start gap-3')}>
              <div className="w-10 h-10 rounded-xl bg-brand/10 flex items-center justify-center text-[18px] shrink-0">
                <MiniaturaInsignia icono={a.icono} porDefecto="trofeo" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-semibold text-foreground">{a.nombre}</p>
                <p className="text-[12px] text-muted-foreground">{metricLabel(a.metric)} · umbral {a.umbral}{a.creditosRecompensa > 0 ? ` · +${a.creditosRecompensa} créditos` : ''}</p>
                {!a.activo && <span className="text-xs font-bold uppercase text-muted-foreground">Inactivo</span>}
              </div>
              <button onClick={() => openEditar(a)} aria-label="Editar logro" className="max-md:size-11 w-7 h-7 flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground shrink-0">
                <Pencil size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      <Dialog open={modal !== null} onOpenChange={open => !open && setModal(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{modal === 'nuevo' ? 'Nuevo logro' : 'Editar logro'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Field label="Nombre"
                description="Corto y celebratorio: es lo que aparece en la notificación de logro."
              >
                <input className={inputCls} value={form.nombre} placeholder="Ej. 10 clases" onChange={e => setForm(f => ({ ...f, nombre: e.target.value }))} autoFocus />
              </Field>
            </div>
            <div>
              <Field label="Insignia" description="La que verá el cliente en su app al conseguirlo.">
                <SelectorInsignia valor={form.icono} onChange={clave => setForm(f => ({ ...f, icono: clave }))} />
              </Field>
            </div>
            <div>
              <Field label="Descripción"
                description="Qué ha hecho para ganarlo. Aparece bajo el nombre en su perfil."
              >
                <input className={inputCls} value={form.descripcion ?? ''} onChange={e => setForm(f => ({ ...f, descripcion: e.target.value }))} />
              </Field>
            </div>
            <div>
              <Field label="Métrica"
                description="Qué se cuenta para dar el logro. Se calcula solo con la actividad que ya registra la app."
              >
                <select className={inputCls} value={form.metric} onChange={e => setForm(f => ({ ...f, metric: e.target.value as AchievementMetric }))}>
                  {ACHIEVEMENT_METRICS.map(m => (
                    <option key={m.metric} value={m.metric}>{m.nombre}</option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Field label="Umbral"
                  description="A partir de qué cifra se concede. Con métrica «clases asistidas» y umbral 10, se otorga en la décima clase."
                >
                  <input type="number" min={1} className={inputCls} value={form.umbral} onChange={e => setForm(f => ({ ...f, umbral: Math.max(1, parseInt(e.target.value, 10) || 1) }))} />
                </Field>
              </div>
              <div>
                <Field label="Créditos de regalo"
                  description="Créditos que se le suman al conseguirlo, para canjear por recompensas. 0 = solo la insignia."
                >
                  <input type="number" min={0} className={inputCls} value={form.creditosRecompensa} onChange={e => setForm(f => ({ ...f, creditosRecompensa: Math.max(0, parseInt(e.target.value, 10) || 0) }))} />
                </Field>
              </div>
            </div>
            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 text-[13px] text-foreground">
                <input type="checkbox" checked={form.activo} onChange={e => setForm(f => ({ ...f, activo: e.target.checked }))} />
                Activo
              </label>
              <div className="flex gap-2">
                <button onClick={() => setModal(null)} className={btnSecondary}>Cancelar</button>
                <button onClick={guardar} disabled={guardando} className={btnPrimary}>{guardando ? 'Guardando…' : 'Guardar'}</button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
    </TarjetaAjuste>
  );
}
