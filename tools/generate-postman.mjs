// Genera la colección de Postman y sus dos entornos (homologación y sandbox) a
// partir del contrato, contract/openapi.json, y los escribe en postman/.
//
// Uso: node tools/generate-postman.mjs   (antes: cd tools && npm ci --ignore-scripts)
//
// La conversión la hace openapi-to-postmanv2; este script la ordena por grupo
// del SDK, deja la autenticación y la base en variables del entorno y quita lo
// que cambia en cada corrida (IDs al azar, valores inventados), para que
// generar dos veces dé el mismo archivo y la CI pueda comparar con git diff.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { convertV2 } = require('openapi-to-postmanv2');
// El generador de datos de ejemplo que la biblioteca trae adentro. Lo usa aunque
// schemaFaker sea false: elige al azar, por ejemplo, entre "string" y null para
// un `type: ["string", "null"]` de OpenAPI 3.1 que no tiene ejemplo.
const faker = require('openapi-to-postmanv2/assets/json-schema-faker.js');

/** Rutas relativas a la raíz del repositorio. */
export const ARCHIVOS = {
  contrato: 'contract/openapi.json',
  coleccion: 'postman/enrolamiento.postman_collection.json',
  homologacion: 'postman/homologacion.postman_environment.json',
  sandbox: 'postman/sandbox.postman_environment.json',
};

// IDs fijos: con ellos Postman ofrece reemplazar lo importado antes, en vez de duplicarlo.
const ID_COLECCION = '6c1f0e2a-5b7d-4e43-9a1c-2f8d3b6e0a41';
const ID_HOMOLOGACION = '0d6b9c3e-7a21-4f58-8e0b-4c2a9d1f7e63';
const ID_SANDBOX = '9e4a2f71-3c8b-4d06-b5e9-7f1c0a8d2b54';

// El orden de las carpetas; un grupo nuevo del contrato va al final, por nombre.
const ORDEN_DE_GRUPOS = ['certificaciones', 'caf', 'certificados', 'empresas', 'portabilidad', 'respaldos'];
const SEMILLA = 20261130;
const METODOS = ['get', 'put', 'post', 'delete', 'patch', 'head', 'options', 'trace'];

const OPCIONES = {
  folderStrategy: 'Paths',
  parametersResolution: 'Example',
  requestNameSource: 'Fallback',
  // Sin datos inventados: los cuerpos y las respuestas salen de los ejemplos del contrato.
  schemaFaker: false,
  enableOptionalParameters: false,
  alwaysInheritAuthentication: true,
  includeDeprecated: true,
};

/**
 * La colección de Postman del contrato.
 * @param {any} contrato el OpenAPI de la API (contract/openapi.json)
 * @returns {any}
 */
export function generarColeccion(contrato) {
  const convertida = convertir(contrato);
  const porClave = new Map();
  for (const item of hojas(convertida.item)) {
    const clave = claveDePedido(item.request);
    if (porClave.has(clave)) throw new Error(`${clave}: la conversión lo trae dos veces`);
    porClave.set(clave, item);
  }

  /** @type {Map<string, any[]>} grupo del SDK (certificaciones.v1) => pedidos */
  const porGrupo = new Map();
  for (const operacion of operaciones(contrato)) {
    const clave = `${operacion.metodo} ${operacion.ruta}`;
    const item = porClave.get(clave);
    if (!item) throw new Error(`${clave}: la conversión no lo trae`);
    porClave.delete(clave);
    const grupo = operacion.op['x-sdk-group'];
    if (!grupo || !operacion.op['x-sdk-name']) throw new Error(`${clave}: le falta x-sdk-group o x-sdk-name`);
    if (!porGrupo.has(grupo)) porGrupo.set(grupo, []);
    porGrupo.get(grupo).push(pedido(contrato, operacion, item));
  }
  if (porClave.size > 0) {
    throw new Error(`la conversión trae pedidos que no están en el contrato: ${[...porClave.keys()].join(', ')}`);
  }

  return {
    info: {
      _postman_id: ID_COLECCION,
      name: convertida.info.name,
      description: {
        content:
          `${convertida.info.description?.content ?? ''}\n\n` +
          `Colección generada del contrato ${contrato.info.version} (contract/openapi.json en ` +
          'github.com/enrolamiento/examples). Elija el entorno de homologación o el del sandbox: ' +
          'la base, el usuario, la APIKey y el ambiente salen de él.',
        type: 'text/plain',
      },
      schema: convertida.info.schema,
    },
    item: carpetas(porGrupo),
    auth: {
      type: 'basic',
      basic: [
        { key: 'username', value: '{{usuario}}', type: 'string' },
        { key: 'password', value: '{{apikey}}', type: 'string' },
      ],
    },
  };
}

/**
 * Los entornos de Postman. No hay uno de producción: `ambiente` es 0 en los dos.
 * @returns {{ homologacion: any, sandbox: any }}
 */
export function generarEntornos() {
  return {
    homologacion: entorno(ID_HOMOLOGACION, 'Enrolamiento: homologación', {
      urlBase: 'https://api.enrolamiento.cl',
      usuario: '',
      apikey: '',
    }),
    sandbox: entorno(ID_SANDBOX, 'Enrolamiento: sandbox', {
      urlBase: 'https://sandbox.enrolamiento.cl',
      usuario: '11111111-1',
      apikey: 'cualquiera',
    }),
  };
}

function entorno(id, nombre, { urlBase, usuario, apikey }) {
  return {
    id,
    name: nombre,
    values: [
      { key: 'urlBase', value: urlBase, type: 'default', enabled: true },
      { key: 'usuario', value: usuario, type: 'default', enabled: true },
      { key: 'apikey', value: apikey, type: 'secret', enabled: true },
      { key: 'ambiente', value: '0', type: 'default', enabled: true },
    ],
    _postman_variable_scope: 'environment',
  };
}

/**
 * Corre openapi-to-postmanv2, que en la versión fijada responde de forma
 * síncrona. Mientras corre, el azar es una secuencia fija: la que usa su
 * generador de datos y Math.random, que usa su generador de patrones.
 */
function convertir(contrato) {
  let resultado;
  const azar = secuenciaFija(SEMILLA);
  const mathRandom = Math.random;
  Math.random = azar;
  faker.option({ random: azar });
  try {
    convertV2({ type: 'json', data: structuredClone(contrato) }, OPCIONES, (error, salida) => {
      resultado = { error, salida };
    });
  } finally {
    Math.random = mathRandom;
    faker.option({ random: mathRandom });
  }
  if (!resultado) {
    throw new Error('openapi-to-postmanv2 no respondió de forma síncrona: revise la versión fijada en tools/package.json');
  }
  if (resultado.error) throw resultado.error;
  if (!resultado.salida.result) throw new Error(`openapi-to-postmanv2: ${resultado.salida.reason}`);
  return resultado.salida.output[0].data;
}

/** mulberry32: números entre 0 y 1, siempre los mismos para la misma semilla. */
function secuenciaFija(semilla) {
  let estado = semilla >>> 0;
  return () => {
    estado = (estado + 0x6d2b79f5) >>> 0;
    let t = estado;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Las operaciones del contrato en su orden, con los parámetros del path y los propios. */
function operaciones(contrato) {
  const lista = [];
  for (const [ruta, item] of Object.entries(contrato.paths)) {
    for (const metodo of METODOS) {
      const op = item[metodo];
      if (!op) continue;
      const parametros = [...(item.parameters ?? []), ...(op.parameters ?? [])].map((p) => resolver(contrato, p));
      lista.push({ ruta, metodo: metodo.toUpperCase(), op, parametros });
    }
  }
  return lista;
}

function hojas(items) {
  return items.flatMap((item) => (item.item ? hojas(item.item) : [item]));
}

/** `POST /v1/caf/{rut}/listar/{tipoDocumento}`, a partir de un pedido de Postman. */
function claveDePedido(request) {
  const ruta = '/' + request.url.path.map((s) => (s.startsWith(':') ? `{${s.slice(1)}}` : s)).join('/');
  return `${request.method} ${ruta}`;
}

/** Sigue un $ref local (#/components/...); las claves junto al $ref mandan, como en OpenAPI 3.1. */
function resolver(contrato, valor) {
  if (!valor || typeof valor !== 'object' || typeof valor.$ref !== 'string') return valor;
  const destino = valor.$ref.replace(/^#\//, '').split('/').reduce((nodo, parte) => nodo?.[parte], contrato);
  if (!destino) throw new Error(`${valor.$ref}: no existe en el contrato`);
  const { $ref, ...hermanas } = valor;
  return { ...resolver(contrato, destino), ...hermanas };
}

/**
 * El valor de ejemplo de un parámetro según el contrato, o '' si no tiene. Sin
 * esto, la biblioteca inventa un número al azar en cada corrida.
 */
function valorDeEjemplo(contrato, parametro) {
  const schema = resolver(contrato, parametro.schema) ?? {};
  const ejemplos = parametro.examples ? Object.values(parametro.examples).map((e) => resolver(contrato, e).value) : [];
  const candidatos = [parametro.example, ejemplos[0], schema.example, schema.examples?.[0], schema.default];
  const valor = candidatos.find((v) => v !== undefined);
  return valor === undefined || valor === null ? '' : String(valor);
}

/** Ajusta un pedido convertido: nombre, base, ambiente, valores fijos y sin IDs. */
function pedido(contrato, operacion, item) {
  const { op, parametros } = operacion;
  const resumen = (op.summary ?? '').trim().replace(/\.$/, '');
  const nombre = resumen ? `${op['x-sdk-name']} — ${resumen}` : op['x-sdk-name'];

  const request = ajustarRequest(contrato, parametros, item.request);
  delete request.auth;
  const resultado = { name: nombre, request: { ...request, name: nombre } };
  if (item.response?.length) {
    resultado.response = item.response.map(({ id, originalRequest, ...respuesta }) => ({
      ...respuesta,
      // La biblioteca nombra cada ejemplo con la descripción entera de la respuesta.
      name: `${respuesta.code} ${primeraFrase(respuesta.name)}`.trim(),
      originalRequest: sinDescripciones(ajustarRequest(contrato, parametros, originalRequest)),
      // Las descripciones de los headers están en la referencia; repetidas en cada ejemplo, pesan un cuarto del archivo.
      header: respuesta.header?.map(({ description, ...resto }) => resto),
    }));
  }
  return resultado;
}

/** «No autenticado. Hay dos casos: …» → «No autenticado». */
function primeraFrase(texto = '') {
  const linea = texto.split('\n')[0].replaceAll('**', '');
  let fin = linea.length;
  let enCodigo = false;
  for (let i = 0; i < linea.length; i++) {
    if (linea[i] === '`') enCodigo = !enCodigo;
    else if (!enCodigo && (linea[i] === '.' || linea[i] === ':') && /\s|^$/.test(linea[i + 1] ?? '')) {
      fin = i;
      break;
    }
  }
  const frase = linea.slice(0, fin).trim();
  return frase.length > 80 ? `${frase.slice(0, 79).trimEnd()}…` : frase;
}

function ajustarRequest(contrato, parametros, request) {
  const { url, ...resto } = structuredClone(request);
  const parametro = (dondeEsta, clave) => parametros.find((p) => p.in === dondeEsta && p.name === clave);

  const variables = url.variable ?? [];
  for (const variable of variables) {
    const enContrato = parametro('path', variable.key);
    variable.value = variable.key === 'ambiente' ? '{{ambiente}}' : enContrato ? valorDeEjemplo(contrato, enContrato) : '';
  }
  const consultas = url.query ?? [];
  for (const consulta of consultas) {
    if (consulta.key === 'ambiente') {
      consulta.value = '{{ambiente}}';
      delete consulta.disabled;
      continue;
    }
    const enContrato = parametro('query', consulta.key);
    if (enContrato) consulta.value = valorDeEjemplo(contrato, enContrato);
  }
  for (const cabecera of resto.header ?? []) {
    const enContrato = parametro('header', cabecera.key);
    if (enContrato) cabecera.value = valorDeEjemplo(contrato, enContrato);
  }
  if (resto.body && Object.keys(resto.body).length === 0) delete resto.body;

  const activas = consultas.filter((q) => !q.disabled).map((q) => `${q.key}=${q.value}`);
  return {
    ...resto,
    url: {
      raw: `{{urlBase}}/${url.path.join('/')}${activas.length ? `?${activas.join('&')}` : ''}`,
      host: ['{{urlBase}}'],
      path: url.path,
      ...(consultas.length ? { query: consultas } : {}),
      ...(variables.length ? { variable: variables } : {}),
    },
  };
}

/**
 * El pedido de una respuesta de ejemplo, sin las descripciones de sus parámetros:
 * ya están en el pedido mismo, y repetirlas en cada respuesta triplica el archivo.
 */
function sinDescripciones(request) {
  const quitar = (lista) => lista?.map(({ description, ...resto }) => resto);
  const { url } = request;
  return {
    ...request,
    header: quitar(request.header),
    url: { ...url, ...(url.query ? { query: quitar(url.query) } : {}), ...(url.variable ? { variable: quitar(url.variable) } : {}) },
  };
}

/** Una carpeta por grupo del SDK; certificaciones.v1 y .v2 van como subcarpetas v1 y v2. */
function carpetas(porGrupo) {
  /** @type {Map<string, Map<string, any[]>>} */
  const arbol = new Map();
  for (const [grupo, items] of porGrupo) {
    const [raiz, sub = ''] = grupo.split(/\.(.*)/s);
    if (!arbol.has(raiz)) arbol.set(raiz, new Map());
    arbol.get(raiz).set(sub, items);
  }
  const posicion = (g) => (ORDEN_DE_GRUPOS.includes(g) ? ORDEN_DE_GRUPOS.indexOf(g) : ORDEN_DE_GRUPOS.length);
  const raices = [...arbol.keys()].sort((a, b) => posicion(a) - posicion(b) || a.localeCompare(b));
  return raices.map((raiz) => {
    const subs = arbol.get(raiz);
    const anidadas = [...subs.keys()].filter((s) => s !== '').sort().map((s) => ({ name: s, item: subs.get(s) }));
    return { name: raiz, item: [...anidadas, ...(subs.get('') ?? [])] };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const raiz = new URL('../', import.meta.url);
  const contrato = JSON.parse(readFileSync(new URL(ARCHIVOS.contrato, raiz), 'utf8'));
  const { homologacion, sandbox } = generarEntornos();
  const salida = { [ARCHIVOS.coleccion]: generarColeccion(contrato), [ARCHIVOS.homologacion]: homologacion, [ARCHIVOS.sandbox]: sandbox };
  mkdirSync(new URL('postman/', raiz), { recursive: true });
  for (const [archivo, valor] of Object.entries(salida)) {
    writeFileSync(new URL(archivo, raiz), JSON.stringify(valor, null, 2) + '\n');
  }
  console.log(`Colección y entornos escritos en postman/, del contrato ${contrato.info.version}.`);
}
