import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// scripts/ci/reservar-puertos.sh contra un fichero de mentira en vez de /proc.
function correr(previo: string, rango: string) {
  const dir = mkdtempSync(join(tmpdir(), 'puertos-'));
  const fichero = join(dir, 'reservados');
  writeFileSync(fichero, previo);
  // Sin `ss` a propósito: lo que haya abierto en esta máquina no es asunto del test.
  const r = spawnSync('bash', ['-c', 'command() { return 1; }; export -f command; exec bash scripts/ci/reservar-puertos.sh "$0"', rango],
    { env: { ...process.env, RESERVADOS: fichero }, encoding: 'utf8' });
  const queda = readFileSync(fichero, 'utf8').trim();
  rmSync(dir, { recursive: true, force: true });
  return { codigo: r.status, queda, error: r.stderr };
}

test('sin nada reservado, reserva el rango', () => {
  assert.deepEqual(correr('\n', '54320-54329'), { codigo: 0, queda: '54320-54329', error: '' });
});

test('lo que ya estaba reservado se conserva', () => {
  const r = correr('8080,9100-9102\n', '54320-54329');
  assert.equal(r.codigo, 0, r.error);
  assert.equal(r.queda, '8080,9100-9102,54320-54329');
});

test('un rango mal escrito falla y no toca nada', () => {
  const r = correr('8080\n', '54322; true');
  assert.equal(r.codigo, 2);
  assert.equal(r.queda, '8080');
});

test('el job de RLS reserva todos los puertos de config.toml, y antes de arrancar Supabase', () => {
  const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
  const rls = ci.slice(ci.indexOf('  calidad-rls:'), ci.indexOf('\n  build:'));
  const paso = rls.match(/reservar-puertos\.sh (\d+)-(\d+)/);
  assert.ok(paso, 'falta el paso que reserva los puertos');
  assert.ok(rls.indexOf(paso[0]) < rls.indexOf('run: supabase start'));
  const toml = readFileSync('supabase/config.toml', 'utf8');
  // Solo los que caen en el rango de las conexiones salientes de Linux.
  const puertos = [...toml.matchAll(/^\s*(?:\w+_)?port\s*=\s*(\d+)/gm)].map((m) => Number(m[1])).filter((p) => p >= 32768 && p <= 60999);
  assert.ok(puertos.includes(54322));
  assert.deepEqual(puertos.filter((p) => p < Number(paso[1]) || p > Number(paso[2])), []);
});

// La causa y el remedio contra un kernel de verdad, en una red aislada (`unshare -n`): no toca la del runner.
// El rango de salida se deja en solo 54322-54323 para que la colisión no dependa de la suerte.
const EN_RED_AISLADA = `
import errno, socket, struct, subprocess
def escribir(ruta, valor): open('/proc/sys/net/ipv4/' + ruta, 'w').write(valor)
subprocess.check_call(['ip', 'link', 'set', 'lo', 'up'])
escribir('ip_local_reserved_ports', '8080')
escribir('ip_local_port_range', '54322 54323')
servidor = socket.create_server(('127.0.0.1', 20000), backlog=8)
def salir():
    c = socket.socket()
    c.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack('ii', 1, 0))
    c.connect(('127.0.0.1', 20000))
    return c
def escuchar():
    s = socket.socket()
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        s.bind(('0.0.0.0', 54322)); s.listen(); return 'ok'
    except OSError as e: return errno.errorcode[e.errno]
    finally: s.close()
salientes = [salir(), salir()]
print('sin reservar:', sorted(c.getsockname()[1] for c in salientes), escuchar())
for c in salientes: c.close()
subprocess.check_call(['bash', 'scripts/ci/reservar-puertos.sh', '54320-54329'], stdout=subprocess.DEVNULL)
try: print('reservado:', salir().getsockname()[1], escuchar())
except OSError as e: print('reservado:', errno.errorcode[e.errno], escuchar())
print('quedan:', open('/proc/sys/net/ipv4/ip_local_reserved_ports').read().strip())
`;

test('una conexión saliente se queda el 54322 y, con la reserva, ya no', { skip: process.platform !== 'linux' || !process.env.CI ? 'solo en el Linux del CI' : false }, () => {
  const r = spawnSync('sudo', ['-n', 'unshare', '-n', 'python3', '-c', EN_RED_AISLADA], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split('\n'), [
    'sin reservar: [54322, 54323] EADDRINUSE',
    'reservado: EADDRNOTAVAIL ok',
    'quedan: 8080,54320-54329',
  ]);
});
