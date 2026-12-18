// Servidor de datos ficticios para probar la app de la alumna fuera de Playwright (iPhone o simulador).
// Reutiliza los mocks de los e2e (`montarReferencia`); el aislamiento está en `proxy.ts` y se explica en LEEME.md.
//
// Por defecto escucha SOLO en 127.0.0.1. Para abrirlo desde un iPhone hay que pedirlo explícitamente:
//   PROXY_LAN=1 PROXY_DISPOSITIVO=<IP del iPhone>   (sin la IP, no arranca)
import { montarReferencia } from '../referencia-datos';
import { crearPaginaFalsa, crearProxy } from './proxy';

const PUERTO = Number(process.env.PROXY_PORT || 3200);
const DESTINO = Number(process.env.NEXT_PORT || 3111);
const LAN = process.env.PROXY_LAN === '1';
const DISPOSITIVO = (process.env.PROXY_DISPOSITIVO || '').trim();

if (LAN && !/^\d{1,3}(\.\d{1,3}){3}$/.test(DISPOSITIVO)) {
  console.error('PROXY_LAN=1 exige PROXY_DISPOSITIVO=<IPv4 del iPhone autorizado>. No se arranca.');
  process.exit(1);
}

const { pagina, estado } = crearPaginaFalsa();
await montarReferencia(pagina as never, { relojMadrid: true });

const servidor = crearProxy({ destinoPuerto: DESTINO, estado, permitidos: LAN ? [DISPOSITIVO, '127.0.0.1', '::1'] : null });
const host = LAN ? '0.0.0.0' : '127.0.0.1';
servidor.listen(PUERTO, host, () => {
  console.log(`proxy ficticio en ${host}:${PUERTO} → next dev 127.0.0.1:${DESTINO} (${estado.rutas.length} mocks)`);
  console.log(LAN ? `MODO LAN: solo acepta ${DISPOSITIVO} y este Mac.` : 'Solo local (127.0.0.1). Sin PROXY_LAN no es accesible desde la red.');
});
