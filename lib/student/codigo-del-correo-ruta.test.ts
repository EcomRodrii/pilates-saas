import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// La ruta que comprueba el código del correo (`/api/auth/otp/verificar`) la usan
// la app del estudio, la app Tentare (/app), /reservar y el alta del equipo. Las
// dos primeras pruebas la leen como texto; la última la ejecuta.
const ruta = readFileSync(join(process.cwd(), 'app/api/auth/otp/verificar/route.ts'), 'utf8')
  .replace(/\/\/[^\n]*/g, '');

test('acepta el código de ALTA y el de ENTRAR: tipo `email`, nunca `signup`', () => {
  // Con `signup`, gotrue solo mira el código del correo de alta. Una cuenta que
  // ya existe recibe el de «entrar» (Magic Link, solo código desde #2522), y
  // con `signup` ninguna alumna con cuenta podía entrar con él.
  assert.match(ruta, /verifyOtp\(\{ email, token, type: 'email' \}\)/);
  assert.doesNotMatch(ruta, /type: 'signup'/);
});

test('los intentos que quedan solo salen si el limitador los ha contado de verdad', () => {
  // Sin recuento (fail-open) `remaining` vale el máximo: decir «te quedan 6»
  // sería inventarlo.
  assert.match(ruta, /porOrigen\.resetAt \? \{ intentosRestantes: Math\.min\(porOrigen\.remaining, porEmail\.remaining\) \} : \{\}/);
});

test('el servidor no renueva la sesión que entrega (I-006)', async (t) => {
  // auth-js renueva solo por defecto, y fuera del navegador su temporizador corre
  // siempre: el cliente de la ruta se quedaba en memoria con la MISMA sesión que se
  // lleva el móvil y la iba renovando. A la segunda renovación el testigo del móvil
  // ya no vale y la app pide entrar otra vez, aunque se marcara «Recordar sesión».
  const entorno = {
    NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.prueba',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-de-prueba',
    SUPABASE_SERVICE_ROLE_KEY: 'servicio-de-prueba',
  };
  const antes = Object.fromEntries(Object.keys(entorno).map((k) => [k, process.env[k]]));
  Object.assign(process.env, entorno);
  t.after(() => {
    for (const [k, v] of Object.entries(antes)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  let emitidas = 0;
  let renovaciones = 0;
  const sesionNueva = () => {
    emitidas++;
    return Response.json({
      access_token: `acceso-${emitidas}`, refresh_token: `testigo-${emitidas}`,
      token_type: 'bearer', expires_in: 3600, user: { id: 'u1', email: 'alumna@prueba.test' },
    });
  };
  t.mock.method(globalThis, 'fetch', async (entrada: string | URL | Request) => {
    const url = new URL(entrada instanceof Request ? entrada.url : entrada);
    switch (url.pathname) {
      case '/auth/v1/verify': return sesionNueva();
      case '/auth/v1/token': renovaciones++; return sesionNueva();
      case '/rest/v1/rpc/rate_limit_hit':
        return Response.json([{ allowed: true, remaining: 5, reset_at: new Date(Date.now() + 900_000).toISOString() }]);
      case '/rest/v1/rate_limits': return new Response(null, { status: 204 });
      // Sin cuenta sin confirmar para este correo: no hay contraseña que tocar.
      case '/rest/v1/rpc/plataforma_uid_por_email': return Response.json(null);
      default: throw new Error(`Petición inesperada: ${url}`);
    }
  });

  const { POST } = await import('../../app/api/auth/otp/verificar/route.ts');
  const { NextRequest } = await import('next/server');
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: Date.now() });

  const res = await POST(new NextRequest('http://tentare.prueba/api/auth/otp/verificar', {
    method: 'POST', body: JSON.stringify({ email: 'alumna@prueba.test', token: '123456' }),
  }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, session: { access_token: 'acceso-1', refresh_token: 'testigo-1' } });

  // 140 minutos con el servidor en marcha y la app cerrada, al paso de auth-js (30 s).
  for (let i = 0; i < 280; i++) {
    t.mock.timers.tick(30_000);
    for (let j = 0; j < 5; j++) await new Promise((listo) => setImmediate(listo));
  }
  assert.equal(renovaciones, 0);
});
