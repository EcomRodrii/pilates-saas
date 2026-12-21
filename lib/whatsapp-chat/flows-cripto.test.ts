import { test } from 'node:test';
import assert from 'node:assert/strict';
import { constants, createCipheriv, createDecipheriv, generateKeyPairSync, publicEncrypt, randomBytes } from 'node:crypto';
import { cifrarRespuestaFlow, descifrarPeticionFlow } from './flows-cripto.ts';
import { crearFlowToken, leerFlowToken } from './flows-token.ts';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;

/** Lo que haría Meta: cifra la petición con la clave pública. */
function peticionDeMeta(cuerpo: unknown) {
  const aes = randomBytes(16);
  const iv = randomBytes(16);
  const c = createCipheriv('aes-128-gcm', aes, iv);
  const datos = Buffer.concat([c.update(JSON.stringify(cuerpo), 'utf8'), c.final(), c.getAuthTag()]);
  return {
    aes, iv,
    peticion: {
      encrypted_flow_data: datos.toString('base64'),
      encrypted_aes_key: publicEncrypt({ key: publicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, aes).toString('base64'),
      initial_vector: iv.toString('base64'),
    },
  };
}

test('ida y vuelta: se descifra lo de Meta y la respuesta se descifra con el vector invertido', () => {
  const { aes, iv, peticion } = peticionDeMeta({ action: 'ping', version: '3.0' });
  const d = descifrarPeticionFlow(peticion, pem);
  assert.deepEqual(d.cuerpo, { action: 'ping', version: '3.0' });
  const texto = cifrarRespuestaFlow({ data: { status: 'active' } }, d.claveAes, d.vector);
  // Meta descifra con la misma clave y el vector invertido.
  const buf = Buffer.from(texto, 'base64');
  const dec = createDecipheriv('aes-128-gcm', aes, Buffer.from(iv.map((b) => ~b & 0xff)));
  dec.setAuthTag(buf.subarray(buf.length - 16));
  const claro = Buffer.concat([dec.update(buf.subarray(0, buf.length - 16)), dec.final()]).toString('utf8');
  assert.deepEqual(JSON.parse(claro), { data: { status: 'active' } });
});

test('con otra clave privada, un cuerpo manipulado o basura: lanza (el endpoint contesta 421)', () => {
  const { peticion } = peticionDeMeta({ action: 'ping' });
  const otra = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
  assert.throws(() => descifrarPeticionFlow(peticion, otra));
  const roto = { ...peticion, encrypted_flow_data: Buffer.from(Buffer.from(peticion.encrypted_flow_data, 'base64').map((b, i) => (i === 0 ? b ^ 1 : b))).toString('base64') };
  assert.throws(() => descifrarPeticionFlow(roto, pem));
  assert.throws(() => descifrarPeticionFlow({ encrypted_flow_data: 'x', encrypted_aes_key: 'y', initial_vector: 'z' }, pem));
  assert.throws(() => descifrarPeticionFlow({} as never, pem));
});

test('flow_token: válido, caducado, manipulado, de otro secreto o basura', () => {
  const t = crearFlowToken('secreto-a', { studioId: 's1', contactoRef: 'tel:+34600000001', expiraMs: 2_000 });
  assert.deepEqual(leerFlowToken('secreto-a', t, 1_000), { studioId: 's1', contactoRef: 'tel:+34600000001', expiraMs: 2_000 });
  assert.equal(leerFlowToken('secreto-a', t, 2_000), null, 'caducado');
  assert.equal(leerFlowToken('secreto-b', t, 1_000), null, 'otro secreto');
  const [p, f] = t.split('.');
  const otro = Buffer.from(JSON.stringify(['s2', 'tel:+34600000001', 2_000])).toString('base64url');
  assert.equal(leerFlowToken('secreto-a', `${otro}.${f}`, 1_000), null, 'payload cambiado');
  assert.equal(leerFlowToken('secreto-a', `${p}.${f}x`, 1_000), null);
  for (const basura of [undefined, 42, '', 'a.b.c', 'x'.repeat(700)]) assert.equal(leerFlowToken('secreto-a', basura, 1_000), null);
  assert.equal(leerFlowToken('', t, 1_000), null, 'sin secreto no se acepta nada');
});
