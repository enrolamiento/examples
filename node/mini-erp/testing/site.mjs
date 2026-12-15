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

// zip: el respaldo que queda importado, o null para un ERP vacío. estado: el del aviso, si no es el que sale
// de los datos. modo: 'prueba' o 'real'. rut: el de la empresa (null es el modo real sin MINI_ERP_RUT).
export async function levantarSitio({ zip = null, estado = null, modo = 'prueba', rut = RUT, marca = {} } = {}) {
  const carpeta = await mkdtemp(join(tmpdir(), 'mini-erp-sitio-'));
  const almacen = abrirAlmacen(carpeta);
  if (zip) await importarRespaldo(zip, { rut: RUT, bytesEsperados: zip.length, almacen });
  if (estado) almacen.anotar(estado);

  const config = { modo, rut, widget: WIDGET, marca: { nombre: 'Andes ERP', color: '#1D4ED8', textoSobreColor: '#ffffff', ...marca } };
  const sesiones = [];
  // El Origin del propio sitio se sabe recién cuando el servidor tiene puerto.
  const origenes = [];
  const erp = crearErp({
    config,
    almacen,
    receptor: { recibir: () => ({ status: 200, cuerpo: { recibido: true } }) },
    sesiones: { crear: async (parametros) => (sesiones.push(parametros), { client_secret: 'wst_de_prueba' }) },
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
    ];
    for (const destino of destinos) {
      const siguiente = interna(destino, ruta, origen);
      if (siguiente && !vistas.has(siguiente)) cola.push([siguiente, ruta]);
    }
  }
  return vistas;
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
