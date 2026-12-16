'use client';

import { useEffect, useState } from 'react';
import { portalAuthHeader } from '@/lib/student/api-publica';
import type { EstudioDescubrir } from '@/lib/descubrir/modelo';

/** Los estudios que ha guardado (seguir) y que se pueden enseñar en la app. Lo que falle deja la lista vacía. */
export function useGuardados(): EstudioDescubrir[] {
  const [guardados, setGuardados] = useState<EstudioDescubrir[]>([]);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        const r = await fetch('/api/app/seguir', { headers: await portalAuthHeader(), cache: 'no-store' });
        const slugs = r.ok ? ((await r.json()) as { slugs?: string[] }).slugs ?? [] : [];
        if (!slugs.length) return;
        const d = await fetch('/api/public/app/descubrir');
        const todos = d.ok ? ((await d.json()) as { estudios?: EstudioDescubrir[] }).estudios ?? [] : [];
        if (vivo) setGuardados(todos.filter((e) => slugs.includes(e.slug)));
      } catch { /* sin guardados */ }
    })();
    return () => { vivo = false; };
  }, []);
  return guardados;
}
