// La guarda G8 se prueba a sí misma: con vistas de juguete, buenas y malas, dice lo que tiene que decir. Una
// guarda que no ve un ${dato} sin escapar daría por buena cualquier vista; una que ve problemas donde no hay
// obligaría a escribir raro. Las dos cosas se prueban acá; escape.test.mjs la corre sobre las vistas de verdad.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ErrorDeLectura, leerModulo, revisarScript, revisarVistas, tokenizar } from './plantillas.mjs';

// Un layout de juguete con los nombres del de verdad: la guarda confía en escapar y numero por su nombre y su
// módulo (escape.test.mjs prueba que los de verdad escapan).
const LAYOUT = `
export function escapar(valor) { return String(valor).replaceAll('<', '&lt;'); }
export function numero(valor) { return String(valor); }
export function fecha(valor) { return String(valor); }
export function pagina(config, { titulo, cuerpo: cuerpoHtml }) { return \`<title>\${escapar(titulo)}</title><main>\${cuerpoHtml}</main>\`; }
`;
const IMPORTA = "import { escapar, numero, fecha, pagina } from './layout.mjs';\n";

// Los problemas de una vista de juguete (con su layout), como 'línea: motivo'.
function problemas(vista, otras = {}) {
  const { problemas: lista } = revisarVistas({ 'views/layout.mjs': LAYOUT, 'views/vista.mjs': IMPORTA + vista, ...otras });
  return lista.map((p) => `${p.archivo}:${p.linea - (p.archivo === 'views/vista.mjs' ? 1 : 0)} ${p.motivo}`);
}
const sinProblemas = (vista, otras) => assert.deepEqual(problemas(vista, otras), []);
// Que haya un problema en la línea `linea` de la vista (contando desde 1, sin el import), que diga `dice`.
function conProblema(vista, linea, dice, otras) {
  const lista = problemas(vista, otras);
  assert.ok(
    lista.some((p) => p.startsWith(`views/vista.mjs:${linea} `) && dice.test(p)),
    `se esperaba un problema en la línea ${linea} que dijera ${dice}, y hubo: ${JSON.stringify(lista, null, 2)}`,
  );
}

test('el tokenizador distingue una expresión regular de una división, y sigue plantillas anidadas', () => {
  const { tokens } = tokenizar('const a = b / 2 / c; const r = /<b>\\/[/]/g; const t = `x${ { k: `y${1}` }.k }z`;');
  assert.deepEqual(tokens.filter((t) => t.tipo === 'regex').map((t) => t.valor), ['/<b>\\/[/]/g']);
  const plantilla = tokens.find((t) => t.tipo === 'plantilla');
  assert.deepEqual(plantilla.textos, ['x', 'z']);
  assert.equal(plantilla.expresiones[0].tokens.filter((t) => t.tipo === 'plantilla').length, 1);
  // Un } dentro de una cadena dentro de ${…} no cierra la interpolación.
  const otra = tokenizar("`a${'}'}b`").tokens[0];
  assert.deepEqual(otra.textos, ['a', 'b']);
});

test('los comentarios y las cadenas no son plantillas', () => {
  sinProblemas("// Un ejemplo de lo que no se hace: `<b>${dato}</b>`\n/* ni `<i>${otro}</i>` */\nexport const TEXTO = '<b>${dato}</b>';");
});

test('lo que la guarda no sabe leer es un error, no un aprobado', () => {
  assert.throws(() => leerModulo('switch (a) { case 1: break; }'), ErrorDeLectura);
  assert.throws(() => leerModulo('const a = `sin cerrar'), /línea 1/);
  assert.throws(() => leerModulo('export default 1;'), ErrorDeLectura);
});

test('G8 acepta lo que escapa, lo que es un literal, una cuenta o HTML de una vista', () => {
  sinProblemas(`
const TITULOS = { a: 'Uno', b: ['Dos', 'Tres'] };
const ALTO = 200;
export function negrita(texto) { return \`<b>\${escapar(texto)}</b>\`; }
export function tarjeta(d, i) {
  const nombreHtml = escapar(d.nombre);
  const filasHtml = d.filas.map((f) => \`<tr><td>\${escapar(f)}</td><td>\${numero(f.n)}</td></tr>\`);
  filasHtml.push('<tr></tr>', negrita(d.pie));
  let pieHtml = '';
  if (d.pie) pieHtml = \`<p>\${negrita(d.pie)}</p>\`;
  pieHtml += '<hr>';
  return \`<section data-i="\${i * 2}" data-alto="\${ALTO - 8}" data-mayor="\${i > 3}" data-redondo="\${Math.round(d.x)}">
    <h2>\${TITULOS.a} \${TITULOS[d.cual]} \${TITULOS.b[0]}</h2>
    \${d.activo ? '<span class="activo">Activo</span>' : ''}
    \${d.aviso ? \`<p>\${escapar(d.aviso)}</p>\` : ''}
    <p>\${nombreHtml} \${escapar(fecha(d.fecha))} \${String(escapar(d.otro))}</p>
    <table>\${filasHtml.join('')}</table>
    <ul>\${d.items.filter(Boolean).map(negrita).join('\\n')}</ul>
    <ol>\${d.items.map((x) => { const y = escapar(x); return \`<li>\${y === '' ? '—' : escapar(y)}</li>\`; }).join('')}</ol>
    \${pieHtml}\${otraMas(d)}
  </section>\`;
}
// Se usa antes de declararse: la guarda deduce las funciones seguras hasta que no cambia nada.
function otraMas(d) { return d.x ? negrita(d.x) : ''; }
export function paginaDeJuguete(config, d) { return pagina(config, { titulo: d.titulo, cuerpo: \`<div>\${tarjeta(d, 1)}</div>\` }); }
`);
});

test('G8 acepta un ${…} entre comillas dobles o simples, y un = en el texto fuera de una etiqueta', () => {
  sinProblemas(`
export const f = (d) => \`<a href="/x?a=\${escapar(d.a)}&b=\${numero(d.b)}" title='\${escapar(d.t)}'>a=\${escapar(d.c)}</a>
  <p>total = \${numero(d.n)}</p><img alt="x > y = \${escapar(d.z)}">\`;
`);
});

test('G8 acepta una función segura de otra vista y una constante importada', () => {
  const otra = "export const ROTULO = 'Total';\nexport const celda = (v) => `<td>${escapar(v)}</td>`;\nimport { escapar } from './layout.mjs';";
  sinProblemas("import { celda, ROTULO } from './otra.mjs';\nexport const fila = (d) => `<tr>${celda(d.a)}<th>${ROTULO}</th></tr>`;", { 'views/otra.mjs': otra });
  // Y la misma función, si en su vista deja de escapar, ya no es segura donde se importa.
  const insegura = "export const ROTULO = 'Total';\nexport const celda = (v) => `<td>${v}</td>`;";
  conProblema("import { celda, ROTULO } from './otra.mjs';\nexport const fila = (d) => `<tr>${celda(d.a)}<th>${ROTULO}</th></tr>`;", 2, /celda\(\) puede devolver un dato/, { 'views/otra.mjs': insegura });
});

// Cada caso malo: la vista, la línea del problema y lo que tiene que decir el motivo.
const MALOS = {
  'un nombre sin escapar': ['export const f = (dato) => `<b>${dato}</b>`;', 1, /«dato» puede traer un dato/],
  'una propiedad sin escapar': ['export const f = (d) => `<b>${d.nombre}</b>`;', 1, /«d\.nombre»/],
  'fecha(), que no escapa': ['export const f = (d) => `<b>${fecha(d.fecha)}</b>`;', 1, /fecha\(\) puede devolver un dato sin escapar/],
  'una rama del ?: sin escapar': ['export const f = (d) => `<b>${d.a ? escapar(d.a) : d.b}</b>`;', 1, /«d\.b»/],
  'un || con un dato': ['export const f = (d) => `<b>${d.a || escapar(d.b)}</b>`;', 1, /«d\.a»/],
  'una lista que no armó una vista': ['export const f = (lista) => `<ul>${lista.join("")}</ul>`;', 1, /«lista» es una lista/],
  'un map que devuelve datos': ['export const f = (d) => `<ul>${d.xs.map((x) => x.nombre).join("")}</ul>`;', 1, /«x\.nombre»/],
  'un map con una función que no se ve': ['export const f = (d, g) => `<ul>${d.xs.map(g).join("")}</ul>`;', 1, /«g» no se sabe qué devuelve/],
  'una plantilla anidada con un dato': ['export const f = (d) => `<b>${d.a ? `<i>${d.a}</i>` : ""}</b>`;', 1, /«d\.a»/],
  'HTML armado con +': ["export const f = (d) => '<b>' + d.nombre + '</b>';", 1, /HTML armado con \+/],
  'HTML armado con +=': ["export function f(d) { let s = '';\n s += '<b>' + escapar(d.a);\n s += '<i>';\n return s; }", 3, /HTML armado con \+=.*«s»/],
  'una lista con un trozo de HTML': ["export const f = (d) => ['<li>', d.nombre, '</li>'].join('');", 1, /una lista con trozos de HTML/],
  'HTML metido con replace': ["export const f = (d) => escapar(d.texto).replace('x', '<mark>x</mark>');", 1, /mete HTML en un texto/],
  'una constante en mayúsculas que no es literal': ['const TITULO = globalThis.titulo;\nexport const f = () => `<h1>${TITULO}</h1>`;', 2, /«TITULO»/],
  'una constante en mayúsculas con let': ["let TITULO = 'a';\nexport const f = () => `<h1>${TITULO}</h1>`;", 2, /«TITULO»/],
  'un await': ['export const f = async (d) => `<b>${await d}</b>`;', 1, /await/],
  'un new': ['export const f = (d) => `<b>${new String(d)}</b>`;', 1, /no se sabe qué trae/],
  'una plantilla etiquetada': ['export const f = (d) => `<b>${String.raw`${d}`}</b>`;', 1, /no se sabe qué trae/],
  // escapar() no toca los espacios: sin comillas, «x onfocus=algo» suma un atributo.
  'un valor de atributo sin comillas': ['export const f = (d) => `<a class="c" href=${escapar(d.url)}>x</a>`;', 1, /atributo sin comillas/],
  'un valor de atributo sin comillas, con espacios': ['export const f = (d) => `<td\n  data-n = ${numero(d.n)}>x</td>`;', 2, /atributo sin comillas/],
  'un atributo sin comillas en una plantilla que empieza dentro de la etiqueta': ['export const f = (d) => ` data-x=${escapar(d.x)}>`;', 1, /atributo sin comillas/],
};

for (const [nombre, [vista, linea, dice]] of Object.entries(MALOS)) {
  test(`G8 ve ${nombre}`, () => conProblema(vista, linea, dice));
}

const HTML_QUE_MIENTE = {
  'una variable …Html con un dato': ['export function f(d) {\n  const filaHtml = d.nombre;\n  return `<tr>${filaHtml}</tr>`;\n}', 2, /«filaHtml» se llama …Html, pero/],
  'una variable …Html reasignada con un dato': ["export function f(d) {\n  let filaHtml = '';\n  filaHtml = d.nombre;\n  return `<tr>${filaHtml}</tr>`;\n}", 3, /«filaHtml» se llama …Html/],
  'una variable …Html que crece con +=': ["export function f(d) {\n  let filaHtml = '';\n  filaHtml += d.nombre;\n  return `<tr>${filaHtml}</tr>`;\n}", 3, /«filaHtml» se llama …Html/],
  'una lista …Html con un push de un dato': ['export function f(d) {\n  const filasHtml = [];\n  filasHtml.push(escapar(d.a), d.b);\n  return `<tr>${filasHtml.join("")}</tr>`;\n}', 3, /push\(\) le mete algo/],
  'una lista …Html con un elemento asignado': ['export function f(d) {\n  const filasHtml = [];\n  filasHtml[0] = d.b;\n  return `<tr>${filasHtml.join("")}</tr>`;\n}', 3, /es parte de un …Html/],
  'un …Html que sale de desarmar un dato': ['export function f(d) {\n  const { filaHtml } = d;\n  return `<tr>${filaHtml}</tr>`;\n}', 2, /sale de desarmar un valor/],
  'un …Html que sale de recorrer datos': ['export function f(d) {\n  for (const filaHtml of d) { globalThis.x = `<tr>${filaHtml}</tr>`; }\n}', 2, /sale de recorrer un valor/],
  'una propiedad …Html con un dato': ['export const f = (d) => ({ filaHtml: d.nombre });', 1, /la propiedad «filaHtml»/],
  'un parámetro …Html en una función sin nombre': ['export const f = (xs) => xs.map((filaHtml) => `<tr>${filaHtml}</tr>`);', 1, /función sin nombre/],
  'una función …Html que devuelve un dato': ['export function celdaHtml(d) { return d.nombre; }\nexport const f = (d) => `<td>${celdaHtml(d)}</td>`;', 1, /celdaHtml\(\) se llama …Html, pero no todo lo que devuelve es seguro/],
  'un valor por omisión que no es seguro': ['export function f(filaHtml = globalThis.x) { return `<tr>${filaHtml}</tr>`; }', 1, /valor por omisión/],
};

for (const [nombre, [vista, linea, dice]] of Object.entries(HTML_QUE_MIENTE)) {
  test(`G8 ve ${nombre}`, () => conProblema(vista, linea, dice));
}

test('G8 revisa cada llamada a una función que recibe HTML', () => {
  const tabla = 'function tabla(titulo, filasHtml) { return `<table><caption>${escapar(titulo)}</caption>${filasHtml.join("")}</table>`; }\n';
  sinProblemas(`${tabla}export const f = (d) => tabla(d.titulo, d.xs.map((x) => \`<tr>\${escapar(x)}</tr>\`));`);
  conProblema(`${tabla}export const f = (d) => tabla(d.titulo, d.xs);`, 2, /tabla\(…\) espera HTML en el argumento 2/);
  conProblema(`${tabla}export const f = (d) => tabla(...d.args);`, 2, /con \.\.\.lista no se ve/);
  conProblema(`${tabla}export const f = (d) => d.xs.map(tabla);`, 2, /«tabla» recibe HTML: se llama, no se pasa como valor/);
  // Igual con una flecha en una constante: declararla no es pasarla como valor.
  const flecha = 'const celdas = (celdasHtml) => `<tr>${celdasHtml.join("")}</tr>`;\n';
  sinProblemas(`${flecha}export const f = (d) => celdas(d.xs.map((x) => \`<td>\${escapar(x)}</td>\`));`);
  conProblema(`${flecha}export const f = (d) => celdas(d.xs);`, 2, /celdas\(…\) espera HTML en el argumento 1/);
  conProblema(`${flecha}export const g = celdas;`, 2, /«celdas» recibe HTML/);
  // pagina(config, { cuerpo }) desarma cuerpo en cuerpoHtml: cada llamada pasa un cuerpo seguro, escrito ahí.
  conProblema('export const f = (config, d) => pagina(config, { titulo: d.t, cuerpo: d.html });', 1, /pagina\(…\) espera HTML en «cuerpo»: «d\.html»/);
  conProblema('export const f = (config, d) => pagina(config, d.opciones);', 1, /espera un objeto escrito ahí mismo/);
  conProblema('export const f = (config, d) => pagina(config, { titulo: "x", ...d });', 1, /con \.\.\.objeto no se ve/);
  conProblema('export const f = (config, d) => pagina(config, { [d.clave]: d.valor });', 1, /una clave computada/);
});

test('G8 confía solo en el escapar y el numero de layout.mjs', () => {
  // Otro escapar, declarado en una vista: no escapa nada, y la guarda no se deja engañar por el nombre.
  const otra = 'export function escapar(v) { return v; }\nexport const numero = (v) => v;';
  conProblema("import { escapar } from './otra.mjs';\nexport const f = (d) => `<b>${escapar(d)}</b>`;", 0, /escapar se importa de views\/otra\.mjs/, { 'views/otra.mjs': otra });
  assert.ok(problemas('', { 'views/otra.mjs': otra }).some((p) => /views\/otra\.mjs:1 escapar\(\) se declara fuera de layout\.mjs/.test(p)));
  // Un parámetro que tapa a escapar o a una función segura: lo que se llama ya no es la función.
  conProblema('export const f = (d, escapar) => `<b>${escapar(d)}</b>`;', 1, /«escapar» puede devolver|escapar\(\) puede devolver/);
  conProblema('const negrita = (t) => `<b>${escapar(t)}</b>`;\nexport const f = (d) => [1].map((negrita) => `<p>${negrita(d)}</p>`);', 2, /negrita\(\) puede devolver un dato/);
});

test('los scripts del navegador no arman HTML con texto', () => {
  const malos = {
    'el.innerHTML = texto;': /innerHTML/,
    "el['innerHTML'] = texto;": /innerHTML/,
    'el.outerHTML = texto;': /outerHTML/,
    "el.insertAdjacentHTML('beforeend', texto);": /insertAdjacentHTML/,
    'document.write(texto);': /document\.write/,
    'document.writeln(texto);': /document\.writeln/,
    "new DOMParser().parseFromString(texto, 'text/html');": /DOMParser|parseFromString/,
    'document.createRange().createContextualFragment(texto);': /createContextualFragment/,
    'marco.srcdoc = texto;': /srcdoc/,
    'eval(texto);': /eval/,
    'new Function(texto)();': /Function/,
    "setTimeout('hacer()', 10);": /setTimeout con un texto/,
    "el.setAttribute('onclick', texto);": /setAttribute\('onclick'/,
    "crear('a', { onclick: texto });": /«onclick:» como atributo/,
    'const t = `${a}innerHTML`;': /sumidero dentro de una plantilla/,
  };
  for (const [fuente, dice] of Object.entries(malos)) {
    const lista = revisarScript(`const a = 1;\n${fuente}`);
    assert.ok(lista.some((p) => p.linea === 2 && dice.test(p.motivo)), `${fuente}: ${JSON.stringify(lista)}`);
  }
  // Lo de siempre: textContent, createElement, setAttribute de un aria-, y un comentario que nombra a innerHTML.
  assert.deepEqual(revisarScript("// Nunca innerHTML: textContent.\nel.textContent = texto;\nel.setAttribute('aria-label', texto);\nsetTimeout(() => hacer(), 10);\ncrear('a', { href: x, 'aria-selected': 'false' });"), []);
});
