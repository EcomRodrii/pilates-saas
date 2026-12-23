'use client';

import { useMemo, useRef, useState, useId } from 'react';
import { useRouter } from 'next/navigation';
import {
  Upload, FileSpreadsheet, Download, Check, AlertTriangle,
  ArrowLeft, ArrowRight, Users, PartyPopper, Info,
} from 'lucide-react';
import {
  parseCsv, autoMapearMembresia, validarFilasMembresia, serializeCsv, CAMPOS_MEMBRESIA,
  type CampoMembresia, type ParsedCsv, type FilaMembresia,
} from '@/lib/csv';
import { importarMembresias, type ResultadoImport } from '@/lib/api-client';
import { PageHeader } from '@/components/ui/page-header';

type Paso = 1 | 2 | 3;

const PLANTILLA_HEADERS = ['Email', 'Plan', 'Sesiones restantes', 'Fecha de inicio', 'Fecha de fin', 'Estado'];
const PLANTILLA_EJEMPLO = [
  ['ana@ejemplo.com', 'Bono 10 sesiones', '7', '01/02/2024', '', 'ACTIVA'],
  ['lucia@ejemplo.com', 'Mensual ilimitado', '', '15/01/2024', '', 'ACTIVA'],
];

const MAPEO_VACIO: Record<CampoMembresia, number> = {
  email: -1, plan: -1, sesiones: -1, fecha_inicio: -1, fecha_fin: -1, estado: -1,
};

function descargar(nombre: string, contenido: string) {
  const blob = new Blob(['﻿' + contenido], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ImportarMembresiasPage() {
  const uid = useId();
  const router = useRouter();
  const [paso, setPaso] = useState<Paso>(1);
  const [parsed, setParsed] = useState<ParsedCsv | null>(null);
  const [nombreArchivo, setNombreArchivo] = useState('');
  const [mapeo, setMapeo] = useState<Record<CampoMembresia, number>>(MAPEO_VACIO);
  const [dragActivo, setDragActivo] = useState(false);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [importando, setImportando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoImport | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const validadas = useMemo(
    () => (parsed ? validarFilasMembresia(parsed.rows, mapeo) : []),
    [parsed, mapeo],
  );
  const conteo = useMemo(() => {
    let ok = 0, err = 0;
    for (const f of validadas) { if (f.estado === 'ok') ok++; else err++; }
    return { ok, err };
  }, [validadas]);

  // Lo que no ha entrado, con la fila del ARCHIVO: las descartadas en la revisión y las que rechaza el
  // servidor, que numera solo las que recibe.
  const enviadas = validadas.filter((f) => f.estado === 'ok');
  const problemas = [
    ...validadas.filter((f) => f.estado === 'error').map((f) => ({ fila: f.fila, email: f.datos.email, motivo: f.motivo ?? 'Error' })),
    ...(resultado?.errores ?? []).map((e) => ({ ...e, fila: enviadas[e.fila - 1]?.fila ?? e.fila })),
  ].sort((a, b) => a.fila - b.fila);

  const obligatoriosMapeados = mapeo.email >= 0 && mapeo.plan >= 0;
  const puedeImportar = obligatoriosMapeados && conteo.ok > 0 && !importando;

  async function cargarArchivo(file: File) {
    setErrorCarga(null);
    if (!/\.csv$/i.test(file.name) && file.type !== 'text/csv') {
      setErrorCarga('Sube un archivo .csv. Si tienes Excel, expórtalo como CSV primero.');
      return;
    }
    try {
      const texto = await file.text();
      const p = parseCsv(texto);
      if (p.headers.length === 0 || p.rows.length === 0) {
        setErrorCarga('El archivo no tiene filas de datos.');
        return;
      }
      setParsed(p);
      setMapeo(autoMapearMembresia(p.headers));
      setNombreArchivo(file.name);
      setPaso(2);
    } catch {
      setErrorCarga('No se pudo leer el archivo. ¿Seguro que es un CSV válido?');
    }
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragActivo(false);
    const file = e.dataTransfer.files?.[0];
    if (file) cargarArchivo(file);
  }

  async function ejecutarImport() {
    setImportando(true);
    const filas: FilaMembresia[] = enviadas.map((f) => f.datos);
    setResultado(await importarMembresias(filas));
    setImportando(false);
    setPaso(3);
  }

  function reiniciar() {
    setPaso(1);
    setParsed(null);
    setNombreArchivo('');
    setResultado(null);
    setErrorCarga(null);
    setMapeo(MAPEO_VACIO);
  }

  return (
    <div className="space-y-6 min-h-dvh" style={{ backgroundColor: 'var(--background)' }}>
      <PageHeader
        back={{ href: '/clientas/importar', label: 'Volver a importar clientes' }}
        title="Importar membresías"
        description="Trae las membresías y bonos activos de tus clientes desde un CSV."
      />

      {/* Aviso de requisitos */}
      <div className="flex items-start gap-2 text-[12.5px] rounded-xl px-4 py-3 border max-w-2xl" style={{ backgroundColor: 'color-mix(in srgb, var(--primary) 6%, transparent)', borderColor: 'var(--border)', color: 'var(--muted-foreground)' }}>
        <Info size={15} className="shrink-0 mt-0.5 text-primary" />
        <span>Antes de importar, las <strong className="text-foreground">clientes</strong> (por email) y los <strong className="text-foreground">planes</strong> (por nombre) deben existir ya en tu cuenta. Se emparejan automáticamente.</span>
      </div>

      {/* Stepper */}
      <div className="flex items-center gap-2 text-[12px] font-medium">
        {(['Subir archivo', 'Revisar y mapear', 'Importar'] as const).map((label, i) => {
          const n = (i + 1) as Paso;
          const activo = paso === n;
          const hecho = paso > n;
          return (
            <div key={label} className="flex items-center gap-2">
              <span
                className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold"
                style={{
                  backgroundColor: activo || hecho ? 'var(--primary)' : 'var(--muted)',
                  color: activo || hecho ? 'var(--primary-foreground)' : 'var(--muted-foreground)',
                }}
              >
                {hecho ? <Check size={12} /> : n}
              </span>
              <span className={activo ? 'text-foreground' : 'text-muted-foreground'}>{label}</span>
              {i < 2 && <span className="w-6 h-px bg-border mx-1" />}
            </div>
          );
        })}
      </div>

      {/* ── Paso 1: subir ──────────────────────────────────────────────────── */}
      {paso === 1 && (
        <div className="space-y-4 max-w-2xl">
          <div
            onDragOver={(e) => { e.preventDefault(); setDragActivo(true); }}
            onDragLeave={() => setDragActivo(false)}
            onDrop={onDrop}
            onClick={() => inputRef.current?.click()}
            className="border-2 border-dashed rounded-2xl px-6 py-14 text-center cursor-pointer transition-colors"
            style={{
              borderColor: dragActivo ? 'var(--primary)' : 'var(--border)',
              backgroundColor: dragActivo ? 'color-mix(in srgb, var(--primary) 6%, transparent)' : 'var(--card)',
            }}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) cargarArchivo(f); }}
            />
            <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
              <Upload size={22} className="text-primary" />
            </div>
            <p className="text-[15px] font-semibold text-foreground">Arrastra tu CSV aquí</p>
            <p className="text-[13px] text-muted-foreground mt-1">o haz clic para seleccionarlo</p>
          </div>

          {errorCarga && (
            <div className="flex items-start gap-2 text-[13px] rounded-xl px-4 py-3 border" style={{ backgroundColor: 'color-mix(in srgb, var(--destructive, #d33) 8%, transparent)', borderColor: 'color-mix(in srgb, var(--destructive, #d33) 30%, transparent)', color: 'var(--destructive, #8E3722)' }}>
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <span>{errorCarga}</span>
            </div>
          )}

          <div className="flex items-center gap-4 text-[13px]">
            <button
              onClick={() => descargar('plantilla-membresias-tentare.csv', serializeCsv(PLANTILLA_HEADERS, PLANTILLA_EJEMPLO))}
              className="inline-flex items-center gap-1.5 text-primary font-medium hover:underline"
            >
              <Download size={14} /> Descargar plantilla de ejemplo
            </button>
            <span className="text-muted-foreground">Columnas mínimas: <strong className="text-foreground">Email</strong> y <strong className="text-foreground">Plan</strong>.</span>
          </div>
        </div>
      )}

      {/* ── Paso 2: mapear + previsualizar ─────────────────────────────────── */}
      {paso === 2 && parsed && (
        <div className="space-y-5">
          <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <FileSpreadsheet size={15} className="text-foreground" />
            <strong className="text-foreground">{nombreArchivo}</strong>
            · {parsed.rows.length} filas · delimitador «{parsed.delimiter === '\t' ? 'tab' : parsed.delimiter}»
          </div>

          <div className="bg-card border border-border rounded-2xl p-5">
            <h2 className="text-[13px] font-semibold text-foreground mb-1">Relaciona tus columnas</h2>
            <p className="text-[12px] text-muted-foreground mb-4">Hemos intentado adivinarlas. Ajusta lo que haga falta.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {CAMPOS_MEMBRESIA.map(({ campo, etiqueta, obligatorio }) => (
                <div key={campo} className="space-y-1.5">
                  <label htmlFor={`${uid}-1`} className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                    {etiqueta}
                    {obligatorio && <span className="text-primary">*</span>}
                  </label>
                  <select id={`${uid}-1`}
                    value={mapeo[campo]}
                    onChange={(e) => setMapeo((m) => ({ ...m, [campo]: Number(e.target.value) }))}
                    className="w-full text-[13px] bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:border-muted-foreground transition-colors"
                  >
                    <option value={-1}>— Sin asignar —</option>
                    {parsed.headers.map((h, i) => (
                      <option key={i} value={i}>{h || `Columna ${i + 1}`}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            {!obligatoriosMapeados && (
              <p className="text-[12px] mt-4 flex items-center gap-1.5" style={{ color: 'var(--destructive, #8E3722)' }}>
                <AlertTriangle size={14} /> Asigna al menos <strong>Email</strong> y <strong>Plan</strong> para continuar.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 max-w-md">
            <Contador color="#35785A" valor={conteo.ok} label="Listas para importar" Icon={Check} />
            <Contador color="#A8442A" valor={conteo.err} label="Con errores (se omiten)" Icon={AlertTriangle} />
          </div>

          <div className="bg-card border border-border rounded-2xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-border text-[12px] font-semibold text-muted-foreground">
              Vista previa (primeras {Math.min(8, validadas.length)} de {validadas.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wide text-muted-foreground">
                    <th className="text-left font-semibold px-4 py-2">Estado</th>
                    <th className="text-left font-semibold px-4 py-2">Email</th>
                    <th className="text-left font-semibold px-4 py-2">Plan</th>
                    <th className="text-left font-semibold px-4 py-2">Sesiones</th>
                    <th className="text-left font-semibold px-4 py-2">Inicio</th>
                  </tr>
                </thead>
                <tbody>
                  {validadas.slice(0, 8).map((f) => (
                    <tr key={f.fila} className="border-t border-border">
                      <td className="px-4 py-2"><EstadoBadge estado={f.estado} motivo={f.motivo} /></td>
                      <td className="px-4 py-2 text-muted-foreground">{f.datos.email || '—'}</td>
                      <td className="px-4 py-2 text-foreground">{f.datos.plan || <span className="text-muted-foreground">—</span>}</td>
                      <td className="px-4 py-2 text-muted-foreground">{f.datos.sesiones ?? '—'}</td>
                      <td className="px-4 py-2 text-muted-foreground">{f.datos.fechaInicio || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <button onClick={reiniciar} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground transition-colors">
              <ArrowLeft size={14} /> Elegir otro archivo
            </button>
            <button
              onClick={ejecutarImport}
              disabled={!puedeImportar}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-[13px] font-semibold text-primary-foreground bg-primary hover:brightness-95 transition-all shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {importando ? 'Importando…' : <>Importar {conteo.ok} membresías <ArrowRight size={14} /></>}
            </button>
          </div>
        </div>
      )}

      {/* ── Paso 3: resultado ──────────────────────────────────────────────── */}
      {paso === 3 && resultado && (
        <div className="max-w-xl space-y-5">
          {resultado.error ? (
            <div className="bg-card border border-border rounded-2xl p-6 text-center">
              <div className="w-12 h-12 rounded-2xl mx-auto mb-3 flex items-center justify-center" style={{ backgroundColor: 'color-mix(in srgb, var(--destructive, #d33) 12%, transparent)' }}>
                <AlertTriangle size={22} style={{ color: 'var(--destructive, #8E3722)' }} />
              </div>
              <p className="text-[15px] font-semibold text-foreground">La importación falló</p>
              <p className="text-[13px] text-muted-foreground mt-1">{resultado.error}</p>
              {resultado.importadas > 0 && (
                <p className="text-[13px] text-muted-foreground mt-2">Se importaron {resultado.importadas} antes del fallo.</p>
              )}
            </div>
          ) : (
            <div className="bg-card border border-border rounded-2xl p-6 text-center">
              <div className="w-12 h-12 rounded-2xl bg-primary/10 mx-auto mb-3 flex items-center justify-center">
                <PartyPopper size={22} className="text-primary" />
              </div>
              <p className="text-[17px] font-bold text-foreground">
                {resultado.importadas} {resultado.importadas === 1 ? 'membresía importada' : 'membresías importadas'}
              </p>
              <p className="text-[13px] text-muted-foreground mt-1">
                {resultado.duplicadas > 0 && `${resultado.duplicadas} omitidas por existir ya (mismo cliente y plan). `}
                {problemas.length > 0 && `${problemas.length} sin importar por errores.`}
                {resultado.duplicadas === 0 && problemas.length === 0 && 'Todo limpio.'}
              </p>
            </div>
          )}

          {problemas.length > 0 && (
            <div className="bg-card border border-border rounded-2xl overflow-hidden">
              <div className="px-4 py-2.5 border-b border-border flex items-center justify-between">
                <span className="text-[12px] font-semibold text-muted-foreground">Filas con problemas</span>
                <button
                  onClick={() => descargar('errores-membresias.csv', serializeCsv(['Fila', 'Email', 'Motivo'], problemas.map((e) => [String(e.fila), e.email, e.motivo])))}
                  className="inline-flex items-center gap-1.5 text-[12px] text-primary font-medium hover:underline"
                >
                  <Download size={14} /> Descargar
                </button>
              </div>
              <div className="max-h-52 overflow-y-auto text-[13px]">
                {problemas.slice(0, 50).map((e, i) => (
                  <div key={i} className="flex items-start gap-3 px-4 py-2 border-t border-border first:border-t-0">
                    <span className="text-muted-foreground w-12 shrink-0">#{e.fila}</span>
                    <div className="flex-1 min-w-0 sm:flex sm:justify-between sm:gap-3">
                      <p className="text-foreground truncate">{e.email || '(sin email)'}</p>
                      <p className="text-muted-foreground sm:max-w-[65%] sm:shrink-0 sm:text-right">{e.motivo}</p>
                    </div>
                  </div>
                ))}
                {problemas.length > 50 && (
                  <p className="px-4 py-2 border-t border-border text-muted-foreground">
                    Y {problemas.length - 50} más: descarga la lista para verlas todas.
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center gap-3">
            <button
              onClick={() => router.push('/clientas')}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-[13px] font-semibold text-primary-foreground bg-primary hover:brightness-95 transition-all shadow-sm"
            >
              <Users size={14} /> Ver mis clientes
            </button>
            <button onClick={reiniciar} className="text-[13px] font-medium text-muted-foreground hover:text-foreground transition-colors">
              Importar otro archivo
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Contador({ color, valor, label, Icon }: { color: string; valor: number; label: string; Icon: React.ElementType }) {
  return (
    <div className="bg-card border border-border rounded-xl px-4 py-3 flex items-center gap-3">
      <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: color + '1A' }}>
        <Icon size={16} style={{ color }} />
      </div>
      <div className="min-w-0">
        <p className="text-[20px] font-bold text-foreground leading-tight">{valor}</p>
        <p className="text-[11px] text-muted-foreground truncate">{label}</p>
      </div>
    </div>
  );
}

function EstadoBadge({ estado, motivo }: { estado: 'ok' | 'error'; motivo?: string }) {
  const cfg = estado === 'ok'
    ? { color: '#35785A', texto: 'Lista', Icon: Check }
    : { color: '#A8442A', texto: motivo ?? 'Error', Icon: AlertTriangle };
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md whitespace-nowrap" style={{ backgroundColor: cfg.color + '1A', color: cfg.color }} title={motivo}>
      <cfg.Icon size={10} /> {cfg.texto}
    </span>
  );
}
