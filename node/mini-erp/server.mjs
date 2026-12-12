// El Mini ERP: un software ficticio que trae los datos de la empresa con el widget de Portabilidad.
//
//   npm run mini-erp        (node --env-file=.env mini-erp/server.mjs)
//
// Este archivo arranca el servidor de una máquina: lee el .env y arma un ERP para su empresa. Las rutas y
// las cabeceras están en app.mjs, lo que se lee del entorno en config.mjs, el HTML de cada pantalla en
// views.mjs, los avisos en notices.mjs y lo importado en store.mjs.

import { createServer } from 'node:http';
import Enrolamiento from 'enrolamiento';
import { crearErp, responderError, texto } from './app.mjs';
import { leerConfig, leerCredenciales } from './config.mjs';
import { crearReceptor } from './notices.mjs';
import { crearSimulador } from './simulate.mjs';
import { abrirAlmacen } from './store.mjs';

const config = leerConfig(process.env);

// Lee ENROLAMIENTO_USUARIO y ENROLAMIENTO_APIKEY del entorno. La APIKey no sale de este proceso.
const enrolamiento = new Enrolamiento({ urlBase: config.urlBase });

// Lo importado del respaldo: en su sistema, su base de datos. Uno solo por proceso, para las
// pantallas y para el receptor de los avisos.
const almacen = abrirAlmacen(config.datos);
// Las mismas credenciales, para pedir la URL firmada del respaldo que trae el aviso.
const receptor = crearReceptor({ config, almacen, credenciales: leerCredenciales(process.env) });
// «Simular el aviso» corre el CLI del paquete con el entorno de este proceso. Solo en modo prueba.
const simulador = config.modo === 'prueba' ? crearSimulador({ config }) : null;

// Un formulario de otro sitio puede apuntar a este puerto. El navegador manda su Origin en un POST:
// se acepta sin Origin (curl) o con el del propio ERP, nada más (app.mjs).
const ORIGENES_PROPIOS = [`http://localhost:${config.puerto}`, `http://127.0.0.1:${config.puerto}`];

// A qué nombre se le pidió la página. El ERP se abre solo como localhost o 127.0.0.1, con su puerto. Otro
// Host es un túnel o una página que hace DNS rebinding: un nombre suyo que apunta a 127.0.0.1. Desde un Host
// ajeno pasa solo POST /webhooks/*, que se verifica por su firma; lo demás ve 403. Por eso el túnel no
// necesita filtrar rutas.
const HOSTS_PROPIOS = [`localhost:${config.puerto}`, `127.0.0.1:${config.puerto}`];
const esUnAviso = (pedido, url) => pedido.method === 'POST' && url.pathname.startsWith('/webhooks/');
const conHostPropio = (pedido) => HOSTS_PROPIOS.includes(pedido.headers.host?.toLowerCase());

const erp = crearErp({
  config,
  almacen,
  receptor,
  simulador,
  // El SDK crea la sesión con su usuario y su APIKey.
  sesiones: { crear: (parametros) => enrolamiento.portabilidad.sesiones(parametros) },
  origenes: ORIGENES_PROPIOS,
});

const servidor = createServer(async (pedido, respuesta) => {
  const url = new URL(pedido.url, 'http://localhost');
  try {
    // Los avisos llegan con el Host del túnel y se verifican por su firma. Todo lo demás, solo con el del ERP.
    if (!esUnAviso(pedido, url) && !conHostPropio(pedido)) {
      pedido.resume();
      return texto(respuesta, 403, `Abra el ERP en http://localhost:${config.puerto}.`);
    }
    await erp.atender(pedido, respuesta, url);
  } catch (error) {
    responderError(respuesta, error);
  }
});

// Solo en esta máquina: el ERP de ejemplo no se expone a la red. En modo real, el aviso llega por un
// túnel que apunta a este puerto.
servidor.listen(config.puerto, '127.0.0.1', () =>
  console.log(`${config.marca.nombre}: abra http://localhost:${config.puerto} (escuchando en 127.0.0.1:${config.puerto}, modo ${config.modo})`),
);
