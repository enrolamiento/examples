// Pruebas de la colección de Postman que se genera del contrato.
// Uso: cd tools && npm ci --ignore-scripts && npm test

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { ARCHIVOS, generarColeccion, generarEntornos } from './generate-postman.mjs';

const RAIZ = new URL('../', import.meta.url);
const contrato = JSON.parse(await readFile(new URL('contract/openapi.json', RAIZ), 'utf8'));
const coleccion = generarColeccion(contrato);
const entornos = generarEntornos();

const METODOS = ['get', 'put', 'post', 'delete', 'patch', 'head', 'options', 'trace'];

/** Las operaciones del contrato, con sus parámetros (los del path y los de la operación). */
function operaciones() {
  const lista = [];
  for (const [ruta, item] of Object.entries(contrato.paths)) {
    for (const metodo of METODOS) {
      const op = item[metodo];
      if (!op) continue;
      lista.push({ ruta, metodo: metodo.toUpperCase(), op, parametros: [...(item.parameters ?? []), ...(op.parameters ?? [])] });
    }
  }
  return lista;
}

/** Los pedidos de la colección, con la cadena de carpetas que los contiene. */
function pedidos(items = coleccion.item, carpetas = []) {
  const lista = [];
  for (const item of items) {
    if (item.item) lista.push(...pedidos(item.item, [...carpetas, item.name]));
    else lista.push({ carpetas, item });
  }
  return lista;
}

/** `/v1/caf/{rut}/listar` y POST, a partir de un pedido de Postman. */
function claveDePedido(request) {
  const ruta = '/' + request.url.path.map((s) => (s.startsWith(':') ? `{${s.slice(1)}}` : s)).join('/');
  return `${request.method} ${ruta}`;
}

function buscarPedido({ metodo, ruta }) {
  const encontrados = pedidos().filter(({ item }) => claveDePedido(item.request) === `${metodo} ${ruta}`);
  assert.equal(encontrados.length, 1, `${metodo} ${ruta} debe estar una vez en la colección`);
  return encontrados[0];
}

const valorDe = (entorno, clave) => entorno.values.find((v) => v.key === clave);

test('cada pedido que recibe ambiente usa {{ambiente}} y el entorno trae 0', () => {
  const conAmbiente = operaciones().filter(({ parametros }) => parametros.some((p) => p.name === 'ambiente'));
  assert.ok(conAmbiente.length > 0, 'el contrato tiene operaciones con ambiente');
  for (const operacion of conAmbiente) {
    const { item } = buscarPedido(operacion);
    const enContrato = operacion.parametros.find((p) => p.name === 'ambiente');
    const donde = enContrato.in === 'path' ? item.request.url.variable : item.request.url.query;
    const ambiente = (donde ?? []).filter((p) => p.key === 'ambiente');
    assert.equal(ambiente.length, 1, `${operacion.op.operationId}: un solo ambiente`);
    assert.equal(ambiente[0].value, '{{ambiente}}', `${operacion.op.operationId}: ambiente = {{ambiente}}`);
    assert.notEqual(ambiente[0].disabled, true, `${operacion.op.operationId}: ambiente activado`);
  }
  for (const [nombre, entorno] of Object.entries(entornos)) {
    assert.equal(valorDe(entorno, 'ambiente')?.value, '0', `${nombre}: ambiente = "0"`);
    assert.equal(valorDe(entorno, 'ambiente')?.enabled, true, `${nombre}: ambiente activado`);
  }
});

test('ningún valor de credencial viaja', () => {
  assert.deepEqual(coleccion.auth, {
    type: 'basic',
    basic: [
      { key: 'username', value: '{{usuario}}', type: 'string' },
      { key: 'password', value: '{{apikey}}', type: 'string' },
    ],
  });
  for (const { item } of pedidos()) {
    assert.equal(item.request.auth, undefined, `${item.name}: hereda la autenticación de la colección`);
  }
  assert.equal(coleccion.variable, undefined, 'la colección no trae variables propias');

  const homologacion = entornos.homologacion;
  assert.equal(valorDe(homologacion, 'urlBase')?.value, 'https://api.enrolamiento.cl');
  assert.equal(valorDe(homologacion, 'usuario')?.value, '');
  assert.equal(valorDe(homologacion, 'apikey')?.value, '');
  assert.equal(valorDe(homologacion, 'apikey')?.type, 'secret');

  const sandbox = entornos.sandbox;
  assert.equal(valorDe(sandbox, 'urlBase')?.value, 'https://sandbox.enrolamiento.cl');
  assert.equal(valorDe(sandbox, 'usuario')?.value, '11111111-1');
  assert.equal(valorDe(sandbox, 'apikey')?.value, 'cualquiera');

  assert.deepEqual(Object.keys(entornos).sort(), ['homologacion', 'sandbox'], 'no hay entorno de producción');
});

test('una carpeta por grupo', () => {
  assert.deepEqual(
    coleccion.item.map((carpeta) => carpeta.name),
    ['certificaciones', 'caf', 'certificados', 'empresas', 'portabilidad', 'respaldos'],
  );
  const todas = operaciones();
  assert.equal(pedidos().length, todas.length, 'un pedido por operación');
  for (const operacion of todas) {
    const { carpetas, item } = buscarPedido(operacion);
    const grupo = operacion.op['x-sdk-group'];
    assert.deepEqual(carpetas, grupo.split('.'), `${operacion.op.operationId} va en ${grupo}`);
    assert.ok(item.name.startsWith(operacion.op['x-sdk-name']), `${item.name}: empieza por x-sdk-name`);
  }
});

test('la base de cada pedido es {{urlBase}}', () => {
  assert.ok(pedidos().length > 0, 'la colección tiene pedidos');
  for (const { item } of pedidos()) {
    assert.deepEqual(item.request.url.host, ['{{urlBase}}'], item.name);
    assert.ok(item.request.url.raw.startsWith('{{urlBase}}/'), item.name);
  }
});

test('generar dos veces da lo mismo, sin IDs al azar', () => {
  const otra = generarColeccion(structuredClone(contrato));
  assert.equal(JSON.stringify(otra), JSON.stringify(coleccion));
  assert.deepEqual(generarEntornos(), entornos);
  const ids = [];
  JSON.stringify(coleccion, (clave, valor) => {
    if (clave === 'id') ids.push(valor);
    return valor;
  });
  assert.deepEqual(ids, [], 'ningún item lleva id');
});

test('los archivos de postman/ son los que se generan hoy', async () => {
  const esperados = { [ARCHIVOS.coleccion]: coleccion, [ARCHIVOS.homologacion]: entornos.homologacion, [ARCHIVOS.sandbox]: entornos.sandbox };
  for (const [archivo, valor] of Object.entries(esperados)) {
    const enDisco = await readFile(new URL(archivo, RAIZ), 'utf8');
    assert.equal(enDisco, JSON.stringify(valor, null, 2) + '\n', `${archivo}: corra node tools/generate-postman.mjs`);
  }
});
