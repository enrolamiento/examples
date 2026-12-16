// Las rutas del Mini ERP: las pantallas, la sesión del widget, los avisos y los documentos.
//
// crearErp arma un ERP para UNA empresa: recibe su configuración, su almacén, su receptor de avisos y quién
// crea las sesiones, y devuelve `atender`. server.mjs lo arma con lo del .env y lo pone a escuchar.
//
// Acá no se lee process.env ni se decide quién es el usuario: eso lo resuelve quien llama. En su sistema,
// quien llama sabe qué usuario inició sesión y cuál es su empresa.

import { readFile } from 'node:fs/promises';
import { ErrorDeApi, ErrorDeAutenticacion, ErrorDeConfiguracion } from 'enrolamiento';
import { SIN_RUT } from './config.mjs';
import { escribirCsv } from './csv.mjs';
import { leerCuerpo } from './notices.mjs';
import { crearConsultas } from './queries.mjs';
import { sinDirecciones } from './simulate.mjs';
import { FORMA_DEL_ID } from './store.mjs';
import {
  claveDeFicha,
  columnasCsv,
  hojaDeMarca,
  hrefDeFicha,
  mensajeEnClaro,
  paginaBuscar,
  paginaContrapartes,
  paginaDocumento,
  paginaDocumentos,
  paginaFichaContraparte,
  paginaFichaProducto,
  paginaInicio,
  paginaNoEncontrada,
  paginaProductos,
  paginaConfiguracion,
  paginaRecorrido,
} from './views.mjs';

// Los únicos archivos que se sirven de public/: una lista, no una carpeta abierta.
const PUBLICOS = {
  '/public/app.css': ['./public/app.css', 'text/css; charset=utf-8'],
  '/public/journey.js': ['./public/journey.js', 'text/javascript; charset=utf-8'],
  '/public/ui.js': ['./public/ui.js', 'text/javascript; charset=utf-8'],
};

// Cuántos resultados por grupo: pocos en el diálogo de ui.js, que se recorre con flechas; más en la
// página, que se lee.
const TOPE_DEL_DIALOGO = 5;
const TOPE_DE_LA_PAGINA = 20;

// Lo propio, más el script y el iframe del widget. 'self' en frame-src es para el PDF de los
// documentos, que se sirve desde este mismo origen. Sin 'unsafe-inline': las páginas no lo necesitan.
export const cspDe = (config) => `default-src 'self'; script-src 'self' ${config.widget}; frame-src 'self' ${config.widget}; object-src 'none'`;

// Si el inicio muestra el cartel «Llegó tu empresa»: solo con un único llego=1, exacto, y con el aviso en
// listo. Otro valor (llego=0, llego=true, llego=1 repetido o junto a otro) no es el del recorrido. Y con el
// aviso en otra fase el cartel mentiría: «importando» o «esperando» con datos es un respaldo nuevo que aún no
// está, y «error» es uno que no llegó; lo que se ve son los datos de antes. Sin datos, la vista no lo muestra.
export function llegoDelRecorrido(url, estado) {
  const valores = url.searchParams.getAll('llego');
  return valores.length === 1 && valores[0] === '1' && estado?.fase === 'listo';
}

export const json = (respuesta, status, cuerpo) =>
  respuesta
    .writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
    .end(JSON.stringify(cuerpo));

export const texto = (respuesta, status, contenido, cabeceras = {}) =>
  respuesta.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', ...cabeceras }).end(contenido);

export const redirigir = (respuesta, ruta) => respuesta.writeHead(303, { Location: ruta }).end();

// Un archivo de public/, de la lista de quien llama.
export async function servirPublico(respuesta, [archivo, tipo]) {
  const contenido = await readFile(new URL(archivo, import.meta.url));
  respuesta.writeHead(200, { 'Content-Type': tipo, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' }).end(contenido);
}

// config, almacen y receptor: los de la empresa. config.cambiarDeEmpresa: la ruta donde quien aloja el ERP para
// varias empresas deja elegir otra; el menú la enlaza, o no la muestra si no viene. simulador: solo en modo prueba, o null.
// sesiones: { crear(parametros) }, que devuelve la sesión del widget (con su client_secret).
// origenes: los Origin desde los que se aceptan los POST. exigirOrigen: si un POST sin Origin se rechaza
// (un servidor público) o se acepta (su máquina, para curl).
// cabeceras: las que se suman a cada página, o ninguna.
export function crearErp({ config, almacen, receptor, simulador = null, sesiones, origenes, exigirOrigen = false, cabeceras = {} }) {
  const CSP = cspDe(config);
  // La única puerta de las pantallas a los datos: el tablero, los conteos del menú, las listas (filtra,
  // ordena, pagina), las fichas, el documento y el buscador. Arma su índice una vez por juego de datos.
  // El buscador enlaza cada resultado con la misma regla de las fichas que se sirven abajo.
  const consultas = crearConsultas(almacen, { enlaceDeFicha: hrefDeFicha });

  const html = (respuesta, status, contenido) =>
    respuesta
      .writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', ...cabeceras })
      .end(contenido);

  // Una página con datos de la empresa: ni el navegador ni un proxy la guardan. Así, después de «Borrar
  // los datos» o de cerrar la sesión en su sistema, la tecla Atrás no muestra lo que ya no debería verse.
  // Va después de `cabeceras`: quien arma el ERP no la afloja sin querer.
  const conDatos = (respuesta, status, contenido) =>
    respuesta
      .writeHead(status, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': CSP,
        'X-Content-Type-Options': 'nosniff',
        ...cabeceras,
        'Cache-Control': 'no-store',
      })
      .end(contenido);

  // POST /sesion. En su sistema esta ruta exige la sesión de su usuario: quien no inició sesión no pide
  // una. Del pedido solo se mira `seguir`: el navegador no elige el RUT ni el escenario.
  async function crearSesion(pedido, respuesta, url) {
    // Una página de otro sitio no crea sesiones con su APIKey.
    if (!delPropioErp(pedido)) return json(respuesta, 403, { error: 'OTRO_ORIGEN', mensaje: 'Solo se crea la sesión desde el propio ERP.' });
    // Modo real sin MINI_ERP_RUT: no hay empresa para la sesión, y no se le pide nada a la API.
    if (config.rut === null) return json(respuesta, 500, { error: 'SIN_RUT', mensaje: SIN_RUT });
    const sesion = await sesiones.crear(
      config.modo === 'real'
        ? // Una sesión real: la empresa certifica ante el SII y el aviso llega de Enrolamiento.
          { rut: config.rut, prueba: false }
        : {
            rut: config.rut,
            prueba: true,
            // Con escenario, el guion de la empresa empieza de cero. Al renovar una sesión vencida no se
            // manda, y el recorrido sigue donde iba.
            ...(url.searchParams.has('seguir') ? {} : { escenario: 'camino_feliz' }),
          },
    );
    // Hay un recorrido en curso: el receptor espera su aviso. Renovar una sesión no borra lo que ya se sabe.
    if (!url.searchParams.has('seguir') || almacen.estado().fase === 'vacio') almacen.anotar({ fase: 'esperando' });
    // Al navegador va solo el client_secret: vale 60 minutos y sirve solo para esta empresa.
    json(respuesta, 200, { client_secret: sesion.client_secret });
  }

  // POST /webhooks/certificacion y /webhooks/respaldo. Se responde antes de descargar: la API espera
  // 10 segundos y el respaldo tarda más.
  async function recibirAviso(pedido, respuesta, url) {
    const cuerpo = await leerCuerpo(pedido);
    if (cuerpo === null) {
      respuesta.on('finish', () => pedido.destroy());
      json(respuesta, 413, { error: 'AVISO_DEMASIADO_GRANDE' });
      return;
    }
    const { status, cuerpo: salida, despues } = receptor.recibir(url.pathname, cuerpo, pedido.headers);
    json(respuesta, status, salida);
    despues?.catch((error) => console.error(error));
  }

  // Una lista del respaldo, una página de 50 con los filtros, el orden y la página de la query. Lo que
  // llega en la query solo se compara con los valores de la lista (queries.mjs); lo desconocido se ignora.
  // Sin nada importado, lleva al inicio, que es la activación.
  // Las guías no tienen JSON propio: salen de ventas y compras.
  const sinDatos = (nombre) => (nombre === 'guias' ? !consultas.indice().hayDatos : almacen.leer(nombre) === null);
  const lista = (nombre, vista) => (pedido, respuesta, url) => {
    if (sinDatos(nombre)) return redirigir(respuesta, '/');
    conDatos(respuesta, 200, vista(consultas.listar(nombre, url.searchParams), { conteos: consultas.conteos() }));
  };

  // /ventas.csv y las demás: la misma lista, con los mismos filtros y el mismo orden, entera. Se escribe
  // por partes (csv.mjs): una empresa con 20.000 documentos no arma el archivo entero en memoria.
  const csv = (nombre) => async (pedido, respuesta, url) => {
    if (sinDatos(nombre)) return redirigir(respuesta, '/');
    const filas = consultas.todas(nombre, url.searchParams);
    respuesta.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${nombre}.csv"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
    await escribirCsv(respuesta, filas, columnasCsv(nombre));
  };

  // GET /buscar?q=…: la página con lo que calza, por grupo. Con formato=json, el mismo resultado para el
  // diálogo de ui.js. La consulta se compara como texto (search.mjs): nunca forma una expresión regular.
  function buscar(pedido, respuesta, url) {
    const q = url.searchParams.get('q') ?? '';
    if (url.searchParams.get('formato') === 'json') return json(respuesta, 200, consultas.buscar(q, { tope: TOPE_DEL_DIALOGO }));
    const resultado = consultas.buscar(q, { tope: TOPE_DE_LA_PAGINA });
    const hayDatos = consultas.indice().hayDatos;
    conDatos(respuesta, 200, paginaBuscar(config, resultado, { conteos: hayDatos ? consultas.conteos() : null, sugerencias: hayDatos ? sugerencias() : [], hayDatos }));
  }

  // Búsquedas que encuentran algo, para la página sin consulta o sin resultados: el cliente que más
  // compra, el producto más vendido y el folio de la última venta. Salen de los datos, no se inventan.
  function sugerencias() {
    const primero = (libro, params, campo) => consultas.listar(libro, params)?.filas[0]?.[campo];
    const textos = [primero('clientes', { orden: 'monto' }, 'razon_social'), primero('productos', { orden: 'monto' }, 'nombre'), primero('ventas', {}, 'folio')];
    return [...new Set(textos.filter((t) => (typeof t === 'string' && t.trim() !== '') || Number.isFinite(t)).map(String))];
  }

  // Ventas y compras, y la carpeta del almacén donde están sus XML y PDF.
  const SENTIDO_DE = { ventas: 'emitidos', compras: 'recibidos' };
  // /ventas/<id>, /ventas/<id>/pdf y /ventas/<id>/xml; lo mismo en compras.
  const RUTA_DE_DOCUMENTO = /^\/(ventas|compras)\/([^/]+)(?:\/(pdf|xml))?$/;

  // El id llega en la URL tal cual. Solo uno con la forma {RUT}_{TIPO}_{FOLIO}, y que esté en esa lista,
  // llega al almacén: un id con %2F, .. o de la otra lista es 404.
  function servirDocumento(respuesta, libro, id, tipo) {
    const sentido = SENTIDO_DE[libro];
    const documento = FORMA_DEL_ID.test(id) ? almacen.documento(sentido, id) : null;
    if (!documento) return html(respuesta, 404, paginaNoEncontrada(config));
    if (tipo === 'pdf') {
      const pdf = almacen.archivo(sentido, id, 'pdf');
      if (!pdf) return html(respuesta, 404, paginaNoEncontrada(config));
      // nosniff: el navegador lo trata como PDF y nada más, aunque el archivo traiga otra cosa adentro.
      return respuesta
        .writeHead(200, {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `inline; filename="${id}.pdf"`,
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'SAMEORIGIN',
          'Cache-Control': 'no-store',
        })
        .end(pdf);
    }
    if (tipo === 'xml') {
      const xml = almacen.archivo(sentido, id, 'xml');
      if (!xml) return html(respuesta, 404, paginaNoEncontrada(config));
      // Como adjunto: el navegador lo descarga y nunca lo abre como página de este origen.
      return respuesta
        .writeHead(200, {
          'Content-Type': 'application/xml',
          'Content-Disposition': `attachment; filename="${id}.xml"`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        })
        .end(xml);
    }
    const xml = almacen.archivo(sentido, id, 'xml');
    const hayPdf = almacen.archivo(sentido, id, 'pdf') !== null;
    // Sus referencias en los dos sentidos, su contraparte y el producto de cada línea.
    const consulta = consultas.documento(libro, id);
    conDatos(
      respuesta,
      200,
      paginaDocumento(config, libro, consulta?.documento ?? documento, {
        xml,
        hayPdf,
        refiereA: consulta?.refiereA ?? null,
        referidoPor: consulta?.referidoPor ?? [],
        contraparte: consulta?.contraparte ?? null,
        lineas: consulta?.lineas ?? [],
        conteos: consultas.conteos(),
      }),
    );
  }

  // /clientes/<rut>, /proveedores/<rut> y /productos/<código>: un solo tramo después de la lista.
  const RUTA_DE_FICHA = /^\/(clientes|proveedores|productos)\/([^/]+)$/;

  // La clave llega en la URL y solo se compara con las listas ya leídas: nunca forma una ruta de disco.
  // Una que no puede ser una clave (con %2F, .., un RUT sin su forma) es 404 sin consultar nada; una que
  // no está, o que es de la otra lista, también.
  function servirFicha(respuesta, url, cual, crudo) {
    let clave = null;
    try {
      clave = claveDeFicha(cual, decodeURIComponent(crudo));
    } catch {
      // Un % mal formado no es una clave.
    }
    const ficha = clave === null ? null : consultas.ficha(cual, clave, url.searchParams);
    if (!ficha) return html(respuesta, 404, paginaNoEncontrada(config));
    const conteos = consultas.conteos();
    conDatos(respuesta, 200, cual === 'productos' ? paginaFichaProducto(config, ficha, { conteos }) : paginaFichaContraparte(config, cual, ficha, { conteos }));
  }

  // Un formulario de otro sitio puede apuntar a este ERP. El navegador manda su Origin en un POST: se acepta
  // el del propio ERP y, salvo que se exija, un pedido sin Origin (curl).
  const delPropioErp = (pedido) => (pedido.headers.origin === undefined ? !exigirOrigen : origenes.includes(pedido.headers.origin));

  // POST /reiniciar: «Empezar de nuevo». Borra lo importado y el estado del aviso.
  function reiniciar(pedido, respuesta) {
    if (!delPropioErp(pedido)) return texto(respuesta, 403, 'Solo se borran los datos desde el propio ERP.');
    almacen.borrar();
    redirigir(respuesta, '/');
  }

  // POST /simular: «Simular el aviso». Solo existe en modo prueba. Del pedido no se lee nada: ni la query
  // ni el cuerpo llegan al proceso, que corre siempre el mismo comando, de a uno.
  function simular(pedido, respuesta) {
    pedido.resume();
    if (!delPropioErp(pedido)) return texto(respuesta, 403, 'Solo se simula el aviso desde el propio ERP.');
    if (simulador.simular().corriendo) return json(respuesta, 409, { error: 'YA_CORRE', mensaje: 'El aviso ya se está simulando.' });
    json(respuesta, 202, { corriendo: true });
  }

  // GET /estado: en qué va el aviso y, en modo prueba, la salida de «Simular el aviso». La página lo
  // consulta cada 2 segundos. Sin direcciones: ni la URL firmada ni la de la API llegan al navegador.
  function estadoDelAviso(pedido, respuesta, url) {
    const { fase, detalle } = almacen.estado();
    const cuerpo = { fase, detalle: sinDirecciones(detalle) };
    // ?para=pantalla: suma lo mismo en palabras de la empresa, que es lo que pinta journey.js. Sin eso, la respuesta
    // es la de siempre: hay sistemas que la copiaron.
    if (url.searchParams.get('para') === 'pantalla') cuerpo.mensaje = sinDirecciones(mensajeEnClaro({ fase, detalle }));
    if (simulador) cuerpo.simulacion = { corriendo: simulador.corriendo(), ...simulador.salida() };
    json(respuesta, 200, cuerpo);
  }

  const RUTAS = {
    // El inicio va sin guardar aunque esté vacío: muestra lo que hay en el almacén, que cambia. ?anio=
    // elige el año de las cifras (uno sin documentos se ignora) y ?llego=1, al volver del recorrido, el
    // cartel de llegada.
    'GET /': (pedido, respuesta, url) => {
      const estado = almacen.estado();
      return conDatos(
        respuesta,
        200,
        paginaInicio(config, {
          resumen: consultas.resumen({ anio: url.searchParams.get('anio') }),
          estado,
          llego: llegoDelRecorrido(url, estado),
        }),
      );
    },
    // Facturación electrónica: la activación, con el widget. Con datos, el widget se abre solo si se pide (?abrir=1).
    'GET /recorrido': (pedido, respuesta, url) => {
      const { hayDatos } = consultas.indice();
      return conDatos(respuesta, 200, paginaRecorrido(config, { hayDatos, abrir: url.searchParams.get('abrir') === '1', conteos: hayDatos ? consultas.conteos() : null }));
    },
    // Configuración: la empresa, de dónde vinieron sus datos, traerla de nuevo y «Borrar los datos».
    'GET /configuracion': (pedido, respuesta) =>
      conDatos(respuesta, 200, paginaConfiguracion(config, { importacion: consultas.importacion(), estado: almacen.estado(), conteos: consultas.indice().hayDatos ? consultas.conteos() : null })),
    // El navegador pide un ícono por su cuenta. El ERP no tiene uno: 204 y sin un 404 en la consola.
    'GET /favicon.ico': (pedido, respuesta) => respuesta.writeHead(204, { 'Cache-Control': 'max-age=86400' }).end(),
    'GET /marca.css': (pedido, respuesta) =>
      respuesta
        .writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' })
        .end(hojaDeMarca(config.marca)),
    'POST /sesion': crearSesion,
    'POST /webhooks/certificacion': recibirAviso,
    'POST /webhooks/respaldo': recibirAviso,
    'GET /productos': lista('productos', (datos, extras) => paginaProductos(config, datos, extras)),
    'GET /clientes': lista('clientes', (datos, extras) => paginaContrapartes(config, 'clientes', datos, extras)),
    'GET /proveedores': lista('proveedores', (datos, extras) => paginaContrapartes(config, 'proveedores', datos, extras)),
    'GET /ventas': lista('ventas', (datos, extras) => paginaDocumentos(config, 'ventas', datos, extras)),
    'GET /compras': lista('compras', (datos, extras) => paginaDocumentos(config, 'compras', datos, extras)),
    'GET /guias': lista('guias', (datos, extras) => paginaDocumentos(config, 'guias', datos, extras)),
    'GET /productos.csv': csv('productos'),
    'GET /clientes.csv': csv('clientes'),
    'GET /proveedores.csv': csv('proveedores'),
    'GET /ventas.csv': csv('ventas'),
    'GET /compras.csv': csv('compras'),
    'GET /guias.csv': csv('guias'),
    'GET /buscar': buscar,
    'POST /reiniciar': reiniciar,
    // Borrar no va por GET: un enlace o una precarga del navegador no deben poder hacerlo.
    'GET /reiniciar': (pedido, respuesta) => texto(respuesta, 405, 'Use el botón «Borrar los datos» del inicio.', { Allow: 'POST' }),
    'GET /estado': estadoDelAviso,
    // «Simular el aviso» existe solo en modo prueba: en modo real, la ruta es un 404 como cualquier otra.
    ...(simulador ? { 'POST /simular': simular } : {}),
  };

  // El pedido, a su ruta. Lo que tire, lo responde responderError.
  async function atender(pedido, respuesta, url) {
    const ruta = RUTAS[`${pedido.method} ${url.pathname}`];
    if (ruta) await ruta(pedido, respuesta, url);
    else if (pedido.method === 'GET' && Object.hasOwn(PUBLICOS, url.pathname)) await servirPublico(respuesta, PUBLICOS[url.pathname]);
    else if (pedido.method === 'GET' && RUTA_DE_DOCUMENTO.test(url.pathname)) servirDocumento(respuesta, ...RUTA_DE_DOCUMENTO.exec(url.pathname).slice(1));
    else if (pedido.method === 'GET' && RUTA_DE_FICHA.test(url.pathname)) servirFicha(respuesta, url, ...RUTA_DE_FICHA.exec(url.pathname).slice(1));
    else html(respuesta, 404, paginaNoEncontrada(config));
  }

  return { atender };
}

// El error, para el navegador: un código y un texto para la pantalla, nunca el mensaje de la API.
export function responderError(respuesta, error) {
  // Un error que ya sabe qué decirle al navegador: trae su status y su cuerpo.
  if (error?.paraElNavegador) return json(respuesta, error.paraElNavegador.status, error.paraElNavegador.cuerpo);
  if (error instanceof ErrorDeConfiguracion) {
    console.error(error.message);
    json(respuesta, 500, { error: 'SIN_CREDENCIALES', mensaje: 'Faltan las credenciales en el servidor: defina ENROLAMIENTO_USUARIO y ENROLAMIENTO_APIKEY en el .env.' });
    return;
  }
  if (error instanceof ErrorDeApi) {
    // Decida por el código, no por el status. Un 404 sin código es el widget sin habilitar para su cuenta.
    console.error(`La API respondió ${error.status}${error.codigo ? ` ${error.codigo}` : ''}: ${error.mensaje} (${error.urlDeAyuda})`);
    // 401: la API no aceptó su usuario y su APIKey. Lo arregla el .env, no un reintento.
    if (error instanceof ErrorDeAutenticacion) {
      json(respuesta, 502, {
        error: 'CREDENCIALES_RECHAZADAS',
        mensaje: 'La API rechazó las credenciales: revise ENROLAMIENTO_USUARIO y ENROLAMIENTO_APIKEY en el .env y reinicie el Mini ERP.',
      });
      return;
    }
    if (error.status === 404 && error.codigo === null) {
      json(respuesta, 502, { error: 'WIDGET_NO_HABILITADO', mensaje: 'El widget no está habilitado para su cuenta.' });
      return;
    }
    const codigo = error.codigo ?? 'SIN_CODIGO';
    json(respuesta, 502, { error: codigo, mensaje: `La API respondió ${codigo}. Mire la consola del servidor.` });
    return;
  }
  console.error(error);
  json(respuesta, 500, { error: 'FALLA_DEL_SERVIDOR', mensaje: 'Falló el servidor. Mire su consola.' });
}
