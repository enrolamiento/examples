// El marco de toda página (views/layout.mjs), sin servidor: el menú con sus grupos y conteos, las migas,
// «Saltar al contenido», el buscador del encabezado, el menú plegable del teléfono y los scripts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enLinea, etiquetas, textoDe } from './testing/site.mjs';
import { hrefDeDocumento, monto, numero, pagina, tabla } from './views/layout.mjs';

const CONFIG = { modo: 'prueba', marca: { nombre: 'Andes ERP', color: '#1D4ED8' } };
const armar = (opciones = {}) => pagina(CONFIG, { titulo: 'Ventas', actual: '/ventas', cuerpo: '<h1>Ventas</h1>', ...opciones });
const menu = (html) => /<nav class="navegacion"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? '';

test('el menú va en grupos, con un nombre que lo rotula para el lector de pantalla', () => {
  const html = armar();
  const grupos = [...menu(html).matchAll(/<span class="menu-grupo" id="([^"]+)">([^<]+)<\/span>\s*<ul class="menu" aria-labelledby="([^"]+)">/g)];
  assert.deepEqual(grupos.map((g) => g[2]), ['Maestros', 'Libros']);
  for (const [, id, , rotulo] of grupos) assert.equal(id, rotulo);
  assert.equal(new Set(grupos.map((g) => g[1])).size, 2, 'cada grupo con su id');
  // Configuración, al final y aparte: no es la operación.
  const enlaces = etiquetas(menu(html), 'a').map((a) => a.href);
  // Traer empresa, arriba y a la vista: es lo primero que hace quien contrata el ERP.
  assert.deepEqual(enlaces, ['/', '/recorrido', '/productos', '/clientes', '/proveedores', '/ventas', '/compras', '/guias', '/configuracion']);
  // Cada sección con su ícono, decorativo: el nombre está al lado.
  assert.equal((menu(html).match(/<svg class="menu-icono" viewBox="0 0 24 24" aria-hidden="true" focusable="false">/g) ?? []).length, 9);
  assert.match(menu(html), /<li class="menu-aparte"><a href="\/configuracion">(?:<svg class="menu-icono"[^>]*>[\s\S]*?<\/svg>)?<span class="menu-texto">Configuración<\/span><\/a><\/li>/);
});

test('«Cambiar de empresa» va al pie del menú solo si quien aloja el ERP dice dónde se elige', () => {
  assert.doesNotMatch(menu(armar()), /Cambiar de empresa/, 'en una máquina hay una sola empresa');
  const html = menu(pagina({ ...CONFIG, cambiarDeEmpresa: '/empresas?a=1&b="2"' }, { titulo: 'Ventas', actual: '/ventas', cuerpo: '' }));
  assert.match(html, /<li class="menu-aparte"><a href="\/empresas\?a=1&amp;b=&quot;2&quot;"><svg class="menu-icono"[^>]*>[\s\S]*?<\/svg><span class="menu-texto">Cambiar de empresa<\/span><\/a><\/li>/);
  // Encabeza el pie: una sola línea lo separa, y Configuración sigue al final.
  assert.equal(html.match(/menu-aparte/g).length, 1);
  assert.equal(etiquetas(html, 'a').at(-1).href, '/configuracion');
  assert.deepEqual(etiquetas(html, 'a').filter((a) => a['aria-current']).map((a) => a.href), ['/ventas']);
});

test('la página de traer la empresa tiene su propia entrada en el menú, y la marca como la actual', () => {
  const marcadas = etiquetas(menu(armar({ actual: '/recorrido' })), 'a').filter((a) => a['aria-current'] === 'page');
  assert.deepEqual(marcadas.map((a) => a.href), ['/recorrido']);
  assert.match(menu(armar()), /<a href="\/recorrido">(?:<svg class="menu-icono"[^>]*>[\s\S]*?<\/svg>)?<span class="menu-texto">Facturación electrónica<\/span><\/a>/);
});

test('la sección actual, y solo esa, lleva aria-current', () => {
  const marcadas = etiquetas(menu(armar()), 'a').filter((a) => a['aria-current'] === 'page');
  assert.deepEqual(marcadas.map((a) => a.href), ['/ventas']);
  assert.equal(etiquetas(menu(armar({ actual: null })), 'a').filter((a) => a['aria-current']).length, 0);
});

test('sin conteos, el menú no muestra números; con conteos, cada sección dice cuántos hay', () => {
  assert.doesNotMatch(armar(), /menu-cuenta/);
  const html = armar({ conteos: { ventas: 1234, compras: 0, clientes: 5, proveedores: 4, productos: 12 } });
  const cuenta = (ruta) => new RegExp(`<a href="${ruta}"[^>]*>(?:<svg class="menu-icono"[^>]*>[\\s\\S]*?</svg>)?<span class="menu-texto">[^<]+</span><span class="menu-cuenta"><span class="solo-lectores">, </span>([^<]+)</span></a>`).exec(html)?.[1];
  assert.equal(cuenta('/ventas'), '1.234');
  assert.equal(cuenta('/compras'), '0');
  assert.equal(cuenta('/productos'), '12');
  // Inicio y Configuración no tienen conteo.
  assert.match(html, /<a href="\/">(?:<svg class="menu-icono"[^>]*>[\s\S]*?<\/svg>)?<span class="menu-texto">Inicio<\/span><\/a>/);
  assert.match(html, /<a href="\/configuracion">(?:<svg class="menu-icono"[^>]*>[\s\S]*?<\/svg>)?<span class="menu-texto">Configuración<\/span><\/a>/);
});

test('un conteo que no es un número no se muestra', () => {
  const html = armar({ conteos: { ventas: '<b>20</b>', compras: null, clientes: undefined } });
  assert.doesNotMatch(html, /menu-cuenta/);
  assert.ok(!html.includes('<b>20</b>'));
});

test('las migas: enlaces escapados y la última es la página actual', () => {
  const html = armar({ migas: [{ texto: 'Ventas', href: '/ventas' }, { texto: '<i>Folio</i> "1"', href: null }] });
  const migas = /<nav class="migas" aria-label="Ruta">[\s\S]*?<\/nav>/.exec(html)?.[0] ?? '';
  assert.match(migas, /<li><a href="\/ventas">Ventas<\/a><\/li>/);
  assert.match(migas, /<li aria-current="page">&lt;i&gt;Folio&lt;\/i&gt; &quot;1&quot;<\/li>/);
  // Van dentro del <main>, antes del cuerpo.
  assert.ok(html.indexOf('id="contenido"') < html.indexOf('class="migas"'));
  assert.ok(html.indexOf('class="migas"') < html.indexOf('<h1>'));
  assert.doesNotMatch(armar(), /class="migas"/);
  assert.doesNotMatch(armar({ migas: [] }), /class="migas"/);
});

test('«Saltar al contenido» es el primer enlace y lleva al <main>, que puede recibir el foco', () => {
  const html = armar();
  assert.deepEqual(etiquetas(html, 'a')[0], { class: 'saltar', href: '#contenido' });
  assert.equal(textoDe(html, 'a'), 'Saltar al contenido');
  assert.deepEqual(etiquetas(html, 'main'), [{ id: 'contenido', class: 'contenido', tabindex: '-1' }]);
});

test('el buscador del encabezado es un formulario GET a /buscar, con su etiqueta', () => {
  const html = armar();
  const [formulario] = etiquetas(html, 'form');
  assert.equal(formulario.role, 'search');
  assert.equal(formulario.action, '/buscar');
  assert.equal(formulario.method, 'get');
  assert.ok(Object.hasOwn(formulario, 'data-buscador'));
  const [campo] = etiquetas(html, 'input');
  assert.equal(campo.name, 'q');
  assert.equal(campo.type, 'search');
  // Busca en los cinco grupos de search.mjs: el texto de ayuda nombra también a los proveedores.
  assert.equal(campo.placeholder, 'Busca un cliente, un proveedor, un RUT, un folio o un producto');
  assert.ok(etiquetas(html, 'label').some((l) => l.for === campo.id));
  assert.match(html, /<kbd aria-hidden="true">⌘K<\/kbd>/);
});

test('el menú del teléfono se pliega con <details>, sin JavaScript', () => {
  const html = armar();
  const plegable = /<details class="menu-plegable">([\s\S]*?)<\/details>/.exec(html)?.[1] ?? '';
  assert.match(plegable, /<summary>[\s\S]*<span>Menú<\/span>[\s\S]*<\/summary>/);
  // El menú es uno solo: el <details> lo abre y lo cierra por CSS.
  assert.equal(etiquetas(html, 'nav').filter((n) => n['aria-label'] === 'Secciones').length, 1);
});

test('ui.js va en toda página, con defer, y los scripts de cada pantalla después', () => {
  const html = armar({ scripts: ['https://widget.enrolamiento.cl/v1/enrolamiento.js', '/public/journey.js'] });
  const scripts = etiquetas(html, 'script');
  assert.deepEqual(scripts[0], { src: '/public/ui.js', defer: '' });
  assert.deepEqual(scripts.slice(1).map((s) => s.src), ['https://widget.enrolamiento.cl/v1/enrolamiento.js', '/public/journey.js']);
  assert.ok(html.indexOf('/public/ui.js') < html.indexOf('</head>'));
  assert.deepEqual(etiquetas(armar(), 'script'), [{ src: '/public/ui.js', defer: '' }]);
});

test('el marco no trae nada en línea y escapa la marca, el título y los scripts', () => {
  const html = pagina(
    { modo: 'real', marca: { nombre: '<img src=x onerror=a()>', color: '#000000' } },
    { titulo: '"><script>b()</script>', actual: '/', cuerpo: '<h1>x</h1>', scripts: ['/public/"onload="c()'], migas: [{ texto: 'x', href: 'javascript:"><b>' }] },
  );
  assert.equal(enLinea(html), null);
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<script>b()'));
  assert.ok(!html.includes('"onload="'));
  assert.ok(!html.includes('"><b>'));
  // El ERP es de demostración: lo dice junto a la marca, sin el detalle del modo (está en Configuración).
  assert.match(html, /<span class="insignia marca-demo">Demo<\/span>/);
  assert.doesNotMatch(html, /Modo real|Ejemplo de integración/);
});

test('la tabla de una lista va en su caja con desplazamiento propio, y sin filas dice por qué', () => {
  const html = tabla([{ titulo: 'Folio', numerica: true }, { titulo: 'Cliente' }], ['<tr><td>1</td><td>A</td></tr>'], 'Nada');
  assert.match(html, /<div class="tarjeta tabla-caja">\s*<table class="tabla">/);
  assert.match(html, /<th scope="col" class="num">Folio<\/th><th scope="col">Cliente<\/th>/);
  assert.match(tabla([{ titulo: 'Folio' }], [], '<b>Nada</b>'), /<p class="tarjeta tabla-vacia">&lt;b&gt;Nada&lt;\/b&gt;<\/p>/);
});

test('numero() escribe entero un número desde 1e21, donde toFixed pasaría a notación exponencial', () => {
  assert.equal(numero(1e21), '1.000.000.000.000.000.000.000');
  assert.equal(numero(-1e21), '-1.000.000.000.000.000.000.000');
  assert.equal(numero(1.5e21), '1.500.000.000.000.000.000.000');
  assert.equal(numero(999999999999999.9), '999.999.999.999.999,875');
  assert.equal(monto(-2e21), '-$2.000.000.000.000.000.000.000');
  assert.equal(numero(Number.MAX_VALUE).replaceAll('.', ''), BigInt(Number.MAX_VALUE).toString());
});

test('hrefDeDocumento: la ruta del libro y el id codificado', () => {
  assert.equal(hrefDeDocumento('/ventas', '11111111-1_33_1201'), '/ventas/11111111-1_33_1201');
  assert.equal(hrefDeDocumento('/compras', 'a/b?c#d e'), '/compras/a%2Fb%3Fc%23d%20e');
  assert.equal(hrefDeDocumento('/ventas', '..'), '/ventas/..'.replace('..', encodeURIComponent('..')));
});
