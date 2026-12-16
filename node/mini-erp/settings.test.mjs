// Configuración: la empresa, de dónde vinieron sus datos (lo que trajo la importación, lo que no entra en
// las cifras del inicio, lo que el SII no entregó y el catálogo), traerla de nuevo, el modo de la
// demostración y «Borrar los datos». Lo que el tablero ya no dice está acá, y escapado.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { CRUDOS, HOSTILES, respaldoDe } from './testing/backups.mjs';
import { cuantas, enLinea, etiquetas, levantarSitio, sinEntidades, textoDe } from './testing/site.mjs';

const EJEMPLO = await readFile(new URL('../node_modules/enrolamiento/assets/respaldo-de-ejemplo.zip', import.meta.url));
const abiertos = [];
after(() => Promise.all(abiertos.map((sitio) => sitio.cerrar())));

async function sitioCon(opciones) {
  const sitio = await levantarSitio(opciones);
  abiertos.push(sitio);
  return sitio;
}

// /configuracion como página: 200, sin guardar, nada en línea, un solo <h1>, todo escapado.
async function configuracion(sitio) {
  const respuesta = await fetch(`${sitio.url}/configuracion`, { redirect: 'manual' });
  const html = await respuesta.text();
  assert.equal(respuesta.status, 200);
  assert.equal(respuesta.headers.get('cache-control'), 'no-store');
  assert.equal(enLinea(html), null);
  assert.equal(cuantas(html, 'h1'), 1);
  for (const crudo of CRUDOS) assert.ok(!html.includes(crudo), `llegó sin escapar ${crudo}`);
  return { html, texto: sinEntidades(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ') };
}

test('con datos: la empresa, lo que se trajo enlazado a cada lista, traerla de nuevo, el modo y «Borrar los datos»', async () => {
  const { html, texto } = await configuracion(await sitioCon({ zip: EJEMPLO }));
  assert.equal(textoDe(html, 'h1'), 'Configuración');
  assert.equal(textoDe(html, 'title'), 'Configuración · Andes ERP');
  // La sección actual del menú.
  assert.deepEqual(etiquetas(html, 'a').filter((a) => a['aria-current'] === 'page').map((a) => a.href), ['/configuracion']);
  // La empresa.
  const empresa = /<dl class="datos">([\s\S]*?)<\/dl>/.exec(html)[1];
  for (const [k, v] of [['Razón social', 'Ferretería El Faro SpA'], ['RUT', '11111111-1'], ['Giro', 'Venta al por menor de artículos de ferretería'], ['Comuna', 'Valparaíso']]) {
    assert.ok(empresa.includes(`<dt>${k}</dt><dd>${v}</dd>`), k);
  }
  // De dónde vinieron, y cuántos hay de cada cosa, cada uno a su lista.
  assert.match(texto, /Los datos de Ferretería El Faro SpA vienen del facturador gratuito del SII: llegaron al activar tu facturación electrónica/);
  for (const [ruta, n] of [['/productos', 12], ['/clientes', 5], ['/proveedores', 4], ['/ventas', 20], ['/compras', 10]]) {
    assert.match(html, new RegExp(`<a class="cifra" href="${ruta}">\\s*<span class="cifra-numero">${n}</span>`), ruta);
  }
  // Traerla de nuevo: el recorrido del widget.
  assert.ok(etiquetas(html, 'a').some((a) => a.href === '/recorrido' && a.class === 'boton'));
  assert.match(texto, /Ver la activación/);
  // El catálogo del ejemplo llegó normalizado: se dice cómo quedó.
  assert.match(texto, /Quedaron 12 productos/);
  // La demostración: qué es y en qué modo corre.
  assert.match(texto, /Andes ERP es un ERP de ejemplo/);
  assert.match(texto, /Modo prueba: la sesión no consulta al SII/);
  // «Borrar los datos», con el nombre de la empresa en la confirmación.
  const form = etiquetas(html, 'form').find((f) => f.action === '/reiniciar');
  assert.equal(form.method, 'post');
  assert.equal(form['data-confirmar'], '¿Borrar los datos de Ferretería El Faro SpA? Andes ERP queda como recién instalado.');
  // Sin nada que decir aparte, no hay bloques vacíos.
  assert.doesNotMatch(html, /inicio-faltantes|No entran en las cifras/);
});

test('lo que no entra en las cifras del inicio, en toda la historia: otras monedas y tipos desconocidos; las guías, en su libro', async () => {
  const monedas = await configuracion(await sitioCon({ zip: respaldoDe('varias_monedas') }));
  assert.match(monedas.texto, /No entran en las cifras del inicio/);
  assert.match(monedas.texto, /2 documentos en USD \(USD 1\.200\): solo se suman pesos\./);
  // Las guías de despacho tienen su propio libro: se cuentan con un enlace a él, no como algo que falta.
  const guias = await configuracion(await sitioCon({ zip: respaldoDe('con_guias') }));
  assert.doesNotMatch(guias.texto, /Guía de Despacho Electrónica: no es venta/);
  assert.match(guias.html, /<a class="cifra" href="\/guias">\s*<span class="cifra-numero">1<\/span>/);
  const desconocido = await configuracion(await sitioCon({ zip: respaldoDe('tipo_desconocido') }));
  assert.match(desconocido.texto, /1 documento de tipo 999, que no se conoce: no es venta ni compra\./);
});

test('los documentos que el SII no entregó, con el detalle a un clic y el motivo escapado', async () => {
  const { html } = await configuracion(await sitioCon({ zip: respaldoDe('con_faltantes') }));
  const bloque = /<section class="aviso inicio-faltantes"[\s\S]*?<\/section>/.exec(html)?.[0] ?? '';
  assert.match(bloque, /<h3 id="faltantes-titulo">Faltan 2 documentos que el SII no entregó<\/h3>/);
  assert.match(bloque, /Las cifras del inicio no los incluyen/);
  assert.match(bloque, /<details>\s*<summary>Ver cuáles<\/summary>/);
  assert.match(bloque, /<li>Tipo 33, folio 4001, emitido: El SII no entregó el documento\.<\/li>/);
  assert.ok(bloque.includes('folio 9001, recibido: &lt;script&gt;hostil1()&lt;/script&gt;'), 'el motivo, escapado');
});

test('un catálogo sin normalizar no dice cómo quedó', async () => {
  const { texto } = await configuracion(await sitioCon({ zip: respaldoDe('catalogo_sin_normalizar') }));
  assert.doesNotMatch(texto, /Quedaron \d+ productos/);
});

test('sin datos: invita a traer la empresa, y no hay nada que borrar', async () => {
  const { html, texto } = await configuracion(await sitioCon({}));
  assert.doesNotMatch(html, /<dl class="datos">|class="cifras"/);
  assert.ok(etiquetas(html, 'a').some((a) => a.href === '/recorrido' && a.class === 'boton boton-primario'));
  assert.match(texto, /Activar mi facturación electrónica/);
  assert.doesNotMatch(html, /action="\/reiniciar"/);
});

test('un recorrido empezado, una importación o un error se dicen acá, con dónde seguirlo y «Borrar los datos»', async () => {
  for (const [estado, texto] of [
    [{ fase: 'esperando' }, /Hay una actualización pendiente desde el SII\. Cuando termine, estos datos se reemplazan por los nuevos\./],
    [{ fase: 'importando' }, /Tus datos llegaron y los estamos cargando\. Hasta que termine, ves los anteriores\./],
    [{ fase: 'error', detalle: HOSTILES.atributo }, /No pudimos traer tus datos:.*hostil2.*Ves los datos anteriores\./],
  ]) {
    const pagina = await configuracion(await sitioCon({ zip: EJEMPLO, estado }));
    assert.match(pagina.texto, texto, estado.fase);
    assert.ok(etiquetas(pagina.html, 'a').some((a) => a.href === (estado.fase === 'importando' ? '/configuracion' : '/recorrido?abrir=1') && a.class === 'boton boton-chico'), estado.fase);
  }
  // Sin datos y con un recorrido empezado, también se puede borrar lo que quedó.
  const sinDatos = await configuracion(await sitioCon({ estado: { fase: 'esperando' } }));
  assert.match(sinDatos.texto, /Todavía no terminas de activar tu facturación electrónica\./);
  assert.equal(etiquetas(sinDatos.html, 'form').find((f) => f.action === '/reiniciar')['data-confirmar'], '¿Borrar lo que quedó del recorrido? Andes ERP queda como recién instalado.');
});

test('con un respaldo hostil, todo escapado', async () => {
  const { html } = await configuracion(await sitioCon({ zip: respaldoDe('hostil') }));
  assert.ok(html.includes('&lt;script&gt;hostil1()&lt;/script&gt;'));
  assert.equal(etiquetas(html, 'form').find((f) => f.action === '/reiniciar')['data-confirmar'], `¿Borrar los datos de ${HOSTILES.etiqueta}? Andes ERP queda como recién instalado.`);
});
