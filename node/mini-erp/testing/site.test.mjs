// Lo que testing/site.mjs y testing/widget-falso.mjs les dan a los recorridos en navegador (e2e/): el widget de
// otro origen, «Simular el aviso» sin CLI ni API y la sesión que falla. Se prueban acá, sin navegador, para que
// un recorrido que falla no sea por una herramienta rota.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { RUT } from './backups.mjs';
import { etiquetas, levantarSitio, WIDGET } from './site.mjs';
import { CSP_DEL_MARCO, levantarWidgetFalso } from './widget-falso.mjs';

const EJEMPLO = await readFile(new URL('../../node_modules/enrolamiento/assets/respaldo-de-ejemplo.zip', import.meta.url));

// Un POST del propio ERP: el sitio exige su Origin.
const enviar = (sitio, ruta) => fetch(`${sitio.url}${ruta}`, { method: 'POST', headers: { Origin: sitio.url } });
const estado = async (sitio) => (await fetch(`${sitio.url}/estado`)).json();

async function hastaQue(sitio, condicion) {
  for (let i = 0; i < 200; i += 1) {
    const actual = await estado(sitio);
    if (condicion(actual)) return actual;
    await new Promise((listo) => setTimeout(listo, 10));
  }
  throw new Error('el estado no llegó a lo esperado');
}

test('por omisión, el sitio es el de siempre: el widget de verdad y sin «Simular el aviso»', async (t) => {
  const sitio = await levantarSitio();
  t.after(() => sitio.cerrar());
  const html = await (await fetch(`${sitio.url}/recorrido`)).text();
  assert.ok(etiquetas(html, 'script').some((s) => s.src === `${WIDGET}/v1/enrolamiento.js`));
  assert.equal((await enviar(sitio, '/simular')).status, 404);
  const sesion = await enviar(sitio, '/sesion');
  assert.deepEqual(await sesion.json(), { client_secret: 'wst_de_prueba' });
});

test('con widget, la página carga su script y la CSP deja ese origen, y solo ese', async (t) => {
  const widget = await levantarWidgetFalso();
  const sitio = await levantarSitio({ widget: widget.url });
  t.after(async () => (await sitio.cerrar(), await widget.cerrar()));
  const respuesta = await fetch(`${sitio.url}/recorrido`);
  assert.ok(etiquetas(await respuesta.text(), 'script').some((s) => s.src === `${widget.url}/v1/enrolamiento.js`));
  const csp = respuesta.headers.get('content-security-policy');
  assert.match(csp, new RegExp(`script-src 'self' ${widget.url.replaceAll('.', '\\.')};`));
  assert.doesNotMatch(csp, /widget\.enrolamiento\.cl/);
});

test('el widget falso sirve su cargador y su marco, con la CSP del marco, y nada más', async (t) => {
  const widget = await levantarWidgetFalso();
  t.after(() => widget.cerrar());
  for (const [ruta, tipo] of [
    ['/v1/enrolamiento.js', 'text/javascript'],
    ['/v1/marco.js', 'text/javascript'],
    ['/v1/marco.css', 'text/css'],
    ['/v1/marco', 'text/html'],
  ]) {
    const respuesta = await fetch(`${widget.url}${ruta}`);
    assert.equal(respuesta.status, 200, ruta);
    assert.ok(respuesta.headers.get('content-type').startsWith(tipo), ruta);
    assert.equal(respuesta.headers.get('x-content-type-options'), 'nosniff', ruta);
    const cuerpo = await respuesta.text();
    // Los scripts son JavaScript válido (se compilan, no se corren).
    if (tipo === 'text/javascript') assert.doesNotThrow(() => new vm.Script(cuerpo), ruta);
    if (ruta === '/v1/marco') {
      assert.equal(respuesta.headers.get('content-security-policy'), CSP_DEL_MARCO);
      assert.doesNotMatch(cuerpo, /<script(?![^>]*\bsrc=)|<style|\sstyle=|\son[a-z]+=/i, 'el marco no tiene nada en línea');
    }
  }
  assert.equal((await fetch(`${widget.url}/v1/otra-cosa`)).status, 404);
  assert.equal((await fetch(`${widget.url}/v1/marco`, { method: 'POST' })).status, 404);
  assert.deepEqual(widget.pedidos.slice(-2), ['GET /v1/otra-cosa', 'POST /v1/marco']);
});

test('sesionesQueFallan: las primeras responden como la API sin el widget habilitado; después, una sesión', async (t) => {
  const sitio = await levantarSitio({ sesionesQueFallan: 1 });
  t.after(() => sitio.cerrar());
  const primera = await enviar(sitio, '/sesion');
  assert.equal(primera.status, 502);
  assert.deepEqual(await primera.json(), { error: 'WIDGET_NO_HABILITADO', mensaje: 'El widget no está habilitado para su cuenta.' });
  const segunda = await enviar(sitio, '/sesion');
  assert.equal(segunda.status, 200);
  assert.equal(sitio.sesiones.length, 2, 'las dos se pidieron');
});

test('«Simular el aviso» falso: importa el respaldo, pasando por importando, con la salida y el código 0', async (t) => {
  const sitio = await levantarSitio({ aviso: { zip: EJEMPLO, pausa: 20 } });
  t.after(() => sitio.cerrar());
  assert.equal((await enviar(sitio, '/simular')).status, 202);
  assert.equal((await enviar(sitio, '/simular')).status, 409, 'uno a la vez');
  const corriendo = await estado(sitio);
  assert.equal(corriendo.simulacion.corriendo, true);
  assert.match(corriendo.simulacion.lineas[0], /^Firmando el aviso/);
  await hastaQue(sitio, (e) => e.fase === 'importando');
  const listo = await hastaQue(sitio, (e) => e.fase === 'listo');
  const { ventas, compras } = sitio.almacen.resumen();
  assert.equal(listo.detalle, `Respaldo importado: ${ventas} ventas y ${compras} compras.`);
  assert.deepEqual({ ...listo.simulacion, lineas: listo.simulacion.lineas.length }, { corriendo: false, termino: true, codigo: 0, lineas: 3 });
  assert.equal(sitio.almacen.leer('ventas').empresa.rut, RUT, 'el respaldo quedó importado');
});

test('«Simular el aviso» falso con falla: el aviso en error con ese detalle, el código 1 y nada importado', async (t) => {
  const sitio = await levantarSitio({ aviso: { zip: EJEMPLO, falla: 'El respaldo falló: RESPALDO_FALLIDO.', pausa: 5 } });
  t.after(() => sitio.cerrar());
  await enviar(sitio, '/simular');
  const final = await hastaQue(sitio, (e) => e.simulacion.termino);
  assert.equal(final.fase, 'error');
  assert.equal(final.detalle, 'El respaldo falló: RESPALDO_FALLIDO.');
  assert.equal(final.simulacion.codigo, 1);
  assert.equal(sitio.almacen.leer('ventas'), null);
});
