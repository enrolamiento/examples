// Corre check-account.mjs contra una API falsa en esta máquina: lo que pide, lo que imprime y con qué
// código sale.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

// La respuesta de ejemplo del contrato, operación certificaciones_v1_stats.
const ESTADISTICAS = {
  PorEstado: { Completada: 3300, Creada: 120, EnProgreso: 410, Error: 140 },
  PorEtapa: { Completada: 3300, ConfiguracionSII: 380, DeclaracionFinal: 80, IngresoDatos: 150, VerificacionSII: 60 },
  PorPasoEnSII: { Intercambio: 60, MuestrasImpresas: 3300, Ninguno: 330, Postulacion: 40, Prueba: 150, Simulacion: 90 },
  Total: 3970,
};

const pedidos = [];
let responder;
let api;
let urlDeLaApi;

before(async () => {
  api = createServer((pedido, respuesta) => {
    pedidos.push({ metodo: pedido.method, ruta: pedido.url, autorizacion: pedido.headers.authorization });
    responder(respuesta);
  });
  await new Promise((listo) => api.listen(0, '127.0.0.1', listo));
  urlDeLaApi = `http://127.0.0.1:${api.address().port}`;
});

after(() => api?.close());

const json = (cuerpo) => (respuesta) =>
  respuesta.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(cuerpo));

function correr() {
  return new Promise((listo, fallo) => {
    const ejemplo = spawn(process.execPath, [fileURLToPath(new URL('./check-account.mjs', import.meta.url))], {
      env: {
        ...process.env,
        ENROLAMIENTO_USUARIO: '11111111-1',
        ENROLAMIENTO_APIKEY: 'apikey-de-prueba',
        ENROLAMIENTO_URL: urlDeLaApi,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let salida = '';
    let errores = '';
    ejemplo.stdout.on('data', (texto) => (salida += texto));
    ejemplo.stderr.on('data', (texto) => (errores += texto));
    ejemplo.once('error', fallo);
    ejemplo.once('close', (codigo) => listo({ codigo, salida, errores }));
  });
}

test('check-account imprime el total y los estados', async () => {
  pedidos.length = 0;
  responder = json(ESTADISTICAS);
  const { codigo, salida, errores } = await correr();

  assert.equal(codigo, 0, errores);
  assert.ok(salida.includes('Certificaciones: 3970'), salida);
  for (const [estado, cantidad] of Object.entries(ESTADISTICAS.PorEstado)) {
    assert.match(salida, new RegExp(`${estado}:\\s+${cantidad}\\b`));
  }
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].metodo, 'GET');
  assert.equal(pedidos[0].ruta, '/v1/certificaciones/stats');
  assert.match(pedidos[0].autorizacion, /^Basic /);
});

test('cuenta nueva', async () => {
  responder = json({ Total: 0, PorEstado: {}, PorEtapa: {}, PorPasoEnSII: {} });
  const { codigo, salida, errores } = await correr();

  assert.equal(codigo, 0, errores);
  assert.ok(salida.includes('Su cuenta todavía no tiene certificaciones'), salida);
});

test('401', async () => {
  responder = (respuesta) =>
    respuesta.writeHead(401, { 'Content-Type': 'application/json' }).end(JSON.stringify({ Message: 'Authorization has been denied for this request.' }));
  const { codigo, errores } = await correr();

  assert.equal(codigo, 1);
  assert.ok(errores.includes('401: revise ENROLAMIENTO_USUARIO y ENROLAMIENTO_APIKEY.'), errores);
});
