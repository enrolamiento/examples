// Un Mini ERP para las pruebas, en este mismo proceso, y un rastreador que recorre todas sus páginas.
// Es solo para las pruebas: no hace falta para integrar ni se copia a su sistema.
//
//   const sitio = await levantarSitio({ zip });      // con un respaldo ya importado
//   const paginas = await rastrear(sitio.url);       // toda página que se alcanza desde el inicio
//   await sitio.cerrar();
//
// El ERP es el de app.mjs, con el almacén de verdad en una carpeta temporal. Lo único de mentira es lo
// que hablaría con la API: quien crea las sesiones y quien recibe los avisos.

import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearErp, responderError } from '../app.mjs';
import { importarRespaldo } from '../import.mjs';
import { abrirAlmacen } from '../store.mjs';
import { RUT } from './backups.mjs';

export const WIDGET = 'https://widget.enrolamiento.cl';

// El error con que responde la API cuando el widget no está habilitado, ya traducido para el navegador
// (responderError): lo que ve la página cuando no se pudo crear la sesión.
export const SESION_FALLIDA = { status: 502, cuerpo: { error: 'WIDGET_NO_HABILITADO', mensaje: 'El widget no está habilitado para su cuenta.' } };

// zip: el respaldo que queda importado, o null para un ERP vacío. estado: el del aviso, si no es el que sale
// de los datos. modo: 'prueba' o 'real'. rut: el de la empresa (null es el modo real sin MINI_ERP_RUT).
// Para los recorridos en un navegador (e2e/):
//   widget: el origen del que se carga el script del widget; el de testing/widget-falso.mjs, que no sale a la red.
//   aviso: { zip, falla }: con él existe «Simular el aviso», que en vez de correr el CLI importa ese .zip
//     (o, con `falla`, deja el aviso en error con ese detalle). Sin él, como en modo real, no hay simulador.
//   sesionesQueFallan: cuántas de las primeras sesiones fallan como si el widget no estuviera habilitado.
export async function levantarSitio({ zip = null, estado = null, modo = 'prueba', rut = RUT, marca = {}, widget = WIDGET, aviso = null, sesionesQueFallan = 0 } = {}) {
  const carpeta = await mkdtemp(join(tmpdir(), 'mini-erp-sitio-'));
  const almacen = abrirAlmacen(carpeta);
  if (zip) await importarRespaldo(zip, { rut: RUT, bytesEsperados: zip.length, almacen });
  if (estado) almacen.anotar(estado);

  const config = { modo, rut, widget, marca: { nombre: 'Andes ERP', color: '#1D4ED8', textoSobreColor: '#ffffff', ...marca } };
  const sesiones = [];
  let porFallar = sesionesQueFallan;
  // El Origin del propio sitio se sabe recién cuando el servidor tiene puerto.
  const origenes = [];
  const erp = crearErp({
    config,
    almacen,
    receptor: { recibir: () => ({ status: 200, cuerpo: { recibido: true } }) },
    sesiones: {
      crear: async (parametros) => {
        sesiones.push(parametros);
        if (porFallar > 0) {
          porFallar -= 1;
          throw Object.assign(new Error('La API respondió 404 sin código.'), { paraElNavegador: SESION_FALLIDA });
        }
        return { client_secret: 'wst_de_prueba' };
      },
    },
    simulador: aviso ? crearSimuladorFalso({ almacen, ...aviso }) : null,
    origenes,
    exigirOrigen: true,
  });

  const servidor = createServer(async (pedido, respuesta) => {
    try {
      await erp.atender(pedido, respuesta, new URL(pedido.url, 'http://localhost'));
    } catch (error) {
      responderError(respuesta, error);
    }
  });
  await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo));
  const url = `http://127.0.0.1:${servidor.address().port}`;
  origenes.push(url);

  return {
    url,
    almacen,
    config,
    sesiones,
    async cerrar() {
      servidor.closeAllConnections();
      await new Promise((listo) => servidor.close(listo));
      await rm(carpeta, { recursive: true, force: true });
    },
  };
}

// «Simular el aviso» sin el CLI ni la API: el mismo contrato que crearSimulador de simulate.mjs (simular,
// salida, corriendo), con una salida corta, un momento en «importando» y, al final, el respaldo `zip`
// importado al almacén del sitio, o el aviso en error con el detalle `falla`. pausa: cuánto tarda cada paso.
export function crearSimuladorFalso({ almacen, zip = null, falla = null, pausa = 300 }) {
  let corriendo = false;
  let lineas = [];
  let termino = false;
  let codigo = null;
  const esperar = () => new Promise((listo) => setTimeout(listo, pausa));

  async function correr() {
    lineas.push('Firmando el aviso certificacion.finalizada con ENROLAMIENTO_WEBHOOK_SECRETO…');
    await esperar();
    lineas.push('POST /webhooks/certificacion → 200 { recibido: true }');
    almacen.anotar({ fase: 'importando' });
    await esperar();
    if (falla !== null || zip === null) {
      almacen.anotar({ fase: 'error', detalle: falla ?? 'El simulador falso no tiene un respaldo que importar.' });
      lineas.push('El receptor no importó el respaldo.');
      codigo = 1;
      return;
    }
    const resumen = await importarRespaldo(zip, { rut: RUT, bytesEsperados: zip.length, almacen });
    almacen.anotar({ fase: 'listo', detalle: `Respaldo importado: ${resumen.ventas} ventas y ${resumen.compras} compras.` });
    lineas.push('El receptor descargó el respaldo.');
    codigo = 0;
  }

  function simular() {
    if (corriendo) return { corriendo: true };
    corriendo = true;
    lineas = [];
    termino = false;
    codigo = null;
    correr()
      .catch((error) => {
        lineas.push(`Falló el simulador falso: ${error.message}`);
        codigo = 1;
      })
      .finally(() => {
        corriendo = false;
        termino = true;
      });
    return { corriendo: false };
  }

  return { simular, salida: () => ({ lineas: [...lineas], termino, codigo }), corriendo: () => corriendo };
}

// --- Leer el HTML, lo justo para las pruebas ---------------------------------------------------------

const ENTIDADES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
export const sinEntidades = (texto) => texto.replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => ENTIDADES[e]);

// Los atributos de cada etiqueta con ese nombre: [{ href: '/ventas', class: 'boton' }, …].
export function etiquetas(html, nombre) {
  const encontradas = [];
  for (const [, cuerpo] of html.matchAll(new RegExp(`<${nombre}\\b([^>]*)>`, 'gi'))) {
    const atributos = {};
    for (const [, clave, valor] of cuerpo.matchAll(/([a-zA-Z_:][-\w:.]*)(?:\s*=\s*"([^"]*)")?/g)) atributos[clave.toLowerCase()] = valor === undefined ? '' : sinEntidades(valor);
    encontradas.push(atributos);
  }
  return encontradas;
}

// El texto de la primera etiqueta con ese nombre, sin las etiquetas de adentro.
export const textoDe = (html, nombre) => {
  const hallada = new RegExp(`<${nombre}\\b[^>]*>([\\s\\S]*?)</${nombre}>`, 'i').exec(html);
  return hallada ? sinEntidades(hallada[1].replace(/<[^>]+>/g, '')).trim() : null;
};

export const cuantas = (html, nombre) => etiquetas(html, nombre).length;

// Lo primero que la CSP del ERP no dejaría correr: un <script> sin src, un <style>, o un atributo style
// u on…= de una etiqueta. Devuelve la etiqueta, o null. Mira los atributos de verdad: un texto escapado que
// dice «onerror=» adentro de un title no es un atributo.
export function enLinea(html) {
  for (const [etiqueta, nombre, cuerpo] of html.matchAll(/<([a-zA-Z][\w-]*)\b([^>]*)>/g)) {
    const atributos = cuerpo.replace(/"[^"]*"/g, '""');
    if (nombre.toLowerCase() === 'style') return etiqueta;
    if (nombre.toLowerCase() === 'script' && !/\ssrc=/i.test(atributos)) return etiqueta;
    if (/\s(?:style|on[a-z]+)\s*=/i.test(atributos)) return etiqueta;
  }
  return null;
}

// --- El rastreador -----------------------------------------------------------------------------------

// Parte de `desde` y sigue cada enlace, cada formulario GET y cada recurso (hoja de estilo, script, marco
// e imagen) del mismo origen, sin ejecutar JavaScript: lo que ve un navegador con JavaScript apagado.
// Devuelve un Map de ruta → { status, tipo, cabeceras, html (si es una página), desde (quién la enlaza) }.
// `omitir`: rutas (sin la query) que no se piden, porque todavía no existen; quien llama dice por qué. Una
// lista, donde cada una es el texto exacto de la ruta o una expresión regular que la describe (para rutas
// con un parámetro), o una función que recibe la ruta sin la query y dice si se omite.
// `clave`: (ruta) → texto; dos rutas con la misma clave son la misma pantalla para el rastreo y se pide
// solo la primera que aparece. Por omisión, cada ruta es la suya.
export async function rastrear(origen, { desde = ['/'], tope = 2000, omitir = [], clave = (ruta) => ruta } = {}) {
  const omitida = typeof omitir === 'function' ? omitir : (camino) => enLaLista(omitir, camino);
  const vistas = new Map();
  const claves = new Set();
  const cola = desde.map((ruta) => [ruta, null]);
  while (cola.length > 0) {
    const [ruta, quien] = cola.shift();
    if (vistas.has(ruta) || claves.has(clave(ruta)) || omitida(ruta.split('?')[0])) continue;
    if (vistas.size >= tope) throw new Error(`El rastreo pasó de ${tope} páginas: hay enlaces que no terminan.`);
    claves.add(clave(ruta));
    const respuesta = await fetch(`${origen}${ruta}`, { redirect: 'manual' });
    const tipo = respuesta.headers.get('content-type') ?? '';
    const pagina = { status: respuesta.status, tipo, cabeceras: respuesta.headers, html: null, desde: quien };
    vistas.set(ruta, pagina);
    if (respuesta.status >= 300 && respuesta.status < 400) {
      await respuesta.arrayBuffer();
      const destino = interna(respuesta.headers.get('location'), ruta, origen);
      if (destino) cola.push([destino, ruta]);
      continue;
    }
    if (!tipo.startsWith('text/html')) {
      await respuesta.arrayBuffer();
      continue;
    }
    pagina.html = await respuesta.text();
    const destinos = [
      ...etiquetas(pagina.html, 'a').map((a) => a.href),
      ...etiquetas(pagina.html, 'link').map((l) => l.href),
      ...etiquetas(pagina.html, 'script').map((s) => s.src),
      ...etiquetas(pagina.html, 'iframe').map((f) => f.src),
      ...etiquetas(pagina.html, 'img').map((i) => i.src),
      ...etiquetas(pagina.html, 'form').filter((f) => (f.method ?? 'get').toLowerCase() === 'get').map((f) => f.action),
      ...destinosDeFormularios(pagina.html),
    ];
    for (const destino of destinos) {
      const siguiente = interna(destino, ruta, origen);
      if (siguiente && !vistas.has(siguiente)) cola.push([siguiente, ruta]);
    }
  }
  return vistas;
}

// Lo que se alcanza eligiendo en las listas desplegables de un formulario GET: una dirección por cada
// opción de cada <select>, con los demás campos como vienen (los ocultos y lo elegido en los otros). Los
// campos vacíos no van, como los quita ui.js al enviar: así el rastreo llega a las mismas direcciones que
// un enlace. Sin esto, un filtro que es una lista desplegable quedaría sin revisar.
export function destinosDeFormularios(html) {
  const destinos = [];
  for (const [, atributosDelFormulario, cuerpo] of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const formulario = etiquetas(`<form${atributosDelFormulario}>`, 'form')[0];
    if ((formulario.method ?? 'get').toLowerCase() !== 'get') continue;
    const campos = [];
    for (const [campo] of cuerpo.matchAll(/<input\b[^>]*>|<select\b[^>]*>[\s\S]*?<\/select>/gi)) {
      if (/^<input/i.test(campo)) {
        const input = etiquetas(campo, 'input')[0];
        if (input.name && (input.type ?? 'text').toLowerCase() === 'hidden') campos.push({ nombre: input.name, valor: input.value ?? '', opciones: null });
        continue;
      }
      const select = etiquetas(campo, 'select')[0];
      const opciones = etiquetas(campo, 'option');
      if (!select.name || opciones.length === 0) continue;
      const elegida = opciones.find((o) => Object.hasOwn(o, 'selected')) ?? opciones[0];
      campos.push({ nombre: select.name, valor: elegida.value ?? '', opciones: opciones.map((o) => o.value ?? '') });
    }
    const armar = (valores) => {
      const params = new URLSearchParams();
      campos.forEach((c, i) => valores[i] !== '' && params.append(c.nombre, valores[i]));
      const consulta = params.toString();
      return `${formulario.action ?? ''}${consulta ? `?${consulta}` : ''}`;
    };
    campos.forEach((campo, i) => {
      for (const valor of campo.opciones ?? []) destinos.push(armar(campos.map((c, j) => (j === i ? valor : c.valor))));
    });
  }
  return destinos;
}

const enLaLista = (omitir, camino) => omitir.some((o) => (o instanceof RegExp ? o.test(camino) : o === camino));

// La ruta (con su query) de un destino del mismo origen, o null: otro sitio, un ancla o nada.
function interna(destino, ruta, origen) {
  if (typeof destino !== 'string' || destino === '' || destino.startsWith('#')) return null;
  let url;
  try {
    url = new URL(destino, `${origen}${ruta}`);
  } catch {
    return null;
  }
  return url.origin === origen ? `${url.pathname}${url.search}` : null;
}
