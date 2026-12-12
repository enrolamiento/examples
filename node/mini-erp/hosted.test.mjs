// Arranca el Mini ERP alojado contra una API falsa en esta máquina y comprueba que dos clientes nunca se
// cruzan, que sin sesión no se ve nada y que el código de la integración es el de siempre.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer, request } from 'node:http';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { webhooks } from 'enrolamiento';
import { descargarRespaldo } from './notices.mjs';

const WIDGET = 'https://widget.enrolamiento.cl';
const texto43 = (letra) => letra.repeat(43);
// Dos clientes de la prueba: su pase, su llave, el id de sus avisos y su secreto.
const A = { pase: `pase_${texto43('a')}`, llave: `trial_${texto43('A')}`, id: 'a'.repeat(32), secreto: 'secreto-de-avisos-de-A', rut: '11111111-1' };
const B = { pase: `pase_${texto43('b')}`, llave: `trial_${texto43('B')}`, id: 'b'.repeat(32), secreto: 'secreto-de-avisos-de-B', rut: '22222222-2' };
const CLIENT_SECRET = `wst_${'3f9c2a7e5b1d4c08a6e2f0b9d7c41e53'}_${'Ejemplo'.repeat(6)}E`;

const pedidos = [];
let api;
let erp;
let carpeta;
let sitio;
let puerto;
// Qué responde la API al crear una sesión: null (la crea) o un motivo de rechazo.
let motivoDeRechazo = null;

const escuchar = (servidor) => new Promise((listo) => servidor.listen(0, '127.0.0.1', () => listo(servidor.address().port)));

async function puertoLibre() {
  const libre = createServer();
  const numero = await escuchar(libre);
  await new Promise((listo) => libre.close(listo));
  return numero;
}

before(async () => {
  puerto = await puertoLibre();
  sitio = `http://127.0.0.1:${puerto}`;

  api = createServer((pedido, respuesta) => {
    let cuerpo = '';
    pedido.on('data', (trozo) => (cuerpo += trozo));
    pedido.on('end', () => {
      const llave = pedido.headers['x-enrolamiento-trial'];
      pedidos.push({ metodo: pedido.method, ruta: pedido.url, llave, autorizacion: pedido.headers.authorization, cuerpo: cuerpo === '' ? null : JSON.parse(cuerpo) });
      const responder = (status, objeto, cabeceras = {}) => respuesta.writeHead(status, { 'Content-Type': 'application/json', ...cabeceras }).end(objeto === null ? '' : JSON.stringify(objeto));
      const cliente = [A, B].find((c) => c.llave === llave) ?? null;
      const estado = (c) => ({ maximo: 3, quedan: 2, empresas: [{ rut: c.rut, estado: 'confirmada' }] });
      if (pedido.method === 'POST' && pedido.url === '/trial/v1/canje') {
        const dueno = [A, B].find((c) => c.pase === JSON.parse(cuerpo).pase);
        if (!dueno) return responder(401, null);
        return responder(200, { llave: dueno.llave, webhooks: { url: `${sitio}/webhooks/enrolamiento/${dueno.id}`, secreto: dueno.secreto }, ...estado(dueno) });
      }
      if (pedido.method === 'GET' && pedido.url === '/trial/v1/estado') return cliente ? responder(200, estado(cliente)) : responder(401, null);
      if (pedido.method === 'POST' && pedido.url === '/v1/portabilidad/sesiones') {
        if (!cliente) return responder(401, null);
        if (motivoDeRechazo) return responder(403, { codigo: 'PRODUCCION_NO_HABILITADA' }, { 'X-Enrolamiento-Trial-Motivo': motivoDeRechazo });
        return responder(200, { id: '3f9c2a7e5b1d4c08a6e2f0b9d7c41e53', client_secret: CLIENT_SECRET, prueba: false });
      }
      responder(404, null);
    });
  });
  const urlDeLaApi = `http://127.0.0.1:${await escuchar(api)}`;

  carpeta = await mkdtemp(join(tmpdir(), 'mini-erp-alojado-'));
  erp = spawn(process.execPath, [fileURLToPath(new URL('./hosted.mjs', import.meta.url))], {
    env: { ...process.env, PUERTO: String(puerto), MINI_ERP_DATOS: carpeta, MINI_ERP_ORIGEN: sitio, ENROLAMIENTO_URL: urlDeLaApi, ENROLAMIENTO_WIDGET: WIDGET },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((listo, fallo) => {
    erp.stdout.on('data', (texto) => String(texto).includes('escuchando') && listo());
    erp.once('exit', (codigo) => fallo(new Error(`el Mini ERP alojado salió con ${codigo}`)));
  });
});

after(async () => {
  erp?.kill();
  api?.close();
  if (carpeta) await rm(carpeta, { recursive: true, force: true });
});

// Un pedido sin seguir redirecciones. `cookie` es la sesión; `origen`, el Origin (por omisión, el del ERP).
function pedir(ruta, { metodo = 'GET', cookie, origen = sitio, cuerpo, tipo, host } = {}) {
  return new Promise((listo, fallo) => {
    const cabeceras = { ...(cookie ? { Cookie: cookie } : {}), ...(metodo !== 'GET' && origen ? { Origin: origen } : {}), ...(tipo ? { 'Content-Type': tipo } : {}), ...(host ? { Host: host } : {}) };
    const pedido = request({ host: '127.0.0.1', port: puerto, path: ruta, method: metodo, headers: cabeceras }, (respuesta) => {
      let texto = '';
      respuesta.setEncoding('utf8');
      respuesta.on('data', (trozo) => (texto += trozo));
      respuesta.on('end', () => listo({ status: respuesta.statusCode, cabeceras: respuesta.headers, texto }));
    });
    pedido.once('error', fallo);
    pedido.end(cuerpo);
  });
}

// Entra con el pase del cliente y devuelve su cookie de sesión.
async function entrar(cliente) {
  const respuesta = await pedir('/entrar', { metodo: 'POST', tipo: 'application/json', cuerpo: JSON.stringify({ pase: cliente.pase }) });
  assert.equal(respuesta.status, 200, respuesta.texto);
  const cookie = respuesta.cabeceras['set-cookie'][0];
  return { cookie: cookie.split(';')[0], completa: cookie };
}

const elegir = (cookie, rut) => pedir('/empresas', { metodo: 'POST', cookie, tipo: 'application/x-www-form-urlencoded', cuerpo: `rut=${encodeURIComponent(rut)}` });

function aviso(cliente, evento, secreto = cliente.secreto, destino = cliente.id) {
  const cuerpo = JSON.stringify(evento);
  const firma = webhooks.firmar(cuerpo, secreto);
  return new Promise((listo, fallo) => {
    const pedido = request(
      { host: '127.0.0.1', port: puerto, path: `/webhooks/enrolamiento/${destino}`, method: 'POST', headers: { 'Content-Type': 'application/json', Host: 'cualquiera.test', ...firma } },
      (respuesta) => {
        respuesta.resume();
        respuesta.on('end', () => listo(respuesta.statusCode));
      },
    );
    pedido.once('error', fallo);
    pedido.end(cuerpo);
  });
}

const faseDe = async (cookie) => JSON.parse((await pedir('/estado', { cookie })).texto);

test('sin sesión no se ve nada del ERP, y la entrada sí', async () => {
  for (const ruta of ['/', '/ventas', '/empresas', '/recorrido', '/estado']) {
    const respuesta = await pedir(ruta);
    assert.equal(respuesta.status, 401, ruta);
    assert.match(respuesta.texto, /entre desde el portal de Enrolamiento/);
  }
  assert.equal((await pedir('/sesion', { metodo: 'POST' })).status, 401);
  assert.equal((await pedir('/reiniciar', { metodo: 'POST' })).status, 401);
  assert.equal((await pedir('/', { cookie: '__Host-erp=inventada' })).status, 401);

  const entrada = await pedir('/entrar');
  assert.equal(entrada.status, 200);
  assert.match(entrada.texto, /<script src="\/public\/entrar\.js"><\/script>/);
  assert.equal(entrada.cabeceras['cache-control'], 'no-store');
  assert.equal(entrada.cabeceras['x-frame-options'], 'DENY');
  assert.equal(entrada.cabeceras['content-security-policy'], `default-src 'self'; script-src 'self' ${WIDGET}; frame-src 'self' ${WIDGET}; object-src 'none'`);
  assert.equal((await pedir('/public/entrar.js')).status, 200);
  assert.equal((await pedir('/public/app.css')).status, 200);
  assert.equal((await pedir('/salud')).texto, 'ok');
  assert.equal(pedidos.length, 0, 'sin sesión no se le pide nada a la API');
});

test('un pase que no sirve no abre una sesión', async () => {
  const antes = pedidos.length;
  const sinForma = await pedir('/entrar', { metodo: 'POST', tipo: 'application/json', cuerpo: JSON.stringify({ pase: 'pase_corto' }) });
  assert.equal(sinForma.status, 401);
  assert.equal(pedidos.length, antes, 'un pase sin la forma no llega a la API');

  for (const cuerpo of ['{', 'null', JSON.stringify({ pase: `pase_${texto43('z')}` })]) {
    const respuesta = await pedir('/entrar', { metodo: 'POST', tipo: 'application/json', cuerpo });
    assert.equal(respuesta.status, 401, cuerpo);
    assert.equal(respuesta.cabeceras['set-cookie'], undefined);
  }

  // Desde otro sitio, ni con un pase bueno.
  const ajeno = await pedir('/entrar', { metodo: 'POST', origen: 'https://otro.test', tipo: 'application/json', cuerpo: JSON.stringify({ pase: A.pase }) });
  assert.equal(ajeno.status, 403);
  const sinOrigen = await pedir('/entrar', { metodo: 'POST', origen: null, tipo: 'application/json', cuerpo: JSON.stringify({ pase: A.pase }) });
  assert.equal(sinOrigen.status, 403);
});

test('el cliente entra, elige su empresa y crea la sesión del widget con la llave de la prueba', async () => {
  const { cookie, completa } = await entrar(A);
  assert.match(completa, /^__Host-erp=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200$/);

  // Sin empresa elegida, todo lleva a elegirla.
  const inicio = await pedir('/', { cookie });
  assert.equal(inicio.status, 303);
  assert.equal(inicio.cabeceras.location, '/empresas');
  assert.equal((await pedir('/sesion', { metodo: 'POST', cookie })).status, 409);

  const empresas = await pedir('/empresas', { cookie });
  assert.equal(empresas.status, 200);
  assert.match(empresas.texto, /1 de 3 empresas usadas/);
  assert.match(empresas.texto, /11111111-1/);
  assert.doesNotMatch(empresas.texto, /trial_|secreto-de-avisos/);

  const malo = await elegir(cookie, '11111111-2');
  assert.equal(malo.status, 400);
  assert.match(malo.texto, /Ese RUT no es válido/);
  assert.equal((await pedir('/empresas', { metodo: 'POST', cookie, origen: 'https://otro.test', tipo: 'application/x-www-form-urlencoded', cuerpo: `rut=${A.rut}` })).status, 403);

  const elegida = await elegir(cookie, A.rut);
  assert.equal(elegida.status, 303);
  assert.equal(elegida.cabeceras.location, '/');
  assert.equal((await pedir('/', { cookie })).status, 200);

  const antes = pedidos.length;
  const sesion = await pedir('/sesion', { metodo: 'POST', cookie });
  assert.equal(sesion.status, 200, sesion.texto);
  assert.deepEqual(JSON.parse(sesion.texto), { client_secret: CLIENT_SECRET });
  const [alaApi] = pedidos.slice(antes);
  assert.equal(alaApi.ruta, '/v1/portabilidad/sesiones');
  assert.equal(alaApi.llave, A.llave);
  assert.equal(alaApi.autorizacion, undefined, 'la llave nunca va junto a Authorization');
  assert.deepEqual(alaApi.cuerpo, { rut: A.rut, prueba: false });
  assert.equal((await faseDe(cookie)).fase, 'esperando');

  // Un POST de otro sitio, con la cookie, no crea una sesión.
  assert.equal((await pedir('/sesion', { metodo: 'POST', cookie, origen: 'https://otro.test' })).status, 403);
  assert.equal((await pedir('/sesion', { metodo: 'POST', cookie, origen: null })).status, 403);
  // Las rutas de avisos de una máquina no existen acá.
  assert.equal((await pedir('/webhooks/certificacion', { metodo: 'POST', cookie })).status, 404);
});

test('dos clientes a la vez nunca se cruzan', async () => {
  const a = await entrar(A);
  const b = await entrar(B);
  assert.notEqual(a.cookie, b.cookie);
  assert.equal((await elegir(a.cookie, A.rut)).status, 303);
  assert.equal((await elegir(b.cookie, B.rut)).status, 303);

  const antes = pedidos.length;
  assert.equal((await pedir('/sesion', { metodo: 'POST', cookie: b.cookie })).status, 200);
  assert.equal((await pedir('/sesion', { metodo: 'POST', cookie: a.cookie })).status, 200);
  assert.deepEqual(
    pedidos.slice(antes).map((p) => [p.llave, p.cuerpo.rut]),
    [
      [B.llave, B.rut],
      [A.llave, A.rut],
    ],
  );

  // Un aviso de A cambia el estado de A y no el de B.
  const evento = { evento: 'certificacion.finalizada', id: '0f8fad5b-d9cb-469f-a165-0000000000a1', fecha: '2026-12-12T10:00:00-03:00', rut: A.rut, respaldo: null };
  assert.equal(await aviso(A, evento), 200);
  assert.equal((await faseDe(a.cookie)).fase, 'error');
  assert.match((await faseDe(a.cookie)).detalle, /terminó sin respaldo/);
  assert.equal((await faseDe(b.cookie)).fase, 'esperando');

  // B puede elegir el RUT de A: es otra empresa en SU ERP, vacía, y el aviso de A no la toca.
  assert.equal((await elegir(b.cookie, A.rut)).status, 303);
  assert.equal((await faseDe(b.cookie)).fase, 'vacio');

  // En el disco, una carpeta por cliente, con su cliente.json solo para este usuario.
  assert.deepEqual((await readdir(carpeta)).sort(), [A.id, B.id]);
  assert.deepEqual((await readdir(join(carpeta, A.id))).sort(), [A.rut, 'cliente.json']);
  assert.equal((await stat(join(carpeta, A.id, 'cliente.json'))).mode & 0o777, 0o600);
});

test('un aviso vale solo con la firma del cliente al que le llega', async () => {
  const evento = { evento: 'certificacion.finalizada', id: '0f8fad5b-d9cb-469f-a165-0000000000b1', fecha: '2026-12-12T10:00:00-03:00', rut: B.rut, respaldo: null };
  assert.equal(await aviso(B, evento, 'otro-secreto'), 400);
  assert.equal(await aviso(B, evento, A.secreto), 400, 'firmado por A, a la dirección de B');
  assert.equal(await aviso(A, evento, A.secreto, 'c'.repeat(32)), 404, 'un cliente que no existe');
  // Una dirección que no tiene la forma de la de avisos no es un aviso: con otro Host, 403 como cualquier ruta.
  assert.equal(await aviso(A, evento, A.secreto, '../../etc'), 403);
  assert.equal(await aviso(A, evento, A.secreto, 'A'.repeat(32)), 403);

  // De un RUT que el cliente no trajo a este ERP: se acepta la entrega y no cambia nada.
  const b = await entrar(B);
  assert.equal((await elegir(b.cookie, B.rut)).status, 303);
  const antes = await faseDe(b.cookie);
  assert.equal(await aviso(B, { ...evento, id: '0f8fad5b-d9cb-469f-a165-0000000000b2', rut: '33333333-3' }), 200);
  assert.deepEqual(await faseDe(b.cookie), antes);
});

test('la API dice por qué no hay lugar, y el navegador recibe un texto y no la respuesta de la API', async (t) => {
  t.after(() => (motivoDeRechazo = null));
  const { cookie } = await entrar(A);
  await elegir(cookie, A.rut);
  motivoDeRechazo = 'sin_lugar';
  const respuesta = await pedir('/sesion', { metodo: 'POST', cookie });
  assert.equal(respuesta.status, 403);
  assert.deepEqual(JSON.parse(respuesta.texto), { error: 'SIN_LUGAR', mensaje: 'Ya usó las empresas de la prueba. Puede seguir con las que ya empezó.' });

  motivoDeRechazo = 'un-motivo-que-no-existe';
  const otra = await pedir('/sesion', { metodo: 'POST', cookie });
  assert.equal(otra.status, 502);
  assert.equal(JSON.parse(otra.texto).error, 'SESION_FALLIDA');
});

test('volver a entrar deja una sesión nueva, y salir la cierra', async () => {
  const primera = await entrar(A);
  const segunda = await entrar(A);
  assert.notEqual(primera.cookie, segunda.cookie);

  const salida = await pedir('/salir', { metodo: 'POST', cookie: segunda.cookie });
  assert.equal(salida.status, 303);
  assert.match(salida.cabeceras['set-cookie'][0], /^__Host-erp=; .*Max-Age=0$/);
  assert.equal((await pedir('/empresas', { cookie: segunda.cookie })).status, 401);
  assert.equal((await pedir('/empresas', { cookie: primera.cookie })).status, 200, 'la otra sesión del mismo cliente sigue');
});

test('con otro Host solo pasan los avisos', async () => {
  const { cookie } = await entrar(A);
  for (const ruta of ['/', '/entrar', '/empresas', '/public/app.css']) {
    assert.equal((await pedir(ruta, { cookie, host: 'malo.test' })).status, 403, ruta);
  }
  assert.equal((await pedir('/entrar', { metodo: 'POST', host: 'malo.test', tipo: 'application/json', cuerpo: JSON.stringify({ pase: A.pase }) })).status, 403);
});

test('la descarga con la llave de la prueba va a /trial/v1/respaldos, con su cabecera y sin Authorization', async (t) => {
  const vistos = [];
  const contenido = Buffer.from('un archivo cualquiera');
  const servidor = createServer((pedido, respuesta) => {
    vistos.push({ ruta: pedido.url, llave: pedido.headers['x-enrolamiento-trial'], autorizacion: pedido.headers.authorization });
    if (pedido.url.startsWith('/trial/v1/respaldos/')) return respuesta.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ url: `${local}/firmada` }));
    if (pedido.url === '/firmada') return respuesta.writeHead(200, { 'Content-Length': String(contenido.length) }).end(contenido);
    respuesta.writeHead(404).end();
  });
  const local = `http://127.0.0.1:${await escuchar(servidor)}`;
  t.after(() => new Promise((listo) => servidor.close(listo)));

  const bytes = await descargarRespaldo(`${local}/v1/respaldos/3f9c2a7e5b1d4c08a6e2f0b9d7c41e53/descargar`, {
    credenciales: { llaveDelTrial: A.llave },
    bytesEsperados: contenido.length,
    config: { modo: 'prueba', urlBase: 'https://api.enrolamiento.cl' },
  });
  assert.ok(Buffer.from(bytes).equals(contenido));
  assert.deepEqual(vistos, [
    { ruta: '/trial/v1/respaldos/3f9c2a7e5b1d4c08a6e2f0b9d7c41e53/descargar?formato=json', llave: A.llave, autorizacion: undefined },
    { ruta: '/firmada', llave: undefined, autorizacion: undefined },
  ]);
});

test('el modo alojado no tiene su propia copia del código de la integración', async () => {
  const leer = (nombre) => readFile(new URL(nombre, import.meta.url), 'utf8');
  const [alojado, prueba, vistas, servidor] = await Promise.all([leer('./hosted.mjs'), leer('./trial.mjs'), leer('./hosted-views.mjs'), leer('./server.mjs')]);

  // Los dos arranques arman el ERP con la misma función y reciben los avisos con el mismo receptor.
  for (const fuente of [alojado, servidor]) {
    assert.match(fuente, /import \{[^}]*\bcrearErp\b[^}]*\} from '\.\/app\.mjs';/);
    assert.match(fuente, /import \{[^}]*\bcrearReceptor\b[^}]*\} from '\.\/notices\.mjs';/);
    assert.match(fuente, /import \{[^}]*\babrirAlmacen\b[^}]*\} from '\.\/store\.mjs';/);
  }

  // Lo propio del modo alojado no verifica firmas, no descarga, no importa y no abre un .zip por su cuenta.
  for (const fuente of [alojado, prueba, vistas]) {
    for (const prohibido of ['webhooks.verificar', 'descargarRespaldo', 'importarRespaldo', 'fflate', 'unzip', "from 'enrolamiento'", 'Authorization']) {
      assert.ok(!fuente.includes(prohibido), prohibido);
    }
  }
  // Y nunca escribe en un log el pase, la llave ni el secreto.
  for (const fuente of [alojado, prueba]) {
    for (const linea of fuente.split('\n').filter((l) => /console\.\w+\(/.test(l))) {
      assert.doesNotMatch(linea, /pase|llave|secreto|canje/i, linea);
    }
  }
});
