// Lo que la integración le responde al navegador y a la API, pedido por pedido, para compararlo entre dos
// versiones del Mini ERP. integracion.test.mjs corre estos pedidos contra el ERP de hoy y los compara con
// los que se guardaron en integracion-fase-0.json de la versión de antes del rediseño de las pantallas (la
// «fase 0»: las vistas ya separadas en views/, con las mismas rutas de integración que antes).
//
// El ERP se arma como lo arma server.mjs: leerConfig con un entorno, el almacén de verdad en una carpeta
// temporal, el receptor de notices.mjs y el cliente del SDK para las sesiones. Lo único de mentira es lo que
// saldría de esta máquina: la API es un servidor en 127.0.0.1, el respaldo no se descarga (se entrega el de
// ejemplo) y «Simular el aviso» es un simulador falso que no corre el CLI. Nunca se habla con la API real.
//
// Todo se carga desde `raiz`, la carpeta mini-erp/ de la versión que se mide, incluido el SDK de su
// node_modules: así una versión vieja se mide con su propio código, y los errores del SDK son las mismas
// clases que su app.mjs reconoce.
//
// Para regenerar el archivo guardado (solo después de leer la nota de integracion.test.mjs):
//
//   (desde node/ de la versión de hoy; <referencia> es el commit de la versión que se toma como referencia)
//   git worktree add --detach ../../erp-referencia <referencia> && (cd ../../erp-referencia/node && npm ci --ignore-scripts)
//   node mini-erp/testing/integracion.mjs ../../erp-referencia/node/mini-erp
//   git worktree remove --force ../../erp-referencia

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const GUARDADAS = new URL('./integracion-fase-0.json', import.meta.url);

// Las cabeceras que son parte del contrato con el navegador. Las demás (Date, Connection, Content-Length)
// las pone Node o dependen del cuerpo, que se compara aparte.
export const CABECERAS = ['content-type', 'cache-control', 'content-security-policy', 'x-content-type-options', 'allow', 'location'];

// Los valores de prueba que ya usan server.test.mjs y notices.test.mjs: ninguno sirve fuera de esta máquina.
const WIDGET = 'https://widget.enrolamiento.cl';
const USUARIO = '11111111-1';
const APIKEY = 'apikey-de-prueba';
const SECRETO = 'secreto-de-prueba-certificacion';
const SECRETO_RESPALDO = 'secreto-de-prueba-respaldo';
const CLIENT_SECRET = 'wst_de_prueba';
const ID_DEL_RESPALDO = '3f9c2a7e5b1d4c08a6e2f0b9d7c41e53';
// Lo que el almacén guarda tal cual y /estado tiene que mostrar sin la dirección.
const DETALLE_CON_DIRECCION = 'No se pudo bajar https://almacenamiento.example/respaldo.zip?firma=abc: venció.';

// Lo único que cambia entre una corrida y otra: el puerto de cada servidor y, en el aviso con la firma
// vencida, cuántos segundos la separan del reloj (el SDK los dice en el mensaje).
export const normalizar = (registro) =>
  JSON.parse(
    JSON.stringify(registro)
      .replace(/127\.0\.0\.1:\d+/g, '127.0.0.1:<puerto>')
      .replace(/difiere \d+ s del reloj/g, 'difiere <segundos> s del reloj'),
  );

// --- Cargar una versión ------------------------------------------------------------------------------

async function cargar(raiz) {
  const de = (archivo) => import(new URL(archivo, raiz).href);
  const [app, config, notices, store, importar] = await Promise.all(['app.mjs', 'config.mjs', 'notices.mjs', 'store.mjs', 'import.mjs'].map(de));
  // El SDK que importa esa versión, no el de quien llama: el mismo módulo, las mismas clases de error.
  const indiceDelSdk = pathToFileURL(createRequire(new URL('app.mjs', raiz)).resolve('enrolamiento'));
  const sdk = await import(indiceDelSdk.href);
  const ejemplo = await readFile(new URL('../assets/respaldo-de-ejemplo.zip', indiceDelSdk));
  return { app, config, notices, store, importar, sdk, ejemplo };
}

// --- La API falsa ------------------------------------------------------------------------------------

const sesionCreada = (respuesta) =>
  respuesta
    .writeHead(200, { 'Content-Type': 'application/json' })
    .end(JSON.stringify({ id: ID_DEL_RESPALDO, client_secret: CLIENT_SECRET, expira: '2026-11-28T16:04:05-03:00', prueba: true, escenario: 'camino_feliz' }));

// Lo que la API responde a POST /v1/portabilidad/sesiones, por nombre.
const RESPUESTAS_DE_LA_API = {
  exito: sesionCreada,
  rechaza_credenciales: (respuesta) => respuesta.writeHead(401).end(),
  widget_no_habilitado: (respuesta) => respuesta.writeHead(404).end(),
  otro_codigo: (respuesta) => respuesta.writeHead(403, { 'X-Codigo-Error': 'FUNCION_NO_CONTRATADA' }).end('FUNCION_NO_CONTRATADA:La función no está contratada.'),
};

// Qué credenciales mandó el SDK, sin guardarlas: aunque sean las de prueba, el archivo no lleva una cabecera
// Authorization que un detector de secretos tenga que revisar.
const BASIC_DE_PRUEBA = `Basic ${Buffer.from(`${USUARIO}:${APIKEY}`).toString('base64')}`;
const autorizacionDe = (cabecera) => (cabecera === undefined ? null : cabecera === BASIC_DE_PRUEBA ? 'Basic (el usuario y la APIKey de prueba)' : '(otra)');

async function apiFalsa() {
  const pedidos = [];
  let como = 'exito';
  const servidor = createServer((pedido, respuesta) => {
    let cuerpo = '';
    pedido.setEncoding('utf8');
    pedido.on('data', (trozo) => (cuerpo += trozo));
    pedido.on('end', () => {
      pedidos.push({ metodo: pedido.method, ruta: pedido.url, autorizacion: autorizacionDe(pedido.headers.authorization), cuerpo: cuerpo === '' ? null : JSON.parse(cuerpo) });
      RESPUESTAS_DE_LA_API[como](respuesta);
    });
  });
  const url = await escuchar(servidor);
  return {
    url,
    responder: (nombre) => (como = nombre),
    // Lo pedido desde la última vez, y se vacía.
    pedidos: () => pedidos.splice(0),
    cerrar: () => cerrar(servidor),
  };
}

// --- El simulador falso ------------------------------------------------------------------------------

// El contrato de crearSimulador (simular, salida, corriendo), sin el CLI: corre hasta que se le dice
// terminar(), para que cada pedido vea siempre el mismo momento.
function simuladorFalso() {
  let corriendo = false;
  let lineas = [];
  let termino = false;
  let codigo = null;
  return {
    simular() {
      if (corriendo) return { corriendo: true };
      corriendo = true;
      termino = false;
      codigo = null;
      lineas = ['Firmando el aviso certificacion.finalizada con ENROLAMIENTO_WEBHOOK_SECRETO…'];
      return { corriendo: false };
    },
    salida: () => ({ lineas: [...lineas], termino, codigo }),
    corriendo: () => corriendo,
    terminar() {
      lineas.push('El receptor descargó el respaldo.');
      corriendo = false;
      termino = true;
      codigo = 0;
    },
  };
}

// --- Un ERP como el de server.mjs --------------------------------------------------------------------

const silencio = { log() {}, error() {} };

async function armarErp(m, api, { env = {}, simulador = null } = {}) {
  const carpeta = await mkdtemp(join(tmpdir(), 'mini-erp-integracion-'));
  const entorno = {
    ENROLAMIENTO_USUARIO: USUARIO,
    ENROLAMIENTO_APIKEY: APIKEY,
    ENROLAMIENTO_URL: api.url,
    ENROLAMIENTO_WIDGET: WIDGET,
    ENROLAMIENTO_WEBHOOK_SECRETO: SECRETO,
    ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO: SECRETO_RESPALDO,
    MINI_ERP_DATOS: carpeta,
    ...env,
  };
  const config = m.config.leerConfig(entorno);
  const credenciales = m.config.leerCredenciales(entorno);
  const almacen = m.store.abrirAlmacen(carpeta);
  const descargas = [];
  const receptor = m.notices.crearReceptor({
    config,
    almacen,
    credenciales,
    registro: silencio,
    // El respaldo de ejemplo, sin red: lo que se mide es lo que el ERP responde, no la descarga.
    descargar: async (url) => (descargas.push(url), m.ejemplo),
  });
  // Como server.mjs, salvo que las credenciales se pasan aquí y no por process.env: un entorno sin ellas
  // es «sin credenciales» aunque quien corre las pruebas tenga las suyas definidas.
  const cliente = new m.sdk.default({ urlBase: config.urlBase, usuario: credenciales.usuario ?? '', apikey: credenciales.apikey ?? '' });
  const origenes = [];
  const erp = m.app.crearErp({ config, almacen, receptor, simulador, sesiones: { crear: (parametros) => cliente.portabilidad.sesiones(parametros) }, origenes });
  const servidor = createServer(async (pedido, respuesta) => {
    const url = new URL(pedido.url, 'http://localhost');
    try {
      await erp.atender(pedido, respuesta, url);
    } catch (error) {
      // responderError escribe en la consola lo que la API dijo: acá no hace falta verlo.
      const deVerdad = console.error;
      console.error = () => {};
      try {
        m.app.responderError(respuesta, error);
      } finally {
        console.error = deVerdad;
      }
    }
  });
  const origen = await escuchar(servidor);
  // Los mismos Origin que acepta server.mjs: localhost y 127.0.0.1 con su puerto.
  origenes.push(origen, origen.replace('127.0.0.1', 'localhost'));
  return {
    origen,
    almacen,
    descargas,
    importar: () => m.importar.importarRespaldo(m.ejemplo, { rut: USUARIO, bytesEsperados: m.ejemplo.length, almacen }),
    async cerrar() {
      await cerrar(servidor);
      await rm(carpeta, { recursive: true, force: true });
    },
  };
}

// --- Pedir y anotar ----------------------------------------------------------------------------------

// Un pedido HTTP con lo que haga falta: fetch no deja elegir el Origin, y con un cuerpo enorme el ERP corta
// la conexión al responder 413.
function pedir(origen, metodo, ruta, { cabeceras = {}, cuerpo } = {}) {
  return new Promise((listo, fallo) => {
    const { hostname, port } = new URL(origen);
    // Una conexión nueva por pedido (agent: false). Tras el 413 del cuerpo enorme el ERP cierra la conexión;
    // en Node 22.12 el agente por omisión podía reusar ese socket para el pedido siguiente, que fallaba con
    // «socket hang up». Y un error del socket que llega después de la respuesta entera ya no cambia nada.
    let respondio = false;
    const pedido = request({ host: hostname, port, path: ruta, method: metodo, headers: cabeceras, agent: false }, (respuesta) => {
      const trozos = [];
      respuesta.on('data', (trozo) => trozos.push(trozo));
      respuesta.on('error', (error) => respondio || fallo(error));
      respuesta.on('end', () => {
        respondio = true;
        listo({ status: respuesta.statusCode, cabeceras: respuesta.headers, texto: Buffer.concat(trozos).toString('utf8') });
      });
    });
    pedido.on('error', (error) => respondio || fallo(error));
    pedido.end(cuerpo);
  });
}

// El cuerpo, para guardarlo: el JSON leído, el texto tal cual, y de una página HTML solo que lo es. El HTML
// es de las pantallas, que el rediseño cambia a propósito; su status y sus cabeceras sí se comparan.
function cuerpoDe(tipo, texto) {
  if (tipo?.startsWith('application/json')) return JSON.parse(texto);
  if (tipo?.startsWith('text/html')) return '(una página HTML)';
  return texto;
}

const cabecerasDe = (cabeceras) => Object.fromEntries(CABECERAS.map((nombre) => [nombre, cabeceras[nombre] ?? null]));

// Firma un aviso como la API. fecha: la de la firma (por omisión, ahora; el ERP solo acepta 5 minutos).
function firmado(sdk, aviso, secreto, fecha) {
  const cuerpo = JSON.stringify(aviso);
  return { cuerpo, cabeceras: { 'Content-Type': 'application/json', ...sdk.webhooks.firmar(cuerpo, secreto, fecha) } };
}

const certificacionFinalizada = (bytes) => ({
  evento: 'certificacion.finalizada',
  prueba: true,
  id: '0f8fad5b-d9cb-469f-a165-70867728950e',
  fecha: '2026-11-14T15:04:05-03:00',
  rut: USUARIO,
  resolucion: { numero: 80, fecha: '2026-11-13' },
  respaldo: {
    estado: 'listo',
    url: `https://api.enrolamiento.cl/v1/respaldos/${ID_DEL_RESPALDO}/descargar`,
    documentos: { emitidos: 20, recibidos: 10, faltantes: 0 },
    completo_hasta: '2026-11-13',
    bytes,
    catalogo: 'normalizado',
    disponible_hasta: '2026-11-21',
  },
});

// --- Los pedidos -------------------------------------------------------------------------------------

// Corre todos los pedidos contra la versión de `raiz` (la URL de su carpeta mini-erp/, con / al final) y
// devuelve una lista de { caso, pedido, status, cabeceras, cuerpo, api }, ya normalizada. `api` es lo que
// el ERP le pidió a la API falsa en ese caso (vacío si nada).
export async function registrarIntegracion(raiz) {
  const m = await cargar(raiz);
  const api = await apiFalsa();
  const registro = [];
  const abiertos = [];
  const armar = async (opciones) => {
    const erp = await armarErp(m, api, opciones);
    abiertos.push(erp);
    return erp;
  };

  // Un pedido, anotado con su nombre. origen: 'propio', 'ajeno' o ninguno (curl).
  async function caso(nombre, erp, metodo, ruta, { origen = null, cabeceras = {}, cuerpo, mostrarCuerpo = true } = {}) {
    const conOrigen = origen === 'propio' ? { Origin: erp.origen } : origen === 'ajeno' ? { Origin: 'http://otro.test' } : {};
    api.pedidos();
    const respuesta = await pedir(erp.origen, metodo, ruta, { cabeceras: { ...conOrigen, ...cabeceras }, cuerpo });
    registro.push({
      caso: nombre,
      pedido: { metodo, ruta, origen, ...(mostrarCuerpo ? {} : { cuerpo: `(${Buffer.byteLength(cuerpo)} bytes)` }) },
      status: respuesta.status,
      cabeceras: cabecerasDe(respuesta.cabeceras),
      cuerpo: cuerpoDe(respuesta.cabeceras['content-type'], respuesta.texto),
      api: api.pedidos(),
    });
  }

  // Espera a que el receptor termine lo que hace después de responder (descargar e importar).
  async function hastaQueNoImporte(erp) {
    for (let i = 0; i < 500 && erp.almacen.estado().fase === 'importando'; i += 1) await new Promise((listo) => setTimeout(listo, 10));
  }

  try {
    // GET /estado en cada fase del almacén, en modo prueba (con la salida del simulador) y en modo real.
    {
      const erp = await armar({ simulador: simuladorFalso() });
      await caso('estado: vacío', erp, 'GET', '/estado');
      erp.almacen.anotar({ fase: 'esperando' });
      await caso('estado: esperando', erp, 'GET', '/estado');
      erp.almacen.anotar({ fase: 'esperando', detalle: 'El respaldo sigue armándose: llega en el aviso respaldo.finalizado.' });
      await caso('estado: esperando, con detalle', erp, 'GET', '/estado');
      erp.almacen.anotar({ fase: 'importando', respaldoId: ID_DEL_RESPALDO });
      await caso('estado: importando', erp, 'GET', '/estado');
      erp.almacen.anotar({ fase: 'error', detalle: DETALLE_CON_DIRECCION });
      await caso('estado: error, sin la dirección del detalle', erp, 'GET', '/estado');
      await erp.importar();
      erp.almacen.anotar({ fase: 'listo', detalle: 'Respaldo importado: 20 ventas y 10 compras.' });
      await caso('estado: listo', erp, 'GET', '/estado');
    }
    {
      const erp = await armar();
      await erp.importar();
      await caso('estado: con datos y sin estado anotado', erp, 'GET', '/estado');
    }
    {
      const erp = await armar({ env: { MINI_ERP_MODO: 'real', MINI_ERP_RUT: '22222222-2' } });
      await caso('estado: modo real, sin la simulación', erp, 'GET', '/estado');
      erp.almacen.anotar({ fase: 'esperando' });
      await caso('estado: modo real, esperando', erp, 'GET', '/estado');
    }

    // POST /simular: en modo prueba, con el simulador falso; en modo real no existe.
    {
      const simulador = simuladorFalso();
      const erp = await armar({ simulador });
      await caso('simular: desde otro sitio', erp, 'POST', '/simular', { origen: 'ajeno' });
      await caso('simular: empieza', erp, 'POST', '/simular', { origen: 'propio' });
      await caso('simular: estado mientras corre', erp, 'GET', '/estado');
      await caso('simular: ya corre', erp, 'POST', '/simular');
      simulador.terminar();
      await caso('simular: estado al terminar', erp, 'GET', '/estado');
      await caso('simular: por GET no existe', erp, 'GET', '/simular');
    }
    {
      const erp = await armar({ env: { MINI_ERP_MODO: 'real', MINI_ERP_RUT: '22222222-2' } });
      await caso('simular: modo real, no existe', erp, 'POST', '/simular', { origen: 'propio' });
    }

    // POST /sesion: lo que llega al navegador y lo que se le pide a la API.
    {
      const erp = await armar({ simulador: simuladorFalso() });
      api.responder('exito');
      await caso('sesión: éxito', erp, 'POST', '/sesion');
      await caso('sesión: estado después', erp, 'GET', '/estado');
      await caso('sesión: el navegador no elige el RUT ni el escenario', erp, 'POST', '/sesion?rut=22222222-2&escenario=conflicto', {
        origen: 'propio',
        cabeceras: { 'Content-Type': 'application/json' },
        cuerpo: JSON.stringify({ rut: '22222222-2' }),
      });
      await caso('sesión: renovar, sin escenario', erp, 'POST', '/sesion?seguir=1', { origen: 'propio' });
      await caso('sesión: desde otro sitio', erp, 'POST', '/sesion', { origen: 'ajeno' });
      await caso('sesión: por GET no existe', erp, 'GET', '/sesion');
      api.responder('rechaza_credenciales');
      await caso('sesión: credenciales rechazadas', erp, 'POST', '/sesion', { origen: 'propio' });
      api.responder('widget_no_habilitado');
      await caso('sesión: widget no habilitado', erp, 'POST', '/sesion', { origen: 'propio' });
      api.responder('otro_codigo');
      await caso('sesión: otro error de la API', erp, 'POST', '/sesion', { origen: 'propio' });
      api.responder('exito');
    }
    {
      const erp = await armar({ env: { ENROLAMIENTO_USUARIO: '', ENROLAMIENTO_APIKEY: '' } });
      await caso('sesión: sin credenciales', erp, 'POST', '/sesion', { origen: 'propio' });
      await caso('sesión: sin credenciales, el estado no cambia', erp, 'GET', '/estado');
    }
    {
      const erp = await armar({ env: { MINI_ERP_MODO: 'real', MINI_ERP_RUT: '22222222-2' } });
      await caso('sesión: modo real', erp, 'POST', '/sesion', { origen: 'propio' });
    }
    {
      const erp = await armar({ env: { MINI_ERP_MODO: 'real', MINI_ERP_RUT: '22222222-3' } });
      await caso('sesión: modo real sin un RUT válido', erp, 'POST', '/sesion', { origen: 'propio' });
    }

    // POST /webhooks/<ruta>: la firma, el tope y lo que el aviso deja en /estado.
    {
      const erp = await armar({ simulador: simuladorFalso() });
      erp.almacen.anotar({ fase: 'esperando' });
      const prueba = { evento: 'prueba', id: '0f8fad5b-d9cb-469f-a165-000000000999', fecha: '2026-11-28T15:04:05-03:00' };
      await caso('aviso: firma válida, evento de prueba', erp, 'POST', '/webhooks/certificacion', firmado(m.sdk, prueba, SECRETO));
      await caso('aviso: firma de otro secreto', erp, 'POST', '/webhooks/certificacion', firmado(m.sdk, prueba, 'otro-secreto-de-prueba'));
      const conFirmaCambiada = firmado(m.sdk, prueba, SECRETO);
      await caso('aviso: cuerpo cambiado después de firmar', erp, 'POST', '/webhooks/certificacion', {
        ...conFirmaCambiada,
        cuerpo: conFirmaCambiada.cuerpo.replace('prueba', 'pruebo'),
      });
      await caso('aviso: firma vencida', erp, 'POST', '/webhooks/certificacion', firmado(m.sdk, prueba, SECRETO, '2026-01-01T00:00:00.000Z'));
      await caso('aviso: sin firma', erp, 'POST', '/webhooks/certificacion', { cabeceras: { 'Content-Type': 'application/json' }, cuerpo: JSON.stringify(prueba) });
      await caso('aviso: cuerpo enorme', erp, 'POST', '/webhooks/certificacion', {
        cabeceras: { 'Content-Type': 'application/json' },
        cuerpo: 'x'.repeat(m.notices.TOPE_DEL_AVISO + 1),
        mostrarCuerpo: false,
      });
      await caso('aviso: una ruta que no existe', erp, 'POST', '/webhooks/otra', firmado(m.sdk, prueba, SECRETO));
      await caso('aviso: por GET no existe', erp, 'GET', '/webhooks/certificacion');
      await caso('aviso: estado sin cambios', erp, 'GET', '/estado');

      const aviso = certificacionFinalizada(m.ejemplo.length);
      await caso('aviso: certificacion.finalizada con el respaldo listo', erp, 'POST', '/webhooks/certificacion', firmado(m.sdk, aviso, SECRETO));
      await hastaQueNoImporte(erp);
      await caso('aviso: estado al terminar de importar', erp, 'GET', '/estado');
      await caso('aviso: la misma entrega otra vez', erp, 'POST', '/webhooks/certificacion', firmado(m.sdk, aviso, SECRETO));
      const respaldo = { evento: 'respaldo.finalizado', prueba: true, id: '0f8fad5b-d9cb-469f-a165-70867728950f', fecha: aviso.fecha, rut: USUARIO, respaldo: aviso.respaldo };
      await caso('aviso: respaldo.finalizado del mismo respaldo', erp, 'POST', '/webhooks/respaldo', firmado(m.sdk, respaldo, SECRETO_RESPALDO));
      await hastaQueNoImporte(erp);
      await caso('aviso: estado después de las dos rutas', erp, 'GET', '/estado');
      registro.push({ caso: 'aviso: lo que se descargó', descargas: [...erp.descargas] });
    }
    {
      const erp = await armar({ env: { ENROLAMIENTO_WEBHOOK_SECRETO: '', ENROLAMIENTO_WEBHOOK_SECRETO_RESPALDO: '' } });
      const prueba = { evento: 'prueba', id: '0f8fad5b-d9cb-469f-a165-000000000998', fecha: '2026-11-28T15:04:05-03:00' };
      await caso('aviso: sin el secreto de certificación', erp, 'POST', '/webhooks/certificacion', firmado(m.sdk, prueba, SECRETO));
      await caso('aviso: sin el secreto de respaldo, la ruta no existe', erp, 'POST', '/webhooks/respaldo', firmado(m.sdk, prueba, SECRETO_RESPALDO));
    }
    {
      const erp = await armar({ env: { MINI_ERP_MODO: 'real', MINI_ERP_RUT: '22222222-2', ENROLAMIENTO_WEBHOOK_SECRETO: '' } });
      const prueba = { evento: 'prueba', id: '0f8fad5b-d9cb-469f-a165-000000000997', fecha: '2026-11-28T15:04:05-03:00' };
      await caso('aviso: modo real sin el secreto de certificación', erp, 'POST', '/webhooks/certificacion', firmado(m.sdk, prueba, SECRETO));
    }

    // /reiniciar: por GET no borra; por POST, solo desde el propio ERP (o curl).
    {
      const erp = await armar();
      await erp.importar();
      erp.almacen.anotar({ fase: 'listo', detalle: 'Respaldo importado: 20 ventas y 10 compras.' });
      await caso('reiniciar: por GET', erp, 'GET', '/reiniciar');
      await caso('reiniciar: desde otro sitio', erp, 'POST', '/reiniciar', { origen: 'ajeno' });
      await caso('reiniciar: estado sin borrar', erp, 'GET', '/estado');
      await caso('reiniciar: desde el propio ERP', erp, 'POST', '/reiniciar', { origen: 'propio' });
      await caso('reiniciar: estado después', erp, 'GET', '/estado');
      await erp.importar();
      await caso('reiniciar: sin Origin, como curl', erp, 'POST', '/reiniciar');
      await caso('reiniciar: estado después de curl', erp, 'GET', '/estado');
    }
  } finally {
    for (const erp of abiertos) await erp.cerrar();
    await api.cerrar();
  }
  return normalizar(registro);
}

// --- Ayudas ------------------------------------------------------------------------------------------

async function escuchar(servidor) {
  await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo));
  return `http://127.0.0.1:${servidor.address().port}`;
}

async function cerrar(servidor) {
  servidor.closeAllConnections();
  await new Promise((listo) => servidor.close(listo));
}

// node mini-erp/testing/integracion.mjs <carpeta mini-erp/ de la versión de referencia>: guarda sus respuestas.
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const carpeta = process.argv[2];
  if (!carpeta) {
    console.error('Uso: node mini-erp/testing/integracion.mjs <carpeta mini-erp/ de la versión de referencia>');
    process.exit(2);
  }
  const registro = await registrarIntegracion(pathToFileURL(`${resolve(carpeta)}/`));
  await writeFile(GUARDADAS, `${JSON.stringify(registro, null, 2)}\n`);
  console.log(`${registro.length} respuestas guardadas en ${GUARDADAS.pathname}`);
}
