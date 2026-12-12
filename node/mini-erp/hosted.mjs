// El Mini ERP, alojado: el mismo ERP de server.mjs, para muchos clientes a la vez. Es el que corre en
// «Portabilidad en vivo», la prueba de la Portabilidad con empresas reales.
//
//   npm run mini-erp:alojado        (node --env-file=.env mini-erp/hosted.mjs)
//
// Quien integra no necesita este archivo: su sistema ya sabe quién es el usuario y cuál es su empresa. Acá se
// resuelve eso mismo para la demostración, y nada más:
//
//   - quién es el cliente: entra desde el portal de Enrolamiento con un pase de un solo uso (GET /entrar),
//     que se cambia por una llave de la prueba. Queda una sesión en una cookie HttpOnly;
//   - cuál es la empresa: la elige en /empresas. Cada empresa de cada cliente tiene su propio ERP (app.mjs),
//     con su carpeta de datos;
//   - a quién le llega un aviso: POST /webhooks/enrolamiento/<id del cliente>, firmado con su secreto.
//
// Crear la sesión del widget, recibir el aviso, descargar el respaldo e importarlo es el código de siempre:
// app.mjs, notices.mjs e import.mjs. Este archivo no tiene una copia de nada de eso.
//
// En el disco (MINI_ERP_DATOS) queda, por cliente, su llave y su secreto de avisos (cliente.json, solo para
// este usuario del sistema) y lo importado de cada empresa. Las sesiones viven en memoria: al reiniciar, el
// cliente vuelve a entrar desde el portal. Nunca se escribe en un log el pase, la llave ni el secreto.

import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { crearErp, cspDe, json, redirigir, responderError, servirPublico, texto } from './app.mjs';
import { leerConfig, leerRut } from './config.mjs';
import { paginaEmpresas, paginaEntrar, paginaSinSesion } from './hosted-views.mjs';
import { crearReceptor, leerCuerpo } from './notices.mjs';
import { abrirAlmacen } from './store.mjs';
import { canjear, estado as estadoDeLaPrueba, sesionesDelTrial } from './trial.mjs';
import { hojaDeMarca } from './views.mjs';

const base = leerConfig(process.env);

// El origen público del ERP, sin barra final: https://su-dominio. De ahí salen el Host que se acepta, el
// Origin de los POST y la dirección de los avisos.
const origen = leerOrigen(process.env.MINI_ERP_ORIGEN);
if (origen === null) {
  console.error('Falta MINI_ERP_ORIGEN: el origen público del ERP alojado, por ejemplo https://erp.ejemplo.cl.');
  process.exit(1);
}
const HOST = new URL(origen).host;
const AVISOS = `${origen}/webhooks/enrolamiento/`;
const RUTA_DE_AVISOS = /^\/webhooks\/enrolamiento\/([0-9a-f]{32})$/;

const COOKIE = '__Host-erp';
const HORAS_DE_SESION = 12;
// Cuántas empresas puede tener abiertas un cliente en este ERP: la prueba ampara menos.
const TOPE_DE_EMPRESAS = 10;
const TOPE_DEL_FORMULARIO = 4096;

// En cada página: el navegador no la guarda, no la deja enmarcar y no manda de dónde viene.
const CABECERAS = {
  'Cache-Control': 'no-store',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000',
};

// Lo que se sirve sin sesión: lo que necesita la página de entrada.
const PUBLICOS = {
  '/public/app.css': ['./public/app.css', 'text/css; charset=utf-8'],
  '/public/entrar.js': ['./public/entrar.js', 'text/javascript; charset=utf-8'],
};

function leerOrigen(valor) {
  try {
    const url = new URL(valor);
    const local = ['127.0.0.1', 'localhost'].includes(url.hostname);
    return (url.protocol === 'https:' || (url.protocol === 'http:' && local)) && url.username === '' && url.password === '' ? url.origin : null;
  } catch {
    return null;
  }
}

const html = (respuesta, status, contenido) =>
  respuesta
    .writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': cspDe(base), 'X-Content-Type-Options': 'nosniff', ...CABECERAS })
    .end(contenido);

// --- Los clientes: { id, llave, secreto }. En memoria y en su cliente.json.

const clientes = new Map();
const carpetaDe = (id) => join(base.datos, id);

function guardarCliente(cliente) {
  mkdirSync(carpetaDe(cliente.id), { recursive: true });
  const archivo = join(carpetaDe(cliente.id), 'cliente.json');
  // Entero o nada, y solo para este usuario del sistema: tiene la llave y el secreto.
  writeFileSync(`${archivo}.tmp`, JSON.stringify(cliente), { mode: 0o600 });
  renameSync(`${archivo}.tmp`, archivo);
  clientes.set(cliente.id, cliente);
}

function clienteDe(id) {
  if (clientes.has(id)) return clientes.get(id);
  try {
    const leido = JSON.parse(readFileSync(join(carpetaDe(id), 'cliente.json'), 'utf8'));
    if (leido?.id !== id || typeof leido.llave !== 'string' || typeof leido.secreto !== 'string') return null;
    clientes.set(id, { id, llave: leido.llave, secreto: leido.secreto });
    return clientes.get(id);
  } catch {
    return null;
  }
}

// Los RUT que el cliente ya abrió en este ERP: sus carpetas.
function empresasDe(cliente) {
  try {
    return readdirSync(carpetaDe(cliente.id)).filter((nombre) => leerRut(nombre) === nombre && statSync(join(carpetaDe(cliente.id), nombre)).isDirectory());
  } catch {
    return [];
  }
}

// --- Un ERP por empresa de cada cliente, armado la primera vez que se pide.

const erps = new Map();

function erpDe(cliente, rut) {
  const clave = `${cliente.id}/${rut}`;
  if (!erps.has(clave)) {
    const config = {
      ...base,
      modo: 'real',
      rut,
      // Los dos eventos llegan a la misma dirección, con el mismo secreto.
      secretoCertificacion: cliente.secreto,
      secretoRespaldo: cliente.secreto,
      datos: join(carpetaDe(cliente.id), rut),
    };
    const almacen = abrirAlmacen(config.datos);
    const receptor = crearReceptor({ config, almacen, credenciales: { llaveDelTrial: cliente.llave } });
    const erp = crearErp({
      config,
      almacen,
      receptor,
      sesiones: sesionesDelTrial({ urlBase: base.urlBase, llave: cliente.llave }),
      origenes: [origen],
      exigirOrigen: true,
      cabeceras: CABECERAS,
    });
    erps.set(clave, { erp, receptor });
  }
  return erps.get(clave);
}

// Al volver a entrar cambian la llave y el secreto: los ERP del cliente se arman de nuevo con los nuevos.
function olvidarErps(cliente) {
  for (const clave of [...erps.keys()]) if (clave.startsWith(`${cliente.id}/`)) erps.delete(clave);
}

// Verifica la firma de un aviso sin procesarlo: el receptor de siempre, para una empresa que no existe.
const soloFirma = (cliente) =>
  crearReceptor({
    config: { ...base, modo: 'real', rut: null, secretoCertificacion: cliente.secreto, secretoRespaldo: cliente.secreto },
    almacen: { estado: () => ({ fase: 'vacio', detalle: null, respaldoId: null }), anotar() {} },
    credenciales: {},
  });

// --- Las sesiones del navegador: { cliente, rut, vence }, en memoria.

const sesiones = new Map();

function sesionDe(pedido) {
  const cookie = (pedido.headers.cookie ?? '')
    .split(';')
    .map((par) => par.trim())
    .find((par) => par.startsWith(`${COOKIE}=`));
  const sid = cookie?.slice(COOKIE.length + 1) ?? '';
  const sesion = sesiones.get(sid);
  if (!sesion) return null;
  if (sesion.vence <= Date.now() || clienteDe(sesion.cliente) === null) {
    sesiones.delete(sid);
    return null;
  }
  return { sid, ...sesion };
}

const cookieDe = (sid, segundos) => `${COOKIE}=${sid}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${segundos}`;

const delPropioErp = (pedido) => pedido.headers.origin === origen;

// --- Las rutas propias.

// POST /entrar { pase }: cambia el pase por la llave y abre la sesión.
async function entrar(pedido, respuesta) {
  if (!delPropioErp(pedido)) return json(respuesta, 403, { error: 'OTRO_ORIGEN' });
  const cuerpo = await leerCuerpo(pedido, TOPE_DEL_FORMULARIO);
  let pase = null;
  try {
    pase = JSON.parse(cuerpo?.toString('utf8') ?? 'null')?.pase ?? null;
  } catch {
    pase = null;
  }
  const canje = await canjear(base.urlBase, pase);
  if (canje === null) return json(respuesta, 401, { error: 'PASE_INVALIDO' });
  // El cliente se reconoce por su dirección de avisos, que no cambia de una entrada a la otra.
  const id = canje.webhooks?.url.startsWith(AVISOS) ? canje.webhooks.url.slice(AVISOS.length) : '';
  if (!/^[0-9a-f]{32}$/.test(id)) return json(respuesta, 502, { error: 'SIN_AVISOS' });

  const cliente = { id, llave: canje.llave, secreto: canje.webhooks.secreto };
  guardarCliente(cliente);
  olvidarErps(cliente);

  const sid = randomBytes(32).toString('base64url');
  sesiones.set(sid, { cliente: id, rut: null, vence: Date.now() + HORAS_DE_SESION * 3_600_000 });
  respuesta.setHeader('Set-Cookie', cookieDe(sid, HORAS_DE_SESION * 3600));
  json(respuesta, 200, { ok: true });
}

async function verEmpresas(respuesta, sesion, status = 200, aviso = null) {
  const cliente = clienteDe(sesion.cliente);
  let estado = null;
  try {
    estado = await estadoDeLaPrueba(base.urlBase, cliente.llave);
  } catch {
    estado = null;
  }
  html(respuesta, status, paginaEmpresas(base, { estado, locales: empresasDe(cliente), actual: sesion.rut, aviso }));
}

// POST /empresas (rut): elige la empresa de esta sesión. El lugar de la prueba lo decide la API al crear la
// sesión del widget, no este ERP.
async function elegirEmpresa(pedido, respuesta, sesion) {
  if (!delPropioErp(pedido)) return texto(respuesta, 403, 'Solo se elige la empresa desde el propio ERP.');
  const cuerpo = await leerCuerpo(pedido, TOPE_DEL_FORMULARIO);
  const rut = leerRut(new URLSearchParams(cuerpo?.toString('utf8') ?? '').get('rut'));
  if (rut === null) return verEmpresas(respuesta, sesion, 400, 'Ese RUT no es válido. Escríbalo con guion y dígito verificador, por ejemplo 12345678-5.');
  const cliente = clienteDe(sesion.cliente);
  const locales = empresasDe(cliente);
  if (!locales.includes(rut) && locales.length >= TOPE_DE_EMPRESAS) return verEmpresas(respuesta, sesion, 409, 'Ya abrió el máximo de empresas en esta demostración.');
  erpDe(cliente, rut);
  sesiones.get(sesion.sid).rut = rut;
  redirigir(respuesta, '/');
}

function salir(pedido, respuesta, sesion) {
  if (!delPropioErp(pedido)) return texto(respuesta, 403, 'Solo se sale desde el propio ERP.');
  if (sesion) sesiones.delete(sesion.sid);
  respuesta.setHeader('Set-Cookie', cookieDe('', 0));
  redirigir(respuesta, '/entrar');
}

// POST /webhooks/enrolamiento/<id>: el aviso de un cliente. Primero la firma; después, a cada empresa suya,
// que lo ignora si el RUT no es el de ella.
async function recibirAviso(pedido, respuesta, id) {
  const cliente = clienteDe(id);
  if (cliente === null) {
    pedido.resume();
    return json(respuesta, 404, { error: 'NO_EXISTE' });
  }
  const cuerpo = await leerCuerpo(pedido);
  if (cuerpo === null) {
    respuesta.on('finish', () => pedido.destroy());
    return json(respuesta, 413, { error: 'AVISO_DEMASIADO_GRANDE' });
  }
  const firma = soloFirma(cliente).recibir('/webhooks/certificacion', cuerpo, pedido.headers);
  json(respuesta, firma.status, firma.cuerpo);
  if (firma.status !== 200) return;
  for (const rut of empresasDe(cliente)) {
    erpDe(cliente, rut)
      .receptor.recibir('/webhooks/certificacion', cuerpo, pedido.headers)
      .despues?.catch((error) => console.error(error));
  }
}

const servidor = createServer(async (pedido, respuesta) => {
  const url = new URL(pedido.url, 'http://localhost');
  const ruta = `${pedido.method} ${url.pathname}`;
  try {
    if (ruta === 'GET /salud') return texto(respuesta, 200, 'ok', { 'Cache-Control': 'no-store' });
    // Los avisos se verifican por su firma, vengan con el Host que vengan.
    const aviso = pedido.method === 'POST' ? RUTA_DE_AVISOS.exec(url.pathname) : null;
    if (aviso) return await recibirAviso(pedido, respuesta, aviso[1]);
    if (pedido.headers.host?.toLowerCase() !== HOST) {
      pedido.resume();
      return texto(respuesta, 403, `Abra el ERP en ${origen}.`);
    }

    if (ruta === 'GET /entrar') return html(respuesta, 200, paginaEntrar(base));
    if (ruta === 'POST /entrar') return await entrar(pedido, respuesta);
    if (pedido.method === 'GET' && Object.hasOwn(PUBLICOS, url.pathname)) return await servirPublico(respuesta, PUBLICOS[url.pathname]);
    if (ruta === 'GET /marca.css') {
      return respuesta.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' }).end(hojaDeMarca(base.marca));
    }

    // De acá en adelante, solo con sesión.
    const sesion = sesionDe(pedido);
    if (ruta === 'POST /salir') return salir(pedido, respuesta, sesion);
    if (sesion === null) {
      pedido.resume();
      return pedido.method === 'GET' ? html(respuesta, 401, paginaSinSesion(base)) : json(respuesta, 401, { error: 'SIN_SESION', mensaje: 'Entre desde el portal de Enrolamiento.' });
    }
    if (ruta === 'GET /empresas') return await verEmpresas(respuesta, sesion);
    if (ruta === 'POST /empresas') return await elegirEmpresa(pedido, respuesta, sesion);
    // Las rutas de avisos de una máquina no existen acá: los avisos llegan a /webhooks/enrolamiento/<id>.
    if (url.pathname.startsWith('/webhooks/')) {
      pedido.resume();
      return json(respuesta, 404, { error: 'NO_EXISTE' });
    }
    if (sesion.rut === null) {
      pedido.resume();
      return pedido.method === 'GET' ? redirigir(respuesta, '/empresas') : json(respuesta, 409, { error: 'SIN_EMPRESA', mensaje: 'Elija primero la empresa.' });
    }
    // El ERP de esa empresa de ese cliente: las mismas rutas que en una máquina.
    await erpDe(clienteDe(sesion.cliente), sesion.rut).erp.atender(pedido, respuesta, url);
  } catch (error) {
    responderError(respuesta, error);
  }
});

const escucha = process.env.MINI_ERP_ESCUCHA || '127.0.0.1';
servidor.listen(base.puerto, escucha, () => console.log(`${base.marca.nombre}, alojado en ${origen} (escuchando en ${escucha}:${base.puerto})`));
