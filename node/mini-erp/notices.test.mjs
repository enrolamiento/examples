// Los avisos y la descarga: a qué host se mandan las credenciales, cómo se baja el respaldo y qué
// hace el receptor con cada aviso. La API y el almacenamiento son un servidor falso en 127.0.0.1;
// al final, el Mini ERP de verdad recibe un aviso del CLI del paquete y descarga el respaldo de ejemplo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { unzipSync, zipSync } from 'fflate';
import { webhooks } from 'enrolamiento';
import { leerConfig } from './config.mjs';
import { abrirAlmacen } from './store.mjs';
import { importarRespaldo, TOPE_DE_BYTES, TOPE_DE_BYTES_EN_DISCO } from './import.mjs';
import { crearReceptor, descargarRespaldo, ErrorDeDescarga, hostPermitido, leerCuerpo, TOPE_DEL_AVISO } from './notices.mjs';

const RUT = '11111111-1';
const EJEMPLO = await readFile(new URL('../node_modules/enrolamiento/assets/respaldo-de-ejemplo.zip', import.meta.url));
const RESUMEN_DEL_EJEMPLO = {
  empresa: { rut: RUT, razon_social: 'Ferretería El Faro SpA' },
  productos: 12,
  clientes: 5,
  proveedores: 4,
  ventas: 20,
  compras: 10,
};
const CREDENCIALES = { usuario: RUT, apikey: 'apikey-de-prueba' };
const BASIC = `Basic ${Buffer.from(`${RUT}:apikey-de-prueba`).toString('base64')}`;
const SECRETO = 'secreto-de-prueba-certificacion';
const SECRETO_RESPALDO = 'secreto-de-prueba-respaldo';
const ID_DEL_RESPALDO = '3f9c2a7e5b1d4c08a6e2f0b9d7c41e53';

const escuchar = (servidor) => new Promise((listo) => servidor.listen(0, '127.0.0.1', () => listo(servidor.address().port)));

// La API y el almacenamiento, en un solo servidor. Anota cada pedido (ruta y si trajo Authorization).
// `como` cambia lo que responde: { api: 'redirige' | 'falla', archivo: 'redirige' | 'falla' | 'sin-largo' | 'largo-sobre-el-tope',
// urlFirmada: texto, contenido: bytes }.
async function apiFalsa(t, como = {}) {
  const pedidos = [];
  const contenido = como.contenido ?? EJEMPLO;
  const colgados = [];
  const servidor = createServer((pedido, respuesta) => {
    colgados.push(respuesta);
    const url = new URL(pedido.url, 'http://127.0.0.1');
    pedidos.push({ ruta: pedido.url, autorizacion: pedido.headers.authorization });
    if (url.pathname === `/v1/respaldos/${ID_DEL_RESPALDO}/descargar`) {
      if (como.api === 'redirige') return respuesta.writeHead(302, { Location: `${origen}/firmada/abc` }).end();
      if (como.api === 'falla') return respuesta.writeHead(500).end();
      if (como.api === 'con-codigo') return respuesta.writeHead(403, { 'X-Codigo-Error': 'FUNCION_NO_CONTRATADA' }).end('FUNCION_NO_CONTRATADA:La función no está contratada.');
      // Las cabeceras llegan y el cuerpo no termina nunca.
      if (como.api === 'cuelga') return respuesta.writeHead(200, { 'Content-Type': 'application/json' }).write('{"url":');
      return respuesta
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ url: como.urlFirmada ?? `${origen}/firmada/abc`, vence: '2026-11-28T16:04:05-03:00' }));
    }
    if (url.pathname === '/firmada/abc') {
      if (pedido.headers.authorization !== undefined) return respuesta.writeHead(400).end();
      if (como.archivo === 'redirige') return respuesta.writeHead(302, { Location: `${origen}/otra` }).end();
      if (como.archivo === 'falla') return respuesta.writeHead(500).end();
      // Dice pesar más que el tope, manda unos bytes y no termina nunca: leerlo sería quedarse esperando.
      if (como.archivo === 'largo-sobre-el-tope') {
        respuesta.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': String(TOPE_DE_BYTES + 1) });
        return respuesta.write(contenido.subarray(0, 10));
      }
      // Un Content-Length dado tal cual, con el contenido entero detrás.
      if (como.archivo === 'largo-dado') {
        respuesta.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': como.largo });
        return respuesta.end(contenido);
      }
      if (como.archivo === 'sin-largo') {
        respuesta.writeHead(200, { 'Content-Type': 'application/zip' });
        respuesta.write(contenido.subarray(0, 10));
        return respuesta.end(contenido.subarray(10));
      }
      return respuesta.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': String(contenido.length) }).end(contenido);
    }
    respuesta.writeHead(404).end();
  });
  const origen = `http://127.0.0.1:${await escuchar(servidor)}`;
  t.after(() => {
    for (const respuesta of colgados) respuesta.destroy();
    return new Promise((listo) => servidor.close(listo));
  });
  return { origen, pedidos, urlDelRespaldo: `${origen}/v1/respaldos/${ID_DEL_RESPALDO}/descargar` };
}

const PRUEBA = { modo: 'prueba', urlBase: 'https://api.enrolamiento.cl' };
const REAL = { modo: 'real', urlBase: 'https://api.enrolamiento.cl' };

test('en modo real las credenciales van solo al host de la API configurada, y por https', () => {
  assert.equal(hostPermitido('https://api.enrolamiento.cl/v1/respaldos/x/descargar', REAL), true);
  for (const url of [
    'http://api.enrolamiento.cl/v1/respaldos/x/descargar',
    'https://api.enrolamiento.cl:8443/v1/respaldos/x/descargar',
    'https://otra.enrolamiento.cl/v1/respaldos/x/descargar',
    'https://api.enrolamiento.cl.evil.test/v1/respaldos/x/descargar',
    'https://usuario:clave@api.enrolamiento.cl/v1/respaldos/x/descargar',
    'http://127.0.0.1:4000/v1/respaldos/x/descargar',
    'http://localhost:4000/v1/respaldos/x/descargar',
  ]) {
    assert.equal(hostPermitido(url, REAL), false, url);
  }
});

test('en modo prueba, además, http a 127.0.0.1 y a localhost en cualquier puerto; nunca un host que solo se les parece', () => {
  for (const url of ['https://api.enrolamiento.cl/v1/x', 'http://127.0.0.1/v1/x', 'http://127.0.0.1:4000/v1/x', 'http://localhost:65000/v1/x']) {
    assert.equal(hostPermitido(url, PRUEBA), true, url);
  }
  for (const url of [
    'http://127.0.0.1.evil.test/v1/x',
    'http://localhost@evil.test/v1/x',
    'http://localhost.evil.test/v1/x',
    'http://evil.test/?http://127.0.0.1',
    'ftp://127.0.0.1/v1/x',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'no es una url',
    '',
    null,
    undefined,
    42,
  ]) {
    assert.equal(hostPermitido(url, PRUEBA), false, String(url));
  }
});

test('la descarga pide la URL firmada con ?formato=json y Authorization, y baja el archivo sin Authorization', async (t) => {
  const api = await apiFalsa(t);
  const bytes = await descargarRespaldo(api.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: EJEMPLO.length, config: PRUEBA });
  assert.ok(Buffer.from(bytes).equals(EJEMPLO));
  assert.equal(api.pedidos.length, 2);
  assert.equal(api.pedidos[0].ruta, `/v1/respaldos/${ID_DEL_RESPALDO}/descargar?formato=json`);
  assert.equal(api.pedidos[0].autorizacion, BASIC);
  assert.equal(api.pedidos[1].ruta, '/firmada/abc');
  assert.equal(api.pedidos[1].autorizacion, undefined);
});

test('la descarga no sigue redirecciones, ni de la API ni del almacenamiento', async (t) => {
  const deLaApi = await apiFalsa(t, { api: 'redirige' });
  await assert.rejects(
    descargarRespaldo(deLaApi.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: EJEMPLO.length, config: PRUEBA }),
    ErrorDeDescarga,
  );
  assert.equal(deLaApi.pedidos.length, 1);

  const delArchivo = await apiFalsa(t, { archivo: 'redirige' });
  await assert.rejects(
    descargarRespaldo(delArchivo.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: EJEMPLO.length, config: PRUEBA }),
    ErrorDeDescarga,
  );
  assert.deepEqual(
    delArchivo.pedidos.map((pedido) => pedido.ruta),
    [`/v1/respaldos/${ID_DEL_RESPALDO}/descargar?formato=json`, '/firmada/abc'],
  );
});

test('la descarga rechaza un archivo de otro tamaño que el del aviso, con o sin Content-Length', async (t) => {
  const conLargo = await apiFalsa(t);
  await assert.rejects(
    descargarRespaldo(conLargo.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: EJEMPLO.length - 1, config: PRUEBA }),
    (error) => error instanceof ErrorDeDescarga && /bytes/.test(error.message),
  );
  const sinLargo = await apiFalsa(t, { archivo: 'sin-largo' });
  await assert.rejects(
    descargarRespaldo(sinLargo.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: EJEMPLO.length - 1, config: PRUEBA }),
    ErrorDeDescarga,
  );
  await assert.rejects(
    descargarRespaldo(sinLargo.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: EJEMPLO.length + 1, config: PRUEBA }),
    ErrorDeDescarga,
  );
});

// `bytes` es «entero o null» en la guía. Sin él, el tamaño lo dice el Content-Length del archivo, con el mismo
// tope; sin Content-Length, se lee hasta el tope y ni un byte más.
test('bytes null y Content-Length: se baja el archivo entero, del tamaño que dice su Content-Length', async (t) => {
  const api = await apiFalsa(t);
  const bytes = await descargarRespaldo(api.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: null, config: PRUEBA });
  assert.ok(Buffer.from(bytes).equals(EJEMPLO));
  assert.equal(api.pedidos.length, 2);
});

test('bytes null sin Content-Length: lee con tope y rechaza si lo pasa', async (t) => {
  const dentro = await apiFalsa(t, { archivo: 'sin-largo' });
  const bytes = await descargarRespaldo(dentro.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: null, config: PRUEBA });
  assert.ok(Buffer.from(bytes).equals(EJEMPLO));

  const fuera = await apiFalsa(t, { archivo: 'sin-largo', contenido: Buffer.alloc(TOPE_DE_BYTES + 1) });
  await assert.rejects(
    descargarRespaldo(fuera.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: null, config: PRUEBA }),
    (error) => error instanceof ErrorDeDescarga && error.message === `El respaldo pasa el tope de ${TOPE_DE_BYTES} bytes.`,
  );

  const vacio = await apiFalsa(t, { archivo: 'sin-largo', contenido: Buffer.alloc(0) });
  await assert.rejects(
    descargarRespaldo(vacio.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: null, config: PRUEBA }),
    (error) => error instanceof ErrorDeDescarga && /vacío/.test(error.message),
  );
});

test('bytes null con Content-Length sobre el tope: rechaza sin leer el cuerpo', async (t) => {
  // El cuerpo no termina nunca: si se leyera, la descarga terminaría por la espera, con otro mensaje.
  const api = await apiFalsa(t, { archivo: 'largo-sobre-el-tope' });
  await assert.rejects(
    descargarRespaldo(api.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: null, config: PRUEBA, esperas: { archivo: 2000 } }),
    (error) => error instanceof ErrorDeDescarga && error.message === `El respaldo pesa ${TOPE_DE_BYTES + 1} bytes: este ejemplo importa hasta ${TOPE_DE_BYTES}.`,
  );
});

test('bytes null con Content-Length 0: archivo vacío; con uno malformado: falla sin importar nada', async (t) => {
  const vacio = await apiFalsa(t, { archivo: 'largo-dado', largo: '0', contenido: Buffer.alloc(0) });
  await assert.rejects(
    descargarRespaldo(vacio.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: null, config: PRUEBA }),
    (error) => error instanceof ErrorDeDescarga && error.message === 'El archivo del respaldo llegó vacío.',
  );
  // fetch no entrega una respuesta con un Content-Length que no es un número: falla como un corte de la conexión.
  const malformado = await apiFalsa(t, { archivo: 'largo-dado', largo: 'doce' });
  await assert.rejects(
    descargarRespaldo(malformado.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: null, config: PRUEBA }),
    (error) => error instanceof ErrorDeDescarga && !error.message.includes('/firmada/'),
  );
});

test('con bytes presente y otro tamaño: rechaza como hoy', async (t) => {
  const api = await apiFalsa(t, { contenido: Buffer.concat([EJEMPLO, Buffer.alloc(1)]) });
  await assert.rejects(
    descargarRespaldo(api.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: EJEMPLO.length, config: PRUEBA }),
    (error) => error instanceof ErrorDeDescarga && error.message === `El archivo pesa ${EJEMPLO.length + 1} bytes y el aviso dice ${EJEMPLO.length}.`,
  );
  const sinLargo = await apiFalsa(t, { archivo: 'sin-largo', contenido: Buffer.concat([EJEMPLO, Buffer.alloc(1)]) });
  await assert.rejects(
    descargarRespaldo(sinLargo.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: EJEMPLO.length, config: PRUEBA }),
    (error) => error instanceof ErrorDeDescarga && error.message === `El archivo pesa más de los ${EJEMPLO.length} bytes que dice el aviso.`,
  );
  // Un bytes que no es entero ni null sigue siendo un aviso sin tamaño.
  for (const bytesEsperados of [undefined, 0, -1, 1.5, '221994']) {
    await assert.rejects(
      descargarRespaldo(api.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados, config: PRUEBA }),
      (error) => error instanceof ErrorDeDescarga && error.message === 'El aviso no trae el tamaño del respaldo (bytes).',
      String(bytesEsperados),
    );
  }
});

test('un error de la API trae su X-Codigo-Error en el mensaje', async (t) => {
  const api = await apiFalsa(t, { api: 'con-codigo' });
  await assert.rejects(
    descargarRespaldo(api.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: EJEMPLO.length, config: PRUEBA }),
    (error) => error instanceof ErrorDeDescarga && /403/.test(error.message) && /FUNCION_NO_CONTRATADA/.test(error.message) && !/no está contratada/.test(error.message),
  );
});

test('una espera agotada mientras llega la respuesta de la API se cuenta como espera agotada', async (t) => {
  const api = await apiFalsa(t, { api: 'cuelga' });
  await assert.rejects(
    descargarRespaldo(api.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: EJEMPLO.length, config: PRUEBA, esperas: { api: 300 } }),
    (error) => error instanceof ErrorDeDescarga && /Se agotó la espera al pedir la URL del respaldo/.test(error.message),
  );
});

test('una url de un host no permitido se rechaza sin haber mandado las credenciales', async (t) => {
  const api = await apiFalsa(t);
  // En modo real, 127.0.0.1 no es la API configurada.
  await assert.rejects(
    descargarRespaldo(api.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: EJEMPLO.length, config: REAL }),
    ErrorDeDescarga,
  );
  assert.equal(api.pedidos.length, 0);
});

test('una URL firmada que no es https (ni local en modo prueba) no se pide, y el mensaje no la muestra', async (t) => {
  const api = await apiFalsa(t, { urlFirmada: 'ftp://127.0.0.1/firmada/abc?firma=secreta' });
  await assert.rejects(
    descargarRespaldo(api.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: EJEMPLO.length, config: PRUEBA }),
    (error) => error instanceof ErrorDeDescarga && !error.message.includes('firma=secreta'),
  );
  assert.equal(api.pedidos.length, 1);
});

test('sin credenciales, o con un tamaño que pasa el tope, la descarga falla sin pedir nada', async (t) => {
  const api = await apiFalsa(t);
  await assert.rejects(
    descargarRespaldo(api.urlDelRespaldo, { credenciales: { usuario: '', apikey: '' }, bytesEsperados: EJEMPLO.length, config: PRUEBA }),
    (error) => error instanceof ErrorDeDescarga && /ENROLAMIENTO_APIKEY/.test(error.message),
  );
  await assert.rejects(
    descargarRespaldo(api.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: 600_000_000, config: PRUEBA }),
    ErrorDeDescarga,
  );
  assert.equal(api.pedidos.length, 0);
});

test('el cuerpo del aviso se lee como Buffer, con tope de 1 MB', async () => {
  const cuerpo = await leerCuerpo(Readable.from([Buffer.from('{"a":'), Buffer.from('1}')]));
  assert.ok(Buffer.isBuffer(cuerpo));
  assert.equal(String(cuerpo), '{"a":1}');
  assert.equal(TOPE_DEL_AVISO, 1024 * 1024);
  assert.equal(await leerCuerpo(Readable.from([Buffer.alloc(TOPE_DEL_AVISO), Buffer.alloc(1)])), null);
  assert.equal((await leerCuerpo(Readable.from([Buffer.alloc(TOPE_DEL_AVISO)]))).length, TOPE_DEL_AVISO);
});

// --- El receptor ---

let siguiente = 0;
const nuevoId = () => `0f8fad5b-d9cb-469f-a165-${String(++siguiente).padStart(12, '0')}`;

const respaldoListo = (url, bytes = EJEMPLO.length) => ({
  estado: 'listo',
  codigo: null,
  url,
  documentos: { emitidos: 20, recibidos: 10, faltantes: 0 },
  completo_hasta: '2026-11-27',
  bytes,
  catalogo: 'normalizado',
  disponible_hasta: '2027-02-25',
});
const respaldoSin = (estado, codigo = null) => ({
  estado,
  codigo,
  url: null,
  documentos: { emitidos: null, recibidos: null, faltantes: null },
  completo_hasta: null,
  bytes: null,
  catalogo: null,
  disponible_hasta: null,
});

const certificacion = (respaldo, { rut = RUT, id = nuevoId() } = {}) => ({
  evento: 'certificacion.finalizada',
  id,
  fecha: '2026-11-28T15:04:05-03:00',
  rut,
  resolucion: { numero: 80, fecha: '2026-11-27' },
  respaldo,
});
const respaldoFinalizado = (respaldo, { rut = RUT, id = nuevoId() } = {}) => ({
  evento: 'respaldo.finalizado',
  id,
  fecha: '2026-11-28T15:04:05-03:00',
  rut,
  respaldo,
});

// Un aviso firmado como lo firma Enrolamiento: el cuerpo crudo y las cabeceras, en minúsculas como en req.headers.
// El aviso puede ser un objeto o el texto exacto del cuerpo, como el de la guía.
function firmado(aviso, secreto = SECRETO) {
  const cuerpo = typeof aviso === 'string' ? aviso : JSON.stringify(aviso);
  const { evento, id } = JSON.parse(cuerpo);
  const firma = webhooks.firmar(cuerpo, secreto);
  return [
    Buffer.from(cuerpo),
    {
      'content-type': 'application/json; charset=utf-8',
      'x-enrolamiento-evento': evento,
      'x-enrolamiento-entrega': id,
      'x-enrolamiento-fecha': firma['X-Enrolamiento-Fecha'],
      'x-enrolamiento-firma': firma['X-Enrolamiento-Firma'],
    },
  ];
}

const silencio = { log() {}, error() {} };

async function receptorDePrueba(t, { env = {}, sesion = true } = {}) {
  const carpeta = await mkdtemp(join(tmpdir(), 'mini-erp-avisos-'));
  t.after(() => rm(carpeta, { recursive: true, force: true }));
  const almacen = abrirAlmacen(carpeta);
  if (sesion) almacen.anotar({ fase: 'esperando' });
  const config = leerConfig({ ENROLAMIENTO_WEBHOOK_SECRETO: SECRETO, ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO: SECRETO_RESPALDO, ...env });
  const receptor = crearReceptor({ config, almacen, credenciales: CREDENCIALES, registro: silencio });
  return { almacen, receptor, config };
}

// recibe y espera el trabajo de después, como si el servidor ya hubiera respondido.
async function recibir(receptor, ruta, aviso, secreto) {
  const resultado = receptor.recibir(ruta, ...firmado(aviso, secreto));
  await resultado.despues;
  return resultado;
}

test('una firma mala responde 400 y no cambia nada', async (t) => {
  const api = await apiFalsa(t);
  const { almacen, receptor } = await receptorDePrueba(t);
  const antes = almacen.estado();
  const resultado = receptor.recibir('/webhooks/certificacion', ...firmado(certificacion(respaldoListo(api.urlDelRespaldo)), 'otro-secreto'));
  assert.equal(resultado.status, 400);
  assert.equal(resultado.despues, undefined);
  assert.deepEqual(almacen.estado(), antes);
  assert.equal(api.pedidos.length, 0);

  const [cuerpo, cabeceras] = firmado(certificacion(respaldoListo(api.urlDelRespaldo)));
  cuerpo[cuerpo.length - 2] = 0x20;
  assert.equal(receptor.recibir('/webhooks/certificacion', cuerpo, cabeceras).status, 400);
  assert.equal(receptor.recibir('/webhooks/certificacion', Buffer.from('{}'), {}).status, 400);
  assert.deepEqual(almacen.estado(), antes);
});

test('sin ENROLAMIENTO_WEBHOOK_SECRETO el aviso responde 503 con un cuerpo que nombra la variable, sin tomar otro secreto del entorno', async (t) => {
  const anterior = process.env.ENROLAMIENTO_WEBHOOK_SECRETO;
  // Aunque el proceso tenga la variable, el receptor usa solo lo que leyó config.
  process.env.ENROLAMIENTO_WEBHOOK_SECRETO = SECRETO;
  t.after(() => (anterior === undefined ? delete process.env.ENROLAMIENTO_WEBHOOK_SECRETO : (process.env.ENROLAMIENTO_WEBHOOK_SECRETO = anterior)));
  const { almacen, receptor } = await receptorDePrueba(t, { env: { ENROLAMIENTO_WEBHOOK_SECRETO: '' } });
  const antes = almacen.estado();
  const resultado = receptor.recibir('/webhooks/certificacion', ...firmado(certificacion(null)));
  assert.equal(resultado.status, 503);
  assert.deepEqual(resultado.cuerpo, {
    error: 'SIN_SECRETO',
    mensaje:
      'Falta ENROLAMIENTO_WEBHOOK_SECRETO en el .env: el secreto de firma de su suscripción de prueba (Mi cuenta › Webhooks › De prueba). Con «Simular el aviso» sirve cualquier texto. Defínalo y reinicie el Mini ERP.',
  });
  assert.deepEqual(almacen.estado(), antes);

  // En modo real, el secreto es el de la suscripción del grupo «Reales».
  const real = await receptorDePrueba(t, { env: { ENROLAMIENTO_WEBHOOK_SECRETO: '', MINI_ERP_MODO: 'real', MINI_ERP_RUT: '12345678-5' } });
  const enReal = real.receptor.recibir('/webhooks/certificacion', ...firmado(certificacion(null, { rut: '12345678-5' })));
  assert.equal(enReal.status, 503);
  assert.equal(
    enReal.cuerpo.mensaje,
    'Falta ENROLAMIENTO_WEBHOOK_SECRETO en el .env: el secreto de firma de su suscripción real (Mi cuenta › Webhooks › Reales). Defínalo y reinicie el Mini ERP.',
  );
});

test('certificacion.finalizada con el respaldo listo: 200 enseguida y, al terminar, los datos importados', async (t) => {
  const api = await apiFalsa(t);
  const { almacen, receptor } = await receptorDePrueba(t);
  const resultado = receptor.recibir('/webhooks/certificacion', ...firmado(certificacion(respaldoListo(api.urlDelRespaldo))));
  assert.equal(resultado.status, 200);
  assert.equal(almacen.estado().fase, 'importando');
  assert.ok(resultado.despues instanceof Promise);
  await resultado.despues;
  assert.equal(almacen.estado().fase, 'listo');
  assert.equal(almacen.estado().respaldoId, ID_DEL_RESPALDO);
  assert.deepEqual(almacen.resumen(), RESUMEN_DEL_EJEMPLO);
});

test('con el respaldo en proceso: «El respaldo sigue armándose», y respaldo.finalizado listo por la otra ruta importa', async (t) => {
  const api = await apiFalsa(t);
  const { almacen, receptor } = await receptorDePrueba(t);
  const primero = await recibir(receptor, '/webhooks/certificacion', certificacion(respaldoSin('en_proceso')));
  assert.equal(primero.status, 200);
  assert.equal(almacen.estado().fase, 'esperando');
  assert.match(almacen.estado().detalle, /^El respaldo sigue armándose/);
  assert.equal(api.pedidos.length, 0);

  const segundo = await recibir(receptor, '/webhooks/respaldo', respaldoFinalizado(respaldoListo(api.urlDelRespaldo)), SECRETO_RESPALDO);
  assert.equal(segundo.status, 200);
  assert.equal(almacen.estado().fase, 'listo');
  assert.deepEqual(almacen.resumen(), RESUMEN_DEL_EJEMPLO);
});

test('sin respaldo, fallido o vencido: 200, estado error con el motivo y sin descargar', async (t) => {
  const api = await apiFalsa(t);
  const casos = [
    [certificacion(null), '/webhooks/certificacion', SECRETO, /sin respaldo/],
    [certificacion(respaldoSin('fallido', 'SIN_ACCESO_MIPYME')), '/webhooks/certificacion', SECRETO, /falló.*SIN_ACCESO_MIPYME/],
    [certificacion(respaldoSin('vencido')), '/webhooks/certificacion', SECRETO, /venció/],
    [respaldoFinalizado(respaldoSin('fallido', 'SIN_ACCESO_MIPYME')), '/webhooks/respaldo', SECRETO_RESPALDO, /SIN_ACCESO_MIPYME/],
    [respaldoFinalizado(respaldoSin('vencido')), '/webhooks/respaldo', SECRETO_RESPALDO, /venció/],
  ];
  for (const [aviso, ruta, secreto, motivo] of casos) {
    const { almacen, receptor } = await receptorDePrueba(t);
    const resultado = await recibir(receptor, ruta, aviso, secreto);
    assert.equal(resultado.status, 200);
    assert.equal(almacen.estado().fase, 'error');
    assert.match(almacen.estado().detalle, motivo);
  }
  assert.equal(api.pedidos.length, 0);
});

test('el mismo respaldo por las dos rutas se importa una vez', async (t) => {
  const api = await apiFalsa(t);
  const { almacen, receptor } = await receptorDePrueba(t);
  await recibir(receptor, '/webhooks/certificacion', certificacion(respaldoListo(api.urlDelRespaldo)));
  assert.equal(api.pedidos.length, 2);
  const otra = await recibir(receptor, '/webhooks/respaldo', respaldoFinalizado(respaldoListo(api.urlDelRespaldo)), SECRETO_RESPALDO);
  assert.equal(otra.status, 200);
  assert.equal(api.pedidos.length, 2);
  assert.equal(almacen.estado().fase, 'listo');
});

test('con el respaldo ya importado, un aviso viejo o desordenado no cambia nada, y repetir el mismo respaldo no lo reimporta', async (t) => {
  const api = await apiFalsa(t);
  const { almacen, receptor } = await receptorDePrueba(t);
  await recibir(receptor, '/webhooks/certificacion', certificacion(respaldoListo(api.urlDelRespaldo)));
  const listo = almacen.estado();
  assert.equal(listo.fase, 'listo');
  for (const [ruta, aviso, secreto] of [
    ['/webhooks/certificacion', certificacion(respaldoSin('en_proceso')), SECRETO],
    ['/webhooks/certificacion', certificacion(null), SECRETO],
    ['/webhooks/certificacion', certificacion(respaldoSin('fallido', 'SIN_ACCESO_MIPYME')), SECRETO],
    ['/webhooks/respaldo', respaldoFinalizado(respaldoSin('vencido')), SECRETO_RESPALDO],
    // Una nueva entrega del mismo respaldo, con otro id de aviso.
    ['/webhooks/certificacion', certificacion(respaldoListo(api.urlDelRespaldo)), SECRETO],
  ]) {
    const resultado = await recibir(receptor, ruta, aviso, secreto);
    assert.equal(resultado.status, 200);
    assert.deepEqual(almacen.estado(), listo, JSON.stringify(aviso.respaldo));
  }
  assert.equal(api.pedidos.length, 2);
  assert.deepEqual(almacen.resumen(), RESUMEN_DEL_EJEMPLO);
});

test('mientras se importa, un aviso que no es listo no pisa la importación', async (t) => {
  const api = await apiFalsa(t);
  const { almacen, receptor } = await receptorDePrueba(t);
  const uno = receptor.recibir('/webhooks/certificacion', ...firmado(certificacion(respaldoListo(api.urlDelRespaldo))));
  assert.equal(almacen.estado().fase, 'importando');
  await recibir(receptor, '/webhooks/certificacion', certificacion(respaldoSin('en_proceso')));
  await recibir(receptor, '/webhooks/certificacion', certificacion(null));
  assert.equal(almacen.estado().fase, 'importando');
  await uno.despues;
  assert.equal(almacen.estado().fase, 'listo');
});

test('con el respaldo importado, un respaldo listo distinto sí se importa', async (t) => {
  const api = await apiFalsa(t);
  const { almacen, receptor } = await receptorDePrueba(t);
  await recibir(receptor, '/webhooks/certificacion', certificacion(respaldoListo(api.urlDelRespaldo)));
  almacen.anotar({ fase: 'listo', detalle: 'otro', respaldoId: 'rsp_anterior' });
  await recibir(receptor, '/webhooks/certificacion', certificacion(respaldoListo(api.urlDelRespaldo)));
  assert.equal(api.pedidos.length, 4);
  assert.equal(almacen.estado().respaldoId, ID_DEL_RESPALDO);
});

test('los dos avisos a la vez: el segundo ve que el respaldo ya se está importando', async (t) => {
  const api = await apiFalsa(t);
  const { almacen, receptor } = await receptorDePrueba(t);
  const uno = receptor.recibir('/webhooks/certificacion', ...firmado(certificacion(respaldoListo(api.urlDelRespaldo))));
  const dos = receptor.recibir('/webhooks/respaldo', ...firmado(respaldoFinalizado(respaldoListo(api.urlDelRespaldo)), SECRETO_RESPALDO));
  assert.equal(uno.status, 200);
  assert.equal(dos.status, 200);
  await Promise.all([uno.despues, dos.despues]);
  assert.equal(api.pedidos.length, 2);
  assert.equal(almacen.estado().fase, 'listo');
});

test('una entrega repetida, con el mismo id, no hace nada', async (t) => {
  const { almacen, receptor } = await receptorDePrueba(t);
  const aviso = respaldoFinalizado(respaldoSin('fallido', 'SIN_ACCESO_MIPYME'));
  await recibir(receptor, '/webhooks/respaldo', aviso, SECRETO_RESPALDO);
  assert.equal(almacen.estado().fase, 'error');
  almacen.anotar({ fase: 'esperando' });
  // Un reintento: el mismo cuerpo, con otra fecha y otra firma.
  const repetida = await recibir(receptor, '/webhooks/respaldo', aviso, SECRETO_RESPALDO);
  assert.equal(repetida.status, 200);
  assert.equal(almacen.estado().fase, 'esperando');
});

test('el aviso de otro RUT, o sin una sesión creada, responde 200 y se ignora sin pedir la descarga', async (t) => {
  const api = await apiFalsa(t);
  const otroRut = await receptorDePrueba(t);
  const resultado = await recibir(otroRut.receptor, '/webhooks/certificacion', certificacion(respaldoListo(api.urlDelRespaldo), { rut: '22222222-2' }));
  assert.equal(resultado.status, 200);
  assert.equal(otroRut.almacen.estado().fase, 'esperando');

  const sinSesion = await receptorDePrueba(t, { sesion: false });
  const otro = await recibir(sinSesion.receptor, '/webhooks/certificacion', certificacion(respaldoListo(api.urlDelRespaldo)));
  assert.equal(otro.status, 200);
  assert.equal(sinSesion.almacen.estado().fase, 'vacio');
  assert.equal(api.pedidos.length, 0);
});

test('en modo real la empresa es la de MINI_ERP_RUT: el aviso del RUT de ejemplo se ignora', async (t) => {
  const api = await apiFalsa(t);
  const { almacen, receptor } = await receptorDePrueba(t, { env: { MINI_ERP_MODO: 'real', MINI_ERP_RUT: '22222222-2' } });
  const ejemplo = await recibir(receptor, '/webhooks/certificacion', certificacion(respaldoListo(api.urlDelRespaldo)));
  assert.equal(ejemplo.status, 200);
  assert.equal(almacen.estado().fase, 'esperando');

  // El de MINI_ERP_RUT sí se procesa: llega a la descarga, que en modo real no le manda credenciales a esta máquina.
  await recibir(receptor, '/webhooks/certificacion', certificacion(respaldoListo(api.urlDelRespaldo), { rut: '22222222-2' }));
  assert.equal(almacen.estado().fase, 'error');
  assert.match(almacen.estado().detalle, /no es de la API configurada/);
  assert.equal(api.pedidos.length, 0);
});

test('en modo real sin MINI_ERP_RUT, ningún aviso se procesa', async (t) => {
  const api = await apiFalsa(t);
  const { almacen, receptor } = await receptorDePrueba(t, { env: { MINI_ERP_MODO: 'real' } });
  for (const rut of [RUT, '22222222-2']) {
    assert.equal((await recibir(receptor, '/webhooks/certificacion', certificacion(respaldoListo(api.urlDelRespaldo), { rut }))).status, 200);
  }
  assert.equal(almacen.estado().fase, 'esperando');
  assert.equal(api.pedidos.length, 0);
});

test('un evento desconocido, o el de «Enviar prueba», responde 200 y no cambia nada', async (t) => {
  const { almacen, receptor } = await receptorDePrueba(t);
  const antes = almacen.estado();
  for (const aviso of [
    { evento: 'certificacion.anulada', id: nuevoId(), fecha: '2026-11-28T15:04:05-03:00', rut: RUT },
    { evento: 'prueba', id: nuevoId(), fecha: '2026-11-28T15:04:05-03:00' },
  ]) {
    assert.equal((await recibir(receptor, '/webhooks/certificacion', aviso)).status, 200);
  }
  assert.deepEqual(almacen.estado(), antes);
});

test('/webhooks/respaldo sin ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO responde 404, y una ruta desconocida también', async (t) => {
  const api = await apiFalsa(t);
  const { almacen, receptor } = await receptorDePrueba(t, { env: { ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO: '' } });
  const aviso = respaldoFinalizado(respaldoListo(api.urlDelRespaldo));
  assert.equal(receptor.recibir('/webhooks/respaldo', ...firmado(aviso, SECRETO)).status, 404);
  assert.equal(receptor.recibir('/webhooks/otra', ...firmado(aviso, SECRETO)).status, 404);
  assert.equal(almacen.estado().fase, 'esperando');
  assert.equal(api.pedidos.length, 0);
});

test('sin el secreto de respaldo.finalizado, «sigue armándose» dice qué variable falta para recibirlo', async (t) => {
  const { almacen, receptor } = await receptorDePrueba(t, { env: { ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO: '' } });
  await recibir(receptor, '/webhooks/certificacion', certificacion(respaldoSin('en_proceso')));
  assert.match(almacen.estado().detalle, /ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO/);
});

test('aviso de prueba con bytes null y Content-Length: importa', async (t) => {
  const api = await apiFalsa(t);
  const { almacen, receptor } = await receptorDePrueba(t);
  const resultado = await recibir(receptor, '/webhooks/certificacion', certificacion(respaldoListo(api.urlDelRespaldo, null)));
  assert.equal(resultado.status, 200);
  assert.equal(almacen.estado().fase, 'listo', JSON.stringify(almacen.estado()));
  assert.deepEqual(almacen.resumen(), RESUMEN_DEL_EJEMPLO);
});

test('una descarga que falla deja el estado en error y lo importado antes intacto', async (t) => {
  const api = await apiFalsa(t, { archivo: 'falla' });
  const { almacen, receptor } = await receptorDePrueba(t);
  await importarRespaldo(EJEMPLO, { rut: RUT, bytesEsperados: EJEMPLO.length, almacen });
  almacen.anotar({ fase: 'esperando', respaldoId: null });
  const resultado = await recibir(receptor, '/webhooks/certificacion', certificacion(respaldoListo(api.urlDelRespaldo)));
  assert.equal(resultado.status, 200);
  assert.equal(almacen.estado().fase, 'error');
  assert.match(almacen.estado().detalle, /500/);
  assert.ok(!almacen.estado().detalle.includes('/firmada/'));
  assert.deepEqual(almacen.resumen(), RESUMEN_DEL_EJEMPLO);
});

test('un respaldo que no se pudo importar se puede volver a intentar por la otra ruta', async (t) => {
  const api = await apiFalsa(t, { contenido: Buffer.from('no es un zip') });
  const { almacen, receptor } = await receptorDePrueba(t);
  await recibir(receptor, '/webhooks/certificacion', certificacion(respaldoListo(api.urlDelRespaldo, 12)));
  assert.equal(almacen.estado().fase, 'error');
  assert.match(almacen.estado().detalle, /zip/);
  await recibir(receptor, '/webhooks/respaldo', respaldoFinalizado(respaldoListo(api.urlDelRespaldo, 12)), SECRETO_RESPALDO);
  assert.equal(api.pedidos.length, 4);
});

test('una importación cortada por un reinicio queda en error al arrancar, y el mismo respaldo se puede reintentar', async (t) => {
  const api = await apiFalsa(t);
  const carpeta = await mkdtemp(join(tmpdir(), 'mini-erp-avisos-'));
  t.after(() => rm(carpeta, { recursive: true, force: true }));
  abrirAlmacen(carpeta).anotar({ fase: 'importando', respaldoId: ID_DEL_RESPALDO });
  const almacen = abrirAlmacen(carpeta);
  const config = leerConfig({ ENROLAMIENTO_WEBHOOK_SECRETO: SECRETO });
  const receptor = crearReceptor({ config, almacen, credenciales: CREDENCIALES, registro: silencio });
  assert.equal(almacen.estado().fase, 'error');
  assert.match(almacen.estado().detalle, /cortó/);
  await recibir(receptor, '/webhooks/certificacion', certificacion(respaldoListo(api.urlDelRespaldo)));
  assert.equal(almacen.estado().fase, 'listo');
});

// --- Aviso real de prueba ---

// Un fetch que lleva los orígenes https dados a la API falsa en 127.0.0.1, como si fueran ellos. Anota la
// URL que pidió el código, antes de cambiarla. Se restaura al terminar la prueba.
function httpsSimulado(t, origenes, destino) {
  const original = globalThis.fetch;
  const pedidas = [];
  globalThis.fetch = (url, opciones) => {
    const pedida = new URL(url);
    pedidas.push(pedida.href);
    if (!origenes.includes(pedida.origin)) return Promise.reject(new TypeError('fetch failed'));
    return original(new URL(`${pedida.pathname}${pedida.search}`, destino), opciones);
  };
  t.after(() => (globalThis.fetch = original));
  return pedidas;
}

test('Importa_un_aviso_de_prueba_de_la_plataforma', async (t) => {
  // El aviso de una sesión de prueba: el mismo cuerpo y la misma firma que uno real, con "prueba": true
  // como segunda clave, el RUT sintético de la sesión y respaldo.url en la API real.
  const urlDelRespaldo = `https://api.enrolamiento.cl/v1/respaldos/${ID_DEL_RESPALDO}/descargar`;
  const firmadaHttps = 'https://almacen.enrolamiento.test/firmada/abc?firma=xyz';
  const api = await apiFalsa(t, { urlFirmada: firmadaHttps });
  const pedidas = httpsSimulado(t, ['https://api.enrolamiento.cl', 'https://almacen.enrolamiento.test'], api.origen);
  // Modo prueba, sin ENROLAMIENTO_URL: la API configurada es la de siempre.
  const { almacen, receptor, config } = await receptorDePrueba(t, { env: { ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO: '' } });
  assert.equal(config.modo, 'prueba');
  assert.equal(config.urlBase, 'https://api.enrolamiento.cl');
  const aviso = {
    evento: 'certificacion.finalizada',
    prueba: true,
    id: nuevoId(),
    fecha: '2026-11-28T15:04:05-03:00',
    rut: RUT,
    resolucion: { numero: 80, fecha: '2026-11-27' },
    respaldo: respaldoListo(urlDelRespaldo),
  };
  assert.deepEqual(Object.keys(aviso).slice(0, 2), ['evento', 'prueba']);

  const resultado = receptor.recibir('/webhooks/certificacion', ...firmado(aviso));
  assert.equal(resultado.status, 200);
  await resultado.despues;
  assert.equal(almacen.estado().fase, 'listo', JSON.stringify(almacen.estado()));
  assert.equal(almacen.estado().respaldoId, ID_DEL_RESPALDO);
  assert.deepEqual(almacen.resumen(), RESUMEN_DEL_EJEMPLO);
  // La URL firmada se pidió a la API real con las credenciales, y el archivo, a la URL https sin ellas.
  assert.deepEqual(pedidas, [`${urlDelRespaldo}?formato=json`, firmadaHttps]);
  assert.equal(api.pedidos[0].autorizacion, BASIC);
  assert.equal(api.pedidos[1].autorizacion, undefined);
});

// El ejemplo de «Avisos de prueba» de la guía de webhooks (developers.enrolamiento.cl/docs/webhooks/), copiado
// tal cual: el cuerpo que firma la plataforma para el RUT 11111111-1. Si la guía cambia, se copia de nuevo.
const AVISO_DE_LA_GUIA =
  '{"evento":"certificacion.finalizada","prueba":true,"id":"0f8fad5b-d9cb-469f-a165-70867728950e","fecha":"2026-11-14T15:04:05-03:00","rut":"11111111-1","resolucion":{"numero":80,"fecha":"2026-11-13"},"respaldo":{"estado":"listo","url":"https://api.enrolamiento.cl/v1/respaldos/3f9c2a7e5b1d4c08a6e2f0b9d7c41e53/descargar","documentos":{"emitidos":20,"recibidos":10,"faltantes":0},"completo_hasta":"2026-11-13","bytes":221994,"catalogo":"normalizado","disponible_hasta":"2026-11-21"}}';

test('el aviso de prueba de la plataforma, tal cual lo documenta la guía, se importa de punta a punta', async (t) => {
  // bytes 221994 es el tamaño del .zip de ejemplo de 11111111-1. Si la plataforma no puede leerlo, llega null.
  assert.equal(EJEMPLO.length, 221994);
  const sinBytes = AVISO_DE_LA_GUIA.replace('"bytes":221994', '"bytes":null');
  assert.notEqual(sinBytes, AVISO_DE_LA_GUIA);
  for (const [nombre, cuerpo] of [['con bytes 221994', AVISO_DE_LA_GUIA], ['con bytes null', sinBytes]]) {
    await t.test(nombre, async (t) => {
      const firmadaHttps = 'https://almacen.enrolamiento.test/firmada/abc?firma=xyz';
      const api = await apiFalsa(t, { urlFirmada: firmadaHttps });
      const pedidas = httpsSimulado(t, ['https://api.enrolamiento.cl', 'https://almacen.enrolamiento.test'], api.origen);
      const { almacen, receptor } = await receptorDePrueba(t, { env: { ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO: '' } });
      const resultado = receptor.recibir('/webhooks/certificacion', ...firmado(cuerpo));
      assert.equal(resultado.status, 200);
      await resultado.despues;
      assert.equal(almacen.estado().fase, 'listo', JSON.stringify(almacen.estado()));
      assert.deepEqual(almacen.resumen(), RESUMEN_DEL_EJEMPLO);
      // Lo que el aviso anuncia es lo que se importa: las ventas son los emitidos y las compras, los recibidos.
      const { documentos } = JSON.parse(cuerpo).respaldo;
      assert.equal(almacen.resumen().ventas, documentos.emitidos);
      assert.equal(almacen.resumen().compras, documentos.recibidos);
      assert.deepEqual(pedidas, [`https://api.enrolamiento.cl/v1/respaldos/${ID_DEL_RESPALDO}/descargar?formato=json`, firmadaHttps]);
    });
  }
});

// --- El servidor de verdad ---

async function arrancarErp(t, env) {
  const carpeta = await mkdtemp(join(tmpdir(), 'mini-erp-servidor-'));
  t.after(() => rm(carpeta, { recursive: true, force: true }));
  abrirAlmacen(carpeta).anotar({ fase: 'esperando' });
  const libre = createServer();
  const puerto = await escuchar(libre);
  await new Promise((listo) => libre.close(listo));
  const erp = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: {
      ...process.env,
      PUERTO: String(puerto),
      MINI_ERP_MODO: 'prueba',
      MINI_ERP_DATOS: carpeta,
      ENROLAMIENTO_URL: 'https://api.enrolamiento.cl',
      ENROLAMIENTO_USUARIO: RUT,
      ENROLAMIENTO_APIKEY: 'apikey-de-prueba',
      ENROLAMIENTO_WEBHOOK_SECRETO: '',
      ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO: '',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  t.after(() => erp.kill());
  await new Promise((listo, fallo) => {
    erp.stdout.on('data', (texto) => String(texto).includes('escuchando') && listo());
    erp.once('exit', (codigo) => fallo(new Error(`el Mini ERP salió con ${codigo}`)));
  });
  return { sitio: `http://127.0.0.1:${puerto}`, almacen: abrirAlmacen(carpeta) };
}

test('el servidor sin ENROLAMIENTO_WEBHOOK_SECRETO responde 503 al aviso, dice qué falta y sigue vivo', async (t) => {
  const { sitio } = await arrancarErp(t, {});
  const [cuerpo, cabeceras] = firmado(certificacion(null));
  const respuesta = await fetch(`${sitio}/webhooks/certificacion`, { method: 'POST', headers: cabeceras, body: cuerpo });
  assert.equal(respuesta.status, 503);
  assert.match(await respuesta.text(), /ENROLAMIENTO_WEBHOOK_SECRETO/);
  assert.equal((await fetch(`${sitio}/webhooks/respaldo`, { method: 'POST', headers: cabeceras, body: cuerpo })).status, 404);
  assert.equal((await fetch(`${sitio}/`)).status, 200);
});

test('de punta a punta: el CLI del paquete envía el aviso y el Mini ERP descarga e importa el respaldo de ejemplo', async (t) => {
  const { sitio, almacen } = await arrancarErp(t, { ENROLAMIENTO_WEBHOOK_SECRETO: SECRETO });
  const cli = spawn(
    process.execPath,
    [
      fileURLToPath(new URL('../node_modules/enrolamiento/dist/cli.js', import.meta.url)),
      'webhooks',
      'enviar',
      'certificacion.finalizada',
      '--url',
      `${sitio}/webhooks/certificacion`,
      '--esperar',
      '30',
    ],
    { env: { ...process.env, ENROLAMIENTO_WEBHOOK_SECRETO: SECRETO }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let salida = '';
  cli.stdout.on('data', (texto) => (salida += texto));
  cli.stderr.on('data', (texto) => (salida += texto));
  const codigo = await new Promise((listo) => cli.once('exit', listo));
  assert.equal(codigo, 0, salida);
  // El CLI termina al entregar el archivo; la importación termina un momento después.
  for (let intento = 0; intento < 50 && almacen.estado().fase !== 'listo'; intento++) await new Promise((listo) => setTimeout(listo, 100));
  assert.equal(almacen.estado().fase, 'listo', JSON.stringify(almacen.estado()));
  assert.deepEqual(almacen.resumen(), RESUMEN_DEL_EJEMPLO);
});

test('con otra forma de autenticarse, la descarga manda esas cabeceras a la API y ninguna al archivo', async (t) => {
  const vistos = [];
  const servidor = createServer((pedido, respuesta) => {
    vistos.push({ ruta: pedido.url, propia: pedido.headers['x-mi-credencial'], autorizacion: pedido.headers.authorization });
    if (pedido.url.startsWith('/v1/respaldos/')) return respuesta.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ url: `${origen}/firmada` }));
    respuesta.writeHead(200, { 'Content-Length': String(EJEMPLO.length) }).end(EJEMPLO);
  });
  const origen = `http://127.0.0.1:${await escuchar(servidor)}`;
  t.after(() => new Promise((listo) => servidor.close(listo)));

  const bytes = await descargarRespaldo(`${origen}/v1/respaldos/${ID_DEL_RESPALDO}/descargar`, {
    credenciales: { cabeceras: { 'X-Mi-Credencial': 'abc' } },
    bytesEsperados: EJEMPLO.length,
    config: PRUEBA,
  });
  assert.ok(Buffer.from(bytes).equals(EJEMPLO));
  assert.deepEqual(vistos, [
    { ruta: `/v1/respaldos/${ID_DEL_RESPALDO}/descargar?formato=json`, propia: 'abc', autorizacion: undefined },
    { ruta: '/firmada', propia: undefined, autorizacion: undefined },
  ]);
  // Sin cabeceras no es una credencial.
  await assert.rejects(descargarRespaldo(`${origen}/v1/respaldos/${ID_DEL_RESPALDO}/descargar`, { credenciales: { cabeceras: {} }, bytesEsperados: EJEMPLO.length, config: PRUEBA }), ErrorDeDescarga);
  assert.equal(vistos.length, 2);
});

test('el receptor descarga con quien le digan, y por omisión con descargarRespaldo', async (t) => {
  const carpeta = await mkdtemp(join(tmpdir(), 'mini-erp-avisos-'));
  t.after(() => rm(carpeta, { recursive: true, force: true }));
  const almacen = abrirAlmacen(carpeta);
  almacen.anotar({ fase: 'esperando' });
  const config = leerConfig({ ENROLAMIENTO_WEBHOOK_SECRETO: SECRETO, ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO: SECRETO_RESPALDO });
  const llamadas = [];
  const receptor = crearReceptor({
    config,
    almacen,
    credenciales: CREDENCIALES,
    registro: silencio,
    descargar: async (url, opciones) => {
      llamadas.push({ url, credenciales: opciones.credenciales, bytesEsperados: opciones.bytesEsperados, config: opciones.config });
      return EJEMPLO;
    },
  });
  const url = `https://api.enrolamiento.cl/v1/respaldos/${ID_DEL_RESPALDO}/descargar`;
  await recibir(receptor, '/webhooks/certificacion', certificacion(respaldoListo(url)));
  assert.equal(almacen.estado().fase, 'listo', JSON.stringify(almacen.estado()));
  assert.deepEqual(almacen.resumen(), RESUMEN_DEL_EJEMPLO);
  assert.deepEqual(llamadas, [{ url, credenciales: CREDENCIALES, bytesEsperados: EJEMPLO.length, config }]);
});

// --- Un respaldo grande: al disco y por partes.

test('con destino, la descarga escribe el archivo en el disco y devuelve dónde quedó', async (t) => {
  const api = await apiFalsa(t);
  const carpeta = await mkdtemp(join(tmpdir(), 'mini-erp-descarga-'));
  t.after(() => rm(carpeta, { recursive: true, force: true }));
  const destino = join(carpeta, 'respaldo.zip');
  const descargado = await descargarRespaldo(api.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: EJEMPLO.length, config: PRUEBA, destino });
  assert.deepEqual(descargado, { ruta: destino, bytes: EJEMPLO.length });
  assert.ok((await readFile(destino)).equals(EJEMPLO));
  assert.equal(api.pedidos[1].autorizacion, undefined, 'el archivo se baja sin Authorization, igual que en memoria');
});

test('con destino el tope es el del disco: un tamaño sobre el de memoria se pide, y uno sobre el del disco no', async (t) => {
  const api = await apiFalsa(t);
  const carpeta = await mkdtemp(join(tmpdir(), 'mini-erp-descarga-'));
  t.after(() => rm(carpeta, { recursive: true, force: true }));
  const destino = join(carpeta, 'respaldo.zip');
  // 600 MB anunciados: pasa el tope de memoria y no el del disco. Se pide, y el archivo (el ejemplo) no pesa eso.
  await assert.rejects(
    descargarRespaldo(api.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: 600_000_000, config: PRUEBA, destino }),
    (error) => error instanceof ErrorDeDescarga && /dice 600000000/.test(error.message),
  );
  assert.equal(api.pedidos.length, 2);
  await assert.rejects(
    descargarRespaldo(api.urlDelRespaldo, { credenciales: CREDENCIALES, bytesEsperados: TOPE_DE_BYTES_EN_DISCO + 1, config: PRUEBA, destino }),
    (error) => error instanceof ErrorDeDescarga && /importa hasta/.test(error.message),
  );
  assert.equal(api.pedidos.length, 2, 'sobre el tope del disco no se pide nada');
});

// El ejemplo con PDF de relleno hasta pasar el tope de memoria, sin comprimir.
function respaldoGrande() {
  const entradas = unzipSync(new Uint8Array(EJEMPLO));
  const pdfs = Object.keys(entradas).filter((nombre) => nombre.endsWith('.pdf'));
  const relleno = new Uint8Array(Math.ceil((TOPE_DE_BYTES + 1024 * 1024) / pdfs.length));
  for (const nombre of pdfs) entradas[nombre] = relleno;
  return Buffer.from(zipSync(entradas, { level: 0 }));
}

test('un respaldo más grande que el tope de memoria se baja al disco, se importa por partes y el temporal se borra', async (t) => {
  const carpeta = await mkdtemp(join(tmpdir(), 'mini-erp-avisos-'));
  t.after(() => rm(carpeta, { recursive: true, force: true }));
  const almacen = abrirAlmacen(carpeta);
  almacen.anotar({ fase: 'esperando' });
  const config = leerConfig({ ENROLAMIENTO_WEBHOOK_SECRETO: SECRETO, ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO: SECRETO_RESPALDO });
  const grande = respaldoGrande();
  assert.ok(grande.length > TOPE_DE_BYTES);
  const destinos = [];
  const receptor = crearReceptor({
    config,
    almacen,
    credenciales: CREDENCIALES,
    registro: silencio,
    descargar: async (url, opciones) => {
      destinos.push(opciones.destino);
      if (opciones.destino === undefined) return EJEMPLO;
      await writeFile(opciones.destino, grande);
      return { ruta: opciones.destino, bytes: grande.length };
    },
  });
  const url = `https://api.enrolamiento.cl/v1/respaldos/${ID_DEL_RESPALDO}/descargar`;
  await recibir(receptor, '/webhooks/certificacion', certificacion(respaldoListo(url, grande.length)));
  assert.equal(almacen.estado().fase, 'listo', JSON.stringify(almacen.estado()));
  assert.deepEqual(almacen.resumen(), RESUMEN_DEL_EJEMPLO);
  assert.equal(destinos.length, 1);
  assert.match(destinos[0], /respaldo\.zip$/);
  assert.equal(existsSync(dirname(destinos[0])), false, 'la carpeta temporal de la descarga se borró');
});

test('un respaldo chico sigue en memoria: a quien descarga no se le pide un destino', async (t) => {
  const { almacen, receptor } = await receptorDePrueba(t);
  const api = await apiFalsa(t);
  await recibir(receptor, '/webhooks/certificacion', certificacion(respaldoListo(api.urlDelRespaldo)));
  assert.equal(almacen.estado().fase, 'listo', JSON.stringify(almacen.estado()));
  assert.deepEqual(almacen.resumen(), RESUMEN_DEL_EJEMPLO);
});

test('un respaldo grande que falla al importar deja el error, lo anterior intacto y sin temporal', async (t) => {
  const carpeta = await mkdtemp(join(tmpdir(), 'mini-erp-avisos-'));
  t.after(() => rm(carpeta, { recursive: true, force: true }));
  const almacen = abrirAlmacen(carpeta);
  almacen.anotar({ fase: 'esperando' });
  const config = leerConfig({ ENROLAMIENTO_WEBHOOK_SECRETO: SECRETO, ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO: SECRETO_RESPALDO });
  let destino = null;
  const receptor = crearReceptor({
    config,
    almacen,
    credenciales: CREDENCIALES,
    registro: silencio,
    descargar: async (url, opciones) => {
      destino = opciones.destino;
      const basura = Buffer.alloc(TOPE_DE_BYTES + 10, 1);
      await writeFile(destino, basura);
      return { ruta: destino, bytes: basura.length };
    },
  });
  const url = `https://api.enrolamiento.cl/v1/respaldos/${ID_DEL_RESPALDO}/descargar`;
  await recibir(receptor, '/webhooks/certificacion', certificacion(respaldoListo(url, TOPE_DE_BYTES + 10)));
  assert.equal(almacen.estado().fase, 'error');
  assert.match(almacen.estado().detalle, /no es un \.zip legible/);
  assert.equal(existsSync(dirname(destino)), false);
});
