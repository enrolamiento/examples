// Un widget de Portabilidad de mentira, servido desde otro puerto de esta máquina, para los recorridos en un
// navegador (e2e/). Nada sale a la red: la página del ERP carga su script desde acá, como cargaría el de
// widget.enrolamiento.cl.
//
//   const widget = await levantarWidgetFalso();
//   const sitio = await levantarSitio({ widget: widget.url, … });
//
// Imita lo que el ERP usa del widget real (widget/src/cargador/enrolamiento.ts): la función global
// `Enrolamiento`, `portabilidad({ clientSecret, appearance })`, `on`, `mount`, `update` y `unmount`, y un
// iframe de su propio origen que habla con la página por postMessage. Adentro del iframe hay un botón por
// evento (progress, completed, error y session_expired), para que el recorrido los dispare como lo haría la
// empresa en el widget de verdad: con un clic o con el teclado.
//
// Es solo para las pruebas: no se copia a su sistema.

import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const ARCHIVOS = {
  '/v1/enrolamiento.js': ['enrolamiento.js', 'text/javascript; charset=utf-8'],
  '/v1/marco': ['marco.html', 'text/html; charset=utf-8'],
  '/v1/marco.js': ['marco.js', 'text/javascript; charset=utf-8'],
  '/v1/marco.css': ['marco.css', 'text/css; charset=utf-8'],
};

// El marco solo se deja enmarcar por páginas de esta máquina, y no corre nada en línea.
export const CSP_DEL_MARCO = "default-src 'self'; frame-ancestors http://127.0.0.1:* http://localhost:*; object-src 'none'";

// Devuelve { url, pedidos, cerrar }. pedidos: cada ruta pedida, para afirmar que el ERP no pidió otra cosa.
export async function levantarWidgetFalso() {
  const pedidos = [];
  const servidor = createServer(async (pedido, respuesta) => {
    const ruta = new URL(pedido.url, 'http://localhost').pathname;
    pedidos.push(`${pedido.method} ${ruta}`);
    const archivo = pedido.method === 'GET' && Object.hasOwn(ARCHIVOS, ruta) ? ARCHIVOS[ruta] : null;
    if (!archivo) return respuesta.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('No existe en el widget falso.');
    const contenido = await readFile(new URL(`./widget-falso/${archivo[0]}`, import.meta.url));
    respuesta
      .writeHead(200, {
        'Content-Type': archivo[1],
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
        // El script del cargador lo pide la página del ERP, de otro origen; el marco es un documento propio.
        ...(ruta === '/v1/marco' ? { 'Content-Security-Policy': CSP_DEL_MARCO } : { 'Cross-Origin-Resource-Policy': 'cross-origin' }),
      })
      .end(contenido);
  });
  await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo));
  return {
    url: `http://127.0.0.1:${servidor.address().port}`,
    pedidos,
    async cerrar() {
      servidor.closeAllConnections();
      await new Promise((listo) => servidor.close(listo));
    },
  };
}
