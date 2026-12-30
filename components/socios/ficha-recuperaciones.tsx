'use client';

// F2 (B2.3) — Recuperaciones: sección de la ficha para que la dueña conceda y
// gestione las "clases a recuperar" de la socia (dueña-first). Caducan por fecha.

import type { MostrarToast } from '@/components/ui/toast';
import { useMemo, useState } from 'react';
import { useStudio } from '@/lib/studio-context';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { Apartado, RenglonMas, Tarjeta, Vacio } from '@/components/movil/piezas';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { cn } from '@/lib/utils';
import { Plus, X, Ticket } from 'lucide-react';
import type { Recuperacion } from '@/lib/types';
import { useRol, puedeGestionarClientas } from '@/lib/permisos';

function isoHoy(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
}
function fechaCorta(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

// Viva = DISPONIBLE y no vencida. El resto (usada/anulada/caducada o disponible
// pasada de fecha) se muestra atenuado como histórico.
function estadoRecup(r: Recuperacion, hoy: string): { label: string; viva: boolean } {
  if (r.estado === 'USADA') return { label: 'Usada', viva: false };
  if (r.estado === 'ANULADA') return { label: 'Anulada', viva: false };
  if (r.estado === 'CADUCADA' || r.caducaEl < hoy) return { label: 'Caducada', viva: false };
  return { label: `Disponible · caduca ${fechaCorta(r.caducaEl)}`, viva: true };
}

const inputCls = 'w-full text-sm rounded-lg border border-border bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring';
const labelCls = 'text-xs font-semibold text-muted-foreground mb-1.5 block';

export function FichaRecuperaciones({ socioId, onToast }: { socioId: string; onToast: MostrarToast }) {
  const movil = usePanelMovil();
  // Anular una recuperación le quita a la alumna una clase que ya tenía
  // ganada, y no se puede deshacer. Antes se ejecutaba con un solo clic en un
  // icono de papelera, sin preguntar nada.
  const [anulando, setAnulando] = useState<string | null>(null);
  const { studio, recuperaciones, darRecuperacion, anularRecuperacion } = useStudio();
  // El tope lo pone el estudio (Configuración → Recuperaciones); 4 si no lo ha tocado.
  const tope = studio?.recuperacionMaxVivas ?? 4;
  // Conceder o anular una recuperación es una clase gratis: desde la 0122 lo
  // rechaza la base de datos a quien no gestiona clientas. Se ocultan los
  // botones para no ofrecer algo que va a fallar — el mismo error que ya se
  // arregló hoy dos veces.
  const puedeTocar = puedeGestionarClientas(useRol());
  const hoy = isoHoy();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [motivo, setMotivo] = useState('');
  // Vacío = caduca según la política del estudio, que es el caso normal.
  const [caducaEl, setCaducaEl] = useState('');
  const [aviso, setAviso] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const mias = useMemo(
    () => recuperaciones.filter(r => r.socioId === socioId).sort((a, b) => b.creadaEn.localeCompare(a.creadaEn)),
    [recuperaciones, socioId],
  );
  const vivas = mias.filter(r => estadoRecup(r, hoy).viva).length;

  // Una fecha anterior a hoy la rechaza la propia RPC (CADUCIDAD_EN_PASADO):
  // aquí se bloquea antes para no gastar un viaje al servidor en decir que no.
  const fechaValida = caducaEl === '' || caducaEl >= hoy;

  async function dar() {
    if (!fechaValida) return;
    setGuardando(true);
    setAviso(null);
    const r = await darRecuperacion(socioId, motivo.trim() || null, caducaEl || null);
    setGuardando(false);
    if (r === 'TOPE') { setAviso(`Ya tiene ${tope} ${tope === 1 ? 'recuperación viva' : 'recuperaciones vivas'} (el máximo de tu estudio).`); return; }
    if (r === 'ERROR') { setAviso('No se pudo crear. Inténtalo de nuevo.'); return; }
    setMotivo('');
    setCaducaEl('');
    setDialogOpen(false);
  }

  const abrir = () => { setMotivo(''); setCaducaEl(''); setAviso(null); setDialogOpen(true); };
  const dialogos = (
    <>
      <Dialog open={dialogOpen} onOpenChange={o => !o && setDialogOpen(false)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Dar recuperación</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">Le concedes una clase a recuperar. Si no pones fecha, caduca según la política del estudio (Configuración → Cómo reservan mis clientes).</p>
            <div>
              <label htmlFor="recup-motivo" className={labelCls}>Motivo (opcional)</label>
              <input id="recup-motivo" className={inputCls} value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Ej: avisó que el martes no podía" />
            </div>
            <div>
              <label htmlFor="recup-caduca" className={labelCls}>Caduca el (opcional)</label>
              <input id="recup-caduca" type="date" min={hoy} className={inputCls} value={caducaEl} onChange={e => setCaducaEl(e.target.value)} />
              <p className="text-[11px] text-muted-foreground mt-1">
                Para un caso suelto («se va tres meses y vuelve»), sin tocar la política de todo el estudio.
              </p>
            </div>
            {!fechaValida && (
              <p role="alert" className="text-xs font-medium text-destructive">
                La fecha no puede ser anterior a hoy: nacería caducada.
              </p>
            )}
            {aviso && <p className="text-xs font-medium text-warning">{aviso}</p>}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button onClick={() => setDialogOpen(false)} className="text-xs font-semibold px-4 py-2 rounded-lg border border-border text-muted-foreground hover:text-foreground">Cancelar</button>
            <button disabled={guardando || !fechaValida} onClick={dar} className="text-xs font-bold px-4 py-2 rounded-lg text-primary-foreground bg-primary hover:brightness-95 disabled:opacity-40 disabled:cursor-not-allowed">
              {guardando ? 'Concediendo…' : 'Dar recuperación'}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Anular le quita a la alumna una clase que ya tenía ganada y no se
          deshace. El resto del panel ya usa este diálogo para lo destructivo
          (22 sitios); esta papelera se había quedado sin él. */}
      <ConfirmDialog
        open={anulando !== null}
        onOpenChange={abierto => { if (!abierto) setAnulando(null); }}
        titulo="¿Anular esta recuperación?"
        descripcion="El cliente la perderá y no se puede recuperar. Si fue un error al concederla, puedes volver a dársela."
        textoConfirmar="Sí, anularla"
        destructivo
        onConfirm={async () => {
          const id = anulando;
          setAnulando(null);
          if (!id) return;
          const res = await anularRecuperacion(id);
          if (!res.ok) onToast(res.error, { variant: 'error' });
        }}
      />
    </>
  );

  if (movil) return (
    <Apartado titulo="Recuperaciones" n={vivas || undefined} accion={puedeTocar ? { texto: 'Dar una', etiqueta: 'Dar recuperación', alPulsar: abrir } : null} nota="Clases a recuperar que le has concedido.">
      <Tarjeta rayas>
        {mias.length === 0 ? <Vacio titulo="Sin recuperaciones">Concédele una si un día no pudo venir.</Vacio> : mias.map(r => {
          const st = estadoRecup(r, hoy);
          return (
            <RenglonMas
              key={r.id} de={st.label} texto={<span className={st.viva ? undefined : 'mv-gris'}>{st.label}</span>} nota={`${r.motivo || 'Sin motivo'} · concedida ${fechaCorta(r.creadaEn)}`}
              acciones={puedeTocar && st.viva ? [{ texto: 'Anular recuperación', icono: X, peligro: true, alElegir: () => setAnulando(r.id) }] : []}
            />
          );
        })}
      </Tarjeta>
      {dialogos}
    </Apartado>
  );

  return (
    <div className="border border-border rounded-xl p-5">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="min-w-0">
          <p className="text-sm font-bold text-foreground flex items-center gap-1.5">
            <Ticket size={15} className="text-muted-foreground shrink-0" /> Recuperaciones
          </p>
          <p className="text-xs text-muted-foreground">Clases a recuperar que le has concedido. {vivas} viva(s).</p>
        </div>
        {puedeTocar && (
        <button
          onClick={abrir}
          className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg text-primary-foreground bg-primary hover:brightness-95 transition-colors shrink-0"
        >
          <Plus size={14} /> Dar recuperación
        </button>
        )}
      </div>

      {mias.length === 0 ? (
        <p className="text-xs text-muted-foreground py-2">Sin recuperaciones. Concédele una si un día no pudo venir.</p>
      ) : (
        <div className="space-y-2">
          {mias.map(r => {
            const st = estadoRecup(r, hoy);
            return (
              <div key={r.id} className={cn('flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5', st.viva ? 'border-border bg-card' : 'border-dashed border-border bg-muted/30')}>
                <div className="min-w-0">
                  <p className={cn('text-sm font-semibold', st.viva ? 'text-foreground' : 'text-muted-foreground')}>{st.label}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{r.motivo || 'Sin motivo'} · concedida {fechaCorta(r.creadaEn)}</p>
                </div>
                {puedeTocar && st.viva && (
                  <button
                    onClick={() => setAnulando(r.id)}
                    title="Anular recuperación"
                    className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-muted shrink-0"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {dialogos}
    </div>
  );
}
