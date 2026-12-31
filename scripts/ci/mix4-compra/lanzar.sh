#!/usr/bin/env bash
# Arranca la app ya montada, aislada de internet, y hace el recorrido de compra.mjs en el motor del iPhone. Si falla, lo
# repite en Chrome (otro estudio, datos nuevos) para saber en la misma pasada si el fallo es de WebKit o de la app; el
# resultado sigue siendo rojo. Con STRIPE_TEST_SECRETA y STRIPE_TEST_CUENTA, el cobro va a Stripe TEST en vez de simularse.
set -euo pipefail
[ "${CI:-}" = true ] || { echo 'Solo en CI'; exit 1; }
AQUI=scripts/ci/mix4-compra
mkdir -p mix4-evidencia

export NEXT_PUBLIC_SUPABASE_URL="$SUPABASE_LOCAL_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$SUPABASE_LOCAL_ANON_KEY" SUPABASE_SERVICE_ROLE_KEY="$SUPABASE_LOCAL_SERVICE_ROLE_KEY"
export STRIPE_CONNECT_WEBHOOK_SECRET="whsec_$(openssl rand -hex 24)" STRIPE_WEBHOOK_SECRET="whsec_$(openssl rand -hex 24)"
export STRIPE_PLATFORM_ACCOUNT_ID=acct_plataformaficticia
export BUZON_PUERTO=4010 CORTADO="$PWD/mix4-evidencia/red-cortada.txt"
# No es una clave: hace falta algo para que la app intente mandar el correo, que acaba en el buzón de esta máquina.
export RESEND_API_KEY=re_ficticia_sin_red RESEND_BASE_URL="http://localhost:$BUZON_PUERTO"
# Con base de datos de verdad, el servidor no puede sembrar estudios de mentira.
unset E2E_TEST

# El registro del servidor solo se guarda como evidencia cuando no hay ninguna clave de por medio.
REGISTRO=mix4-evidencia/servidor.log
if [ -n "${STRIPE_TEST_SECRETA:-}" ]; then
  case "$STRIPE_TEST_SECRETA" in sk_test_* | rk_test_*) ;; *) echo 'La clave no es de prueba'; exit 1 ;; esac
  export STRIPE_SECRET_KEY="$STRIPE_TEST_SECRETA"
  REGISTRO="$RUNNER_TEMP/servidor.log"
else
  export STRIPE_SECRET_KEY=sk_test_simulada_sin_red SIMULADOR_PUERTO=$BUZON_PUERTO
fi

SIMULADOR_PUERTO=$BUZON_PUERTO node $AQUI/simulador.mjs > mix4-evidencia/simulador.log 2>&1 &
NODE_OPTIONS="--import file://$PWD/$AQUI/servidor-aislado.mjs" npm run start > "$REGISTRO" 2>&1 &
for _ in $(seq 60); do curl -s -o /dev/null "$NEXT_PUBLIC_APP_URL" && break; sleep 1; done

node $AQUI/compra.mjs webkit 2>&1 | tee mix4-evidencia/resultado-webkit.txt && exit 0
[ -n "${STRIPE_TEST_SECRETA:-}" ] || node $AQUI/compra.mjs chrome 2>&1 | tee mix4-evidencia/resultado-chrome.txt || true
exit 1
