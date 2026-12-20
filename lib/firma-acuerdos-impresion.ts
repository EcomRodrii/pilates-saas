// ───────────────────────────────────────────────────────────
// Copia imprimible de UNA firma de acuerdos (fase 3c): una página HTML sola, sin scripts ni recursos externos,
// pensada para «Imprimir → Guardar como PDF» desde el navegador. Función PURA (se prueba con `node --test`).
//
// Lleva lo que la firma prueba: el texto EXACTO que se firmó, el trazo, quién, cuándo y la huella del texto.
// No lleva la IP ni el user-agent (prueba técnica que se conserva, no se reparte) ni la cuenta del equipo que la
// registró en recepción (dato de esa persona): solo si fue en recepción o desde la app.
// ───────────────────────────────────────────────────────────

import { trazoASvg } from './firma-acuerdos-panel.ts';
import type { Trazo } from './firma-acuerdos.ts';

export interface DatosImpresion {
  estudio: string;
  documento: string;
  clienta: string;
  /** Ya formateada en la zona del estudio. */
  firmadoEn: string;
  origen: 'app' | 'recepcion' | null;
  hash: string;
  texto: string;
  /** `null` = el trazo guardado no es válido: se dice, no se inventa. */
  trazo: Trazo | null;
}

export function escaparHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function paginaImprimible(d: DatosImpresion): string {
  const e = escaparHtml;
  const origen = d.origen === 'recepcion' ? 'Firmada en recepción, con el dispositivo del estudio' : d.origen === 'app' ? 'Firmada por la propia clienta desde su app' : '';
  const firma = d.trazo
    ? `<svg viewBox="0 0 1000 1000" preserveAspectRatio="none" role="img" aria-label="Firma de ${e(d.clienta)}"><path d="${e(trazoASvg(d.trazo))}" fill="none" stroke="#111" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`
    : '<p class="aviso">El trazo guardado no se puede mostrar.</p>';
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${e(d.documento)} · ${e(d.clienta)}</title>
<style>
body{font:14px/1.5 system-ui,sans-serif;color:#111;max-width:720px;margin:24px auto;padding:0 16px}
h1{font-size:20px;margin:0 0 4px}.meta{color:#444;margin:0 0 16px}
dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:0 0 20px}dt{color:#555}dd{margin:0;word-break:break-word}
.texto{white-space:pre-wrap;word-break:break-word;border:1px solid #ccc;border-radius:8px;padding:12px;margin:0 0 20px}
svg{width:100%;height:160px;border:1px solid #ccc;border-radius:8px;background:#fff}
.hash{font:11px/1.4 ui-monospace,monospace;color:#555;word-break:break-all}.aviso{color:#a00}
.nota{color:#555;font-size:12px;margin-top:20px}
@media print{body{margin:0}.nota-pantalla{display:none}}
</style></head><body>
<h1>${e(d.documento)}</h1>
<p class="meta">${e(d.estudio)}</p>
<dl><dt>Clienta</dt><dd>${e(d.clienta)}</dd><dt>Firmada el</dt><dd>${e(d.firmadoEn)}</dd>${origen ? `<dt>Cómo</dt><dd>${e(origen)}</dd>` : ''}</dl>
<h2 style="font-size:14px;margin:0 0 6px">Texto firmado</h2>
<div class="texto">${e(d.texto)}</div>
<h2 style="font-size:14px;margin:0 0 6px">Firma</h2>
${firma}
<p class="hash">Huella del texto (SHA-256): ${e(d.hash)}</p>
<p class="nota nota-pantalla">Para guardarla en PDF: Imprimir (Ctrl+P / ⌘P) y elegir «Guardar como PDF».</p>
</body></html>`;
}
