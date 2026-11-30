import * as Sentry from '@sentry/nextjs';
import { sanearEventoSentry, sanearMigaSentry } from '@/lib/sentry-scrub';

// Sentry (servidor). Se activa solo si hay DSN (NEXT_PUBLIC_SENTRY_DSN); sin él
// es un no-op, así que la app funciona igual mientras no lo configures en Vercel.
Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  enabled: !!process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: 0.1,
  // ⚠️ Sin esto Sentry 11 manda las trazas span a span y NO llama a
  // `beforeSendTransaction`: saldrían sin sanear (lib/sentry-trazas.test.ts).
  traceLifecycle: 'static',
  // Mantener la política de no recolectar PII con los defaults más amplios de Sentry 11.
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    graphQL: { document: false, variables: false },
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
    databaseQueryData: false,
    queues: false,
    stackFrameVariables: false,
  },
  // La política del SDK solo filtra datos recolectados automáticamente: lo que el código
  // mete en extra, mensajes o URLs pasa por el saneado común (lib/sentry-scrub.ts).
  beforeSend: sanearEventoSentry,
  beforeSendTransaction: sanearEventoSentry,
  beforeBreadcrumb: sanearMigaSentry,
});
