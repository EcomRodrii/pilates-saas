'use client';

// Los widgets de su web dentro del editor. Las reglas son las del constructor de
// siempre (`useConstructorWidgets`): borrador, contraste, confirmación antes de
// cambiar todas sus webs y el 409 si otra pestaña lo cambió.

import { useEffect, useRef, useState } from 'react';
import { useEditorComun } from './contexto-editor';
import { Code2, Paintbrush } from 'lucide-react';
import { PasoPonlo } from '@/components/widgets/paso-ponlo';
import { GestionDominios } from '@/components/widgets/dominios';
import { nadaParaSinMarco } from '@/lib/widget/estilo-nativa';
import { useStudio } from '@/lib/studio-context';
import { useRol } from '@/lib/permisos';
import { useConstructorWidgets } from '@/components/widgets/usar-constructor';
import { ConfirmarEstiloEnTuWeb, EstiloWeb } from '@/components/widgets/estilo-web';
import { WIDGETS, esDisponible } from '@/lib/widgets/catalogo';
import type { MostrarToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { Marco, campo, icono, type PropsPagina } from './marco';

export function PaginaWidgets({ slug, onPagina }: PropsPagina) {
  const editor = useEditorComun();
  const ultimaVersion = useRef(editor.version);
  const [aviso, setAviso] = useState<{ texto: string; error: boolean } | null>(null);
  const [movil, setMovil] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const mostrar: MostrarToast = (texto, o) => setAviso({ texto, error: o?.variant === 'error' });
  const [vista, setVista] = useState<'estilo' | 'codigo'>('estilo');
  const { studio } = useStudio();
  const rol = useRol();
  const {
    w, setActivoId, estiloWeb: web, metodo, piezas, contenido, faltaPrevia, entrada, plataforma, receta, origen,
    copia, desfase, creando, prepararCodigo, registrarCopia, elegirMetodo, cambiar, datos, dominiosAutorizados,
    guardarDominios, direccionWeb,
  } = useConstructorWidgets({ slug, showToast: mostrar });
  // Ver el código prepara lo publicado de ese widget, como «Ponlo en tu web».
  const verCodigo = () => { prepararCodigo(w.id); setVista('codigo'); };
  const aplicando = web.envio === 'aplicando';
  useEffect(() => {
    if (editor.activa !== 'widgets' || ultimaVersion.current === editor.version) return;
    ultimaVersion.current = editor.version;
    // Relee la base publicada y conserva el borrador propio (la misma regla del 409).
    web.releer();
  }, [editor.activa, editor.version, web]);

  async function aplicar() {
    setConfirmando(false);
    if (rol !== 'PROPIETARIO') return;
    const r = await web.aplicar();
    if (r.ok) { ultimaVersion.current = editor.version + 1; editor.publicado(); }
    setAviso(r.ok ? { texto: 'Guardado. Tus widgets ya se ven así en tu web.', error: false } : { texto: r.mensaje, error: true });
  }

  return (
    <Marco
      pagina="widgets" onPagina={onPagina}
      modos={(
        <>
          <button type="button" onClick={() => setVista('estilo')} className={cn(icono, vista === 'estilo' && 'bg-muted text-primary')} aria-label="Estilo" aria-pressed={vista === 'estilo'}><Paintbrush size={18} /></button>
          <button type="button" onClick={verCodigo} className={cn(icono, vista === 'codigo' && 'bg-muted text-primary')} aria-label="Código para tu web" aria-pressed={vista === 'codigo'}><Code2 size={18} /></button>
        </>
      )}
      movil={vista === 'estilo' ? { activo: movil, alternar: () => setMovil((m) => !m) } : undefined}
      verHref={`/reservar/${slug}`}
      guardar={{ onClick: () => setConfirmando(true), disabled: rol !== 'PROPIETARIO' || !web.pendiente || web.errores.length > 0 || aplicando || web.relectura !== null, guardando: aplicando }}
      hayCambios={web.pendiente}
      aviso={aviso}
      izquierda={(
        <div className="@container/config space-y-5 p-4">
          <label className="block text-[12.5px]">
            <span className="mb-1 block font-semibold">Widget que miras</span>
            <select className={campo} value={w.id} onChange={(e) => { setActivoId(e.target.value); if (vista === 'codigo') prepararCodigo(e.target.value); }}>
              {WIDGETS.filter(esDisponible).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </select>
          </label>
          {web.pendiente && (
            <button type="button" onClick={web.descartar} className="text-[13px] font-medium text-[#005bd3]">Descartar los cambios</button>
          )}
          <a href="/configuracion?tab=web&abrir=widgets&vista=resultados" target="_blank" rel="noreferrer" className="text-[13px] underline">Cómo le va a tu página</a>
          <EstiloWeb estado={web} metodo={metodo} soloLectura={rol !== 'PROPIETARIO'} verApariencia={rol === 'PROPIETARIO'} piezas={piezas} sinBarra variante="v2" />
          {vista === 'estilo' && (
            <button type="button" onClick={verCodigo} className="block w-full border-t border-border pt-3 text-left text-[13px] font-medium text-[#005bd3]">
              Copiar el código y ponerlo en tu web
            </button>
          )}
          <ConfirmarEstiloEnTuWeb
            abierto={confirmando && rol === 'PROPIETARIO'} onAbierto={setConfirmando} piezas={piezas} borrador={web.borrador}
            titulo="¿Aplicar este estilo en tu web?" verbo="Aplicar en mi web" onConfirmar={aplicar}
          />
        </div>
      )}
    >
      {vista === 'codigo' ? (
        <div className="@container/config h-full w-full overflow-y-auto rounded-xl border border-border bg-background p-4">
          <PasoPonlo
            key={w.id}
            entrada={entrada} metodo={metodo} plataforma={plataforma} receta={receta}
            estudio={studio?.nombre ?? 'mi estudio'} origen={origen} copiado={copia} desfase={desfase}
            estiloSinAplicar={web.pendiente}
            estiloAplicado={web.fase === 'listo' ? !nadaParaSinMarco(web.publicado) : null}
            onCopiado={registrarCopia} preparando={creando === w.id} onMetodo={elegirMetodo} cambiar={cambiar}
            proximasClases={datos.proximasClases} dominiosAutorizados={dominiosAutorizados} verDominios={false} showToast={mostrar}
            dominios={(
              <GestionDominios
                dominios={dominiosAutorizados} onGuardar={guardarDominios} showToast={mostrar}
                puedeCambiar={rol === 'PROPIETARIO'} sugerido={direccionWeb}
              />
            )}
          />
        </div>
      ) : (
        <div className={cn('h-full overflow-y-auto rounded-xl border border-border bg-white', movil ? 'w-[390px] max-w-full' : 'w-full')}>
          {!contenido ? (
            <p className="p-6 text-sm text-muted-foreground">{faltaPrevia ?? 'Cargando…'}</p>
          ) : contenido.tipo === 'componente' ? contenido.nodo : (
            <iframe key={web.version} src={contenido.src} title="Vista previa del widget" className="h-full w-full" />
          )}
        </div>
      )}
    </Marco>
  );
}
