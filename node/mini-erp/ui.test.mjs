// public/ui.js sin navegador: el script corre en node:vm sobre el DOM de mentira de testing/dom.mjs,
// con el reloj, los cuadros de animación, fetch y el portapapeles en manos de la prueba. Así se prueban
// la espera al teclear y que una respuesta vieja no pise a una nueva sin depender del tiempo real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { crearDocumento, tecla } from './testing/dom.mjs';

const JS = await readFile(new URL('./public/ui.js', import.meta.url), 'utf8');
const vuelta = () => new Promise((listo) => setImmediate(listo));

// Un reloj que avanza solo cuando la prueba lo pide.
function reloj() {
  let ahora = 0;
  let siguiente = 1;
  const pendientes = new Map();
  return {
    setTimeout: (fn, ms = 0) => {
      pendientes.set(siguiente, { fn, cuando: ahora + ms });
      return siguiente++;
    },
    clearTimeout: (id) => pendientes.delete(id),
    avanzar(ms) {
      const hasta = ahora + ms;
      for (;;) {
        const [id, proximo] = [...pendientes.entries()].filter(([, t]) => t.cuando <= hasta).sort((a, b) => a[1].cuando - b[1].cuando)[0] ?? [];
        if (!proximo) break;
        pendientes.delete(id);
        ahora = proximo.cuando;
        proximo.fn();
      }
      ahora = hasta;
    },
  };
}

// Corre ui.js sobre una página que arma `pagina(documento)`. Las opciones quitan APIs del navegador.
// direccion: { pathname, search, hash } de la página; con ella llegan también history (salvo sinHistorial),
// URLSearchParams (salvo sinURLSearchParams) y los oyentes de la ventana (pageshow).
function correr(pagina, { sinAbortController = false, sinFetch = false, sinDialogo = false, sinPortapapeles = false, sinAnimacion = false, sinMatchMedia = false, movimientoReducido = false, portapapelesFalla = false, direccion = null, sinHistorial = false, sinURLSearchParams = false, historialFalla = false } = {}) {
  const documento = crearDocumento({ sinDialogo });
  pagina?.(documento);
  const tiempo = reloj();
  const pedidos = [];
  const copiados = [];
  const cuadros = [];
  const navegaciones = [];
  const contexto = {
    document: documento,
    setTimeout: tiempo.setTimeout,
    clearTimeout: tiempo.clearTimeout,
    ...(sinAbortController ? {} : { AbortController }),
    location: { assign: (href) => navegaciones.push(href) },
    navigator: sinPortapapeles
      ? {}
      : { clipboard: { writeText: async (texto) => { if (portapapelesFalla) throw new Error('sin permiso'); copiados.push(texto); } } },
  };
  // fetch queda pendiente hasta que la prueba lo responde, para elegir el orden de llegada.
  if (!sinFetch) {
    contexto.fetch = (url, opciones = {}) =>
      new Promise((resolver, rechazar) => {
        const pedido = {
          url,
          opciones,
          responder: (datos) => resolver({ ok: true, status: 200, json: async () => datos }),
          fallar: () => resolver({ ok: false, status: 500, json: async () => ({}) }),
        };
        opciones.signal?.addEventListener('abort', () => rechazar(new Error('abortado')));
        pedidos.push(pedido);
      });
  }
  const reemplazos = [];
  const ventana = new Map();
  if (direccion) {
    Object.assign(contexto.location, direccion);
    if (!sinHistorial) {
      contexto.history = {
        state: { de: 'antes' },
        replaceState(estado, titulo, url) {
          if (historialFalla) throw new Error('SecurityError');
          reemplazos.push({ estado, titulo, url });
        },
      };
    }
    if (!sinURLSearchParams) contexto.URLSearchParams = URLSearchParams;
    contexto.addEventListener = (tipo, oyente) => ventana.set(tipo, [...(ventana.get(tipo) ?? []), oyente]);
  }
  // Dispara un evento de la ventana (pageshow) con sus datos.
  const enLaVentana = (tipo, datos = {}) => (ventana.get(tipo) ?? []).forEach((oyente) => oyente({ type: tipo, ...datos }));
  if (!sinAnimacion) contexto.requestAnimationFrame = (fn) => cuadros.push(fn);
  if (!sinMatchMedia) contexto.matchMedia = (consulta) => ({ matches: movimientoReducido && consulta.includes('prefers-reduced-motion: reduce') });
  vm.createContext(contexto);
  vm.runInContext(JS, contexto);
  // Corre los cuadros pedidos hasta ahora, todos con la misma hora.
  const cuadro = (ms) => cuadros.splice(0).forEach((fn) => fn(ms));
  return { documento, contexto, tiempo, pedidos, copiados, cuadros, cuadro, navegaciones, reemplazos, enLaVentana };
}

// La página con el buscador del encabezado, como lo deja el layout.
const conBuscador = (documento) => {
  const campo = documento.crear('input', { id: 'q', name: 'q', type: 'search' });
  documento.body.append(documento.crear('form', { role: 'search', action: '/buscar', method: 'get', 'data-buscador': '' }, campo));
  documento.body.append(documento.crear('textarea', { id: 'nota' }));
  documento.body.append(documento.crear('button', { id: 'boton' }, 'Algo'));
};
const dialogoDe = (documento) => documento.querySelector('dialog.buscador-dialogo');
const campoDe = (documento) => documento.querySelector('#buscador-dialogo-q');
const escribir = (documento, texto) => {
  const campo = campoDe(documento);
  campo.value = texto;
  campo.dispatchEvent({ type: 'input' });
};
const RESPUESTA = (q) => ({
  q,
  total: 3,
  grupos: [
    { grupo: 'clientes', titulo: 'Clientes', total: 1, resultados: [{ texto: 'Constructora Los Robles SpA', detalle: '22222222-2 · 5 documentos', href: '/clientes/22222222-2', coincidencia: [17, 23], coincidenciaDetalle: null }] },
    {
      grupo: 'ventas',
      titulo: 'Ventas',
      total: 2,
      resultados: [
        { texto: 'Factura electrónica N° 1205', detalle: 'Los Robles · 18-06-2026', href: '/ventas/1_33_1205', coincidencia: null, coincidenciaDetalle: [4, 10] },
        { texto: 'Nota de crédito N° 51', detalle: 'Los Robles · 20-06-2026', href: '/ventas/1_61_51', coincidencia: null, coincidenciaDetalle: [4, 10] },
      ],
    },
  ],
});
const opcionesDe = (documento) => documento.querySelectorAll('[role="option"]');

test('el buscador abre con ⌘K, con Ctrl+K y con /, y lleva el foco al campo', () => {
  for (const [key, modificadores] of [['k', { metaKey: true }], ['K', { ctrlKey: true }], ['/', {}]]) {
    const { documento } = correr(conBuscador);
    const evento = tecla(documento.body, key, modificadores);
    assert.equal(dialogoDe(documento).open, true, `${key} ${JSON.stringify(modificadores)}`);
    assert.equal(evento.defaultPrevented, true, 'el navegador no hace lo suyo con el atajo');
    assert.equal(documento.activeElement, campoDe(documento));
  }
});

test('/ no abre mientras se escribe en un campo, ni con modificadores; K sola tampoco', () => {
  const { documento } = correr(conBuscador);
  tecla(documento.querySelector('#q'), '/');
  tecla(documento.querySelector('#nota'), '/');
  const editable = documento.crear('div');
  editable.isContentEditable = true;
  documento.body.append(editable);
  tecla(editable, '/');
  tecla(documento.body, '/', { ctrlKey: true });
  tecla(documento.body, 'k');
  tecla(documento.body, 'k', { metaKey: true, shiftKey: true });
  assert.equal(dialogoDe(documento).open, false);
  // ⌘K sí abre aunque se esté escribiendo en un campo.
  tecla(documento.querySelector('#nota'), 'k', { metaKey: true });
  assert.equal(dialogoDe(documento).open, true);
});

test('al cerrar, el foco vuelve a donde estaba; el botón Esc y el fondo cierran', () => {
  const { documento } = correr(conBuscador);
  const boton = documento.querySelector('#boton');
  boton.focus();
  tecla(boton, 'k', { metaKey: true });
  assert.equal(documento.activeElement, campoDe(documento));
  dialogoDe(documento).close(); // Esc: lo hace el <dialog> nativo
  assert.equal(documento.activeElement, boton);

  tecla(boton, '/');
  // Su nombre empieza con lo que se ve escrito (WCAG 2.5.3): quien lo dicta en voz alta dice «Esc».
  const cerrar = documento.querySelector('.buscador-dialogo-cerrar');
  assert.ok(cerrar.getAttribute('aria-label').startsWith(`${cerrar.textContent}:`), cerrar.getAttribute('aria-label'));
  cerrar.click();
  assert.equal(dialogoDe(documento).open, false);
  assert.equal(documento.activeElement, boton);

  tecla(boton, '/');
  dialogoDe(documento).dispatchEvent({ type: 'click' });
  assert.equal(dialogoDe(documento).open, false);
});

test('lo escrito en el encabezado pasa al diálogo y se busca al abrir; el clic en el campo abre', async () => {
  const { documento, pedidos } = correr(conBuscador);
  documento.querySelector('#q').value = 'robles';
  documento.querySelector('#q').click();
  assert.equal(dialogoDe(documento).open, true);
  assert.equal(campoDe(documento).value, 'robles');
  await vuelta();
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].url, '/buscar?q=robles&formato=json');
});

test('espera 120 ms después de la última tecla, y pide una sola vez', async () => {
  const { documento, tiempo, pedidos } = correr(conBuscador);
  tecla(documento.body, '/');
  escribir(documento, 'r');
  tiempo.avanzar(100);
  escribir(documento, 'ro');
  tiempo.avanzar(100);
  escribir(documento, 'rob');
  tiempo.avanzar(119);
  await vuelta();
  assert.equal(pedidos.length, 0, 'todavía no');
  tiempo.avanzar(1);
  await vuelta();
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].url, '/buscar?q=rob&formato=json');
  assert.equal(pedidos[0].opciones.headers.accept, 'application/json');
});

test('la consulta va codificada en la URL, tal cual', async () => {
  const { documento, tiempo, pedidos } = correr(conBuscador);
  tecla(documento.body, '/');
  escribir(documento, 'a&formato=html#x %');
  tiempo.avanzar(120);
  await vuelta();
  assert.equal(pedidos[0].url, `/buscar?q=${encodeURIComponent('a&formato=html#x %')}&formato=json`);
});

test('una respuesta vieja no pisa a la nueva, llegue en el orden que llegue', async () => {
  const { documento, tiempo, pedidos } = correr(conBuscador);
  tecla(documento.body, '/');
  escribir(documento, 'ro');
  tiempo.avanzar(120);
  await vuelta();
  escribir(documento, 'rob');
  tiempo.avanzar(120);
  await vuelta();
  assert.equal(pedidos.length, 2);
  assert.equal(pedidos[0].opciones.signal.aborted, true, 'el pedido viejo se cancela');
  pedidos[1].responder(RESPUESTA('rob'));
  await vuelta();
  // El viejo llega tarde (si el servidor no atendió la cancelación): no se pinta.
  const viejo = { q: 'ro', total: 1, grupos: [{ grupo: 'clientes', titulo: 'Clientes', resultados: [{ texto: 'VIEJO', detalle: '', href: '/clientes/1-9', coincidencia: null }] }] };
  pedidos[0].responder(viejo);
  await vuelta();
  assert.ok(!documento.querySelector('#buscador-dialogo-lista').textContent.includes('VIEJO'));
  assert.equal(opcionesDe(documento).length, 4, 'tres resultados y «Ver todos»');

  // Y al revés: si el nuevo está en camino, el viejo que llega no se pinta.
  escribir(documento, 'robl');
  tiempo.avanzar(120);
  await vuelta();
  escribir(documento, 'roble');
  tiempo.avanzar(120);
  await vuelta();
  pedidos[2].responder(viejo);
  await vuelta();
  assert.ok(!documento.querySelector('#buscador-dialogo-lista').textContent.includes('VIEJO'));
});

test('sin AbortController, el número de pedido basta para que la respuesta vieja no se pinte', async () => {
  const { documento, tiempo, pedidos } = correr(conBuscador, { sinAbortController: true });
  tecla(documento.body, '/');
  escribir(documento, 'ro');
  tiempo.avanzar(120);
  await vuelta();
  escribir(documento, 'rob');
  tiempo.avanzar(120);
  await vuelta();
  assert.equal(pedidos[0].opciones.signal, undefined);
  pedidos[1].responder(RESPUESTA('rob'));
  await vuelta();
  pedidos[0].responder({ q: 'ro', total: 1, grupos: [{ titulo: 'Clientes', resultados: [{ texto: 'VIEJO', detalle: '', href: '/clientes/1-9' }] }] });
  await vuelta();
  assert.ok(!documento.querySelector('#buscador-dialogo-lista').textContent.includes('VIEJO'));
  assert.equal(opcionesDe(documento).length, 4);
  // Y un error del pedido viejo no borra los resultados nuevos.
  escribir(documento, 'robl');
  tiempo.avanzar(120);
  await vuelta();
  escribir(documento, 'roble');
  tiempo.avanzar(120);
  await vuelta();
  pedidos[3].responder(RESPUESTA('roble'));
  await vuelta();
  pedidos[2].fallar();
  await vuelta();
  assert.equal(opcionesDe(documento).length, 4);
});

test('la coincidencia va en un <mark> armado con nodos de texto, y un dato con HTML queda como texto', async () => {
  const { documento, tiempo, pedidos } = correr(conBuscador);
  tecla(documento.body, '/');
  escribir(documento, 'robles');
  tiempo.avanzar(120);
  await vuelta();
  const hostil = '<img src=x onerror=hostil()>';
  pedidos[0].responder({
    q: 'robles',
    total: 4,
    grupos: [
      {
        grupo: 'clientes',
        titulo: `Clientes ${hostil}`,
        resultados: [
          { texto: 'Constructora Los Robles SpA', detalle: '22222222-2', href: '/clientes/22222222-2', coincidencia: [17, 23] },
          { texto: hostil, detalle: hostil, href: '/clientes/33333333-3', coincidencia: [0, 4], coincidenciaDetalle: null },
          { texto: 'Fuera de rango', detalle: 'x', href: '/clientes/44444444-4', coincidencia: [3, 99] },
          { texto: 'Al revés', detalle: 'x', href: '/clientes/55555555-5', coincidencia: [4, 2] },
        ],
      },
    ],
  });
  await vuelta();
  const [primera, segunda, tercera, cuarta] = opcionesDe(documento);
  const marca = primera.querySelector('mark');
  assert.equal(marca.textContent, 'Robles');
  assert.equal(primera.querySelector('.buscador-opcion-texto').textContent, 'Constructora Los Robles SpA');
  assert.equal(segunda.querySelector('.buscador-opcion-texto').textContent, hostil);
  assert.equal(segunda.querySelector('mark').textContent, '<img');
  assert.equal(documento.querySelector('img'), null, 'el HTML del dato no se interpreta');
  assert.equal(tercera.querySelector('mark'), null);
  assert.equal(tercera.textContent.startsWith('Fuera de rango'), true);
  assert.equal(cuarta.querySelector('mark'), null);
  assert.equal(documento.querySelector('.buscador-grupo-titulo').textContent, `Clientes ${hostil}`);
});

test('solo enlaza rutas del propio ERP', async () => {
  const { documento, tiempo, pedidos } = correr(conBuscador);
  tecla(documento.body, '/');
  escribir(documento, 'x');
  tiempo.avanzar(120);
  await vuelta();
  const r = (href) => ({ texto: href, detalle: '', href });
  pedidos[0].responder({ q: 'x', total: 4, grupos: [{ titulo: 'Clientes', resultados: [r('//otro.example/x'), r('javascript:alert(1)'), r('https://otro.example'), r('/\\otro.example/x'), r('/\totro.example'), r('/clientes/1-9')] }] });
  await vuelta();
  assert.deepEqual(
    opcionesDe(documento).map((o) => o.getAttribute('href')),
    ['/clientes/1-9', '/buscar?q=x'],
  );
});

test('flechas, Enter y «Ver todos»', async () => {
  const { documento, tiempo, pedidos, navegaciones } = correr(conBuscador);
  tecla(documento.body, '/');
  escribir(documento, 'robles');
  tiempo.avanzar(120);
  await vuelta();
  pedidos[0].responder(RESPUESTA('robles'));
  await vuelta();
  const campo = campoDe(documento);
  const opciones = opcionesDe(documento);
  assert.equal(campo.getAttribute('aria-expanded'), 'true');
  assert.equal(campo.getAttribute('aria-activedescendant'), opciones[0].id, 'la primera queda elegida');
  assert.equal(documento.querySelector('.buscador-dialogo-estado').textContent, '3 resultados. Flechas para elegir y Enter para abrir.');

  assert.equal(tecla(campo, 'ArrowDown').defaultPrevented, true);
  assert.equal(campo.getAttribute('aria-activedescendant'), opciones[1].id);
  assert.equal(opciones[1].getAttribute('aria-selected'), 'true');
  assert.equal(opciones[0].getAttribute('aria-selected'), 'false');
  tecla(campo, 'ArrowUp');
  tecla(campo, 'ArrowUp');
  assert.equal(campo.getAttribute('aria-activedescendant'), opciones[3].id, 'de la primera, arriba da la vuelta al final');
  assert.equal(opciones[3].getAttribute('href'), '/buscar?q=robles');
  tecla(campo, 'ArrowDown');
  tecla(campo, 'ArrowDown');
  const enter = tecla(campo, 'Enter');
  assert.equal(enter.defaultPrevented, true);
  assert.deepEqual(navegaciones, ['/ventas/1_33_1205']);
});

test('con una búsqueda en camino, Enter envía el formulario en vez de abrir un resultado viejo', async () => {
  const { documento, tiempo, pedidos, navegaciones } = correr(conBuscador);
  tecla(documento.body, '/');
  escribir(documento, 'rob');
  tiempo.avanzar(120);
  await vuelta();
  pedidos[0].responder(RESPUESTA('rob'));
  await vuelta();
  escribir(documento, 'robles');
  const enter = tecla(campoDe(documento), 'Enter');
  assert.equal(enter.defaultPrevented, false, 'el formulario del diálogo lleva a /buscar?q=robles');
  assert.deepEqual(navegaciones, []);
  const formulario = dialogoDe(documento).querySelector('form');
  assert.equal(formulario.getAttribute('action'), '/buscar');
  assert.equal(formulario.getAttribute('method'), 'get');
});

test('si lo que calzó no tiene enlace, no dice «Nada»: ofrece la página con los resultados', async () => {
  const { documento, tiempo, pedidos } = correr(conBuscador);
  tecla(documento.body, '/');
  escribir(documento, 'tubo');
  tiempo.avanzar(120);
  await vuelta();
  pedidos[0].responder({ q: 'tubo', total: 1, grupos: [{ titulo: 'Productos', resultados: [{ texto: 'Tubo 1/2', detalle: 'TUB-1/2', href: null }] }] });
  await vuelta();
  assert.deepEqual(opcionesDe(documento).map((o) => o.getAttribute('href')), ['/buscar?q=tubo']);
  assert.doesNotMatch(documento.querySelector('.buscador-dialogo-estado').textContent, /Nada/);
});

test('sin resultados, vacío, o con el servidor caído, lo dice y no lanza', async () => {
  const { documento, tiempo, pedidos } = correr(conBuscador);
  tecla(documento.body, '/');
  const estado = () => documento.querySelector('.buscador-dialogo-estado').textContent;
  assert.match(estado(), /Escribe/);
  escribir(documento, '   ');
  tiempo.avanzar(500);
  await vuelta();
  assert.equal(pedidos.length, 0, 'una consulta de espacios no pide nada');

  escribir(documento, 'zzz');
  tiempo.avanzar(120);
  await vuelta();
  pedidos[0].responder({ q: 'zzz', total: 0, grupos: [] });
  await vuelta();
  assert.equal(opcionesDe(documento).length, 0);
  assert.match(estado(), /Nada con «zzz»/);
  assert.equal(campoDe(documento).getAttribute('aria-expanded'), 'false');

  escribir(documento, 'caido');
  tiempo.avanzar(120);
  await vuelta();
  pedidos[1].fallar();
  await vuelta();
  assert.match(estado(), /No se pudo buscar/);

  escribir(documento, 'basura');
  tiempo.avanzar(120);
  await vuelta();
  pedidos[2].responder('no es un objeto');
  await vuelta();
  assert.match(estado(), /Nada con «basura»/);
});

test('cerrar el diálogo cancela la búsqueda en camino', async () => {
  const { documento, tiempo, pedidos } = correr(conBuscador);
  tecla(documento.body, '/');
  escribir(documento, 'rob');
  dialogoDe(documento).close();
  tiempo.avanzar(500);
  await vuelta();
  assert.equal(pedidos.length, 0);
});

// ---- Contadores

const conCifras = (documento) => {
  for (const [contar, texto] of [['2185049', '$2.185.049'], ['20', '20'], ['-1500', '-$1.500'], ['no', '$9']]) {
    documento.body.append(documento.crear('span', { class: 'solo-lectores' }, texto));
    documento.body.append(documento.crear('span', { 'aria-hidden': 'true', 'data-contar': contar }, texto));
  }
};
const contadores = (documento) => documento.querySelectorAll('[data-contar]');

test('el contador cuenta desde cero y termina en el valor exacto, una sola vez', () => {
  const { documento, cuadro, cuadros } = correr(conCifras);
  const [plata, cantidad, negativo, invalido] = contadores(documento);
  assert.equal(plata.textContent, '$0');
  assert.equal(negativo.textContent, '-$0');
  assert.equal(invalido.textContent, '$9', 'un data-contar que no es número no se toca');
  cuadro(1000); // el primer cuadro fija el inicio
  cuadro(1300);
  const medio = Number(plata.textContent.replace(/\D/g, ''));
  assert.ok(medio > 0 && medio < 2185049, `a medio camino: ${plata.textContent}`);
  assert.match(plata.textContent, /^\$\d{1,3}(\.\d{3})*$/, 'con separador de miles');
  cuadro(1600);
  assert.equal(plata.textContent, '$2.185.049');
  assert.equal(cantidad.textContent, '20');
  assert.equal(negativo.textContent, '-$1.500');
  assert.equal(cuadros.length, 0, 'terminó: no pide más cuadros');
  // El texto para lectores de pantalla nunca cambió.
  assert.deepEqual(documento.querySelectorAll('.solo-lectores').map((e) => e.textContent), ['$2.185.049', '20', '-$1.500', '$9']);
  assert.equal(plata.dataset.contado, 'si');
});

test('el contador no vuelve a contar si el script corre otra vez', () => {
  const { documento, contexto, cuadro, cuadros } = correr(conCifras);
  cuadro(0);
  cuadro(600);
  vm.runInContext(JS, contexto);
  assert.equal(cuadros.length, 0);
  assert.equal(contadores(documento)[0].textContent, '$2.185.049');
});

test('con movimiento reducido, sin matchMedia o sin requestAnimationFrame, no cuenta', () => {
  for (const opciones of [{ movimientoReducido: true }, { sinMatchMedia: true }, { sinAnimacion: true }]) {
    const { documento, cuadros } = correr(conCifras, opciones);
    assert.equal(cuadros.length, 0, JSON.stringify(opciones));
    assert.deepEqual(contadores(documento).map((e) => e.textContent), ['$2.185.049', '20', '-$1.500', '$9'], JSON.stringify(opciones));
  }
});

// ---- El cartel de llegada: no se repite

// El cartel como lo deja views/home.mjs, con una cifra que cuenta.
const conCartel = (documento) => {
  const cifra = documento.crear('span', { 'aria-hidden': 'true', 'data-contar': '30' }, '30');
  documento.body.append(documento.crear('section', { class: 'llegada', 'data-llegada': '' }, documento.crear('h2', {}, 'Tus datos ya están aquí'), cifra, documento.crear('a', { href: '/' }, 'Cerrar')));
};
const cartelDe = (documento) => documento.querySelector('[data-llegada]');
const AL_LLEGAR = { pathname: '/', search: '?llego=1', hash: '' };

test('con el cartel en la página, la dirección pierde el ?llego=1 sin recargar, y el cartel se queda', () => {
  const { documento, reemplazos, navegaciones, cuadros } = correr(conCartel, { direccion: AL_LLEGAR });
  assert.deepEqual(reemplazos, [{ estado: { de: 'antes' }, titulo: '', url: '/' }], 'reemplaza, conservando el estado de la entrada');
  assert.deepEqual(navegaciones, [], 'sin navegar');
  assert.equal(cartelDe(documento).hidden, false, 'el cartel visto sigue en pantalla');
  assert.equal(cuadros.length, 1, 'y sus cifras cuentan igual');
});

test('lo demás de la dirección se queda: el año de las cifras y el #', () => {
  for (const [search, hash, esperada] of [
    ['?anio=2025&llego=1', '', '/?anio=2025'],
    ['?llego=1&anio=2025', '#cifras', '/?anio=2025#cifras'],
    ['?llego=1&llego=1', '', '/'],
    ['?llego=1', '#', '/#'],
  ]) {
    const { reemplazos } = correr(conCartel, { direccion: { pathname: '/', search, hash } });
    assert.deepEqual(reemplazos.map((r) => r.url), [esperada], `${search}${hash}`);
  }
});

test('sin el cartel, la dirección no se toca', () => {
  for (const search of ['?llego=1', '']) {
    const { reemplazos } = correr(conBuscador, { direccion: { pathname: '/', search, hash: '' } });
    assert.deepEqual(reemplazos, [], search);
  }
});

test('volver a esta página desde la caché del navegador (bfcache) oculta el cartel; una carga nueva no', () => {
  const { documento, enLaVentana } = correr(conCartel, { direccion: AL_LLEGAR });
  enLaVentana('pageshow', { persisted: false });
  assert.equal(cartelDe(documento).hidden, false, 'la primera vez que se muestra, se queda');
  enLaVentana('pageshow', { persisted: true });
  assert.equal(cartelDe(documento).hidden, true, 'de vuelta desde la caché, ya no');
});

test('sin history.replaceState, si falla, o sin URLSearchParams: no lanza, y lo demás funciona', () => {
  const sinHistorial = correr(conCartel, { direccion: AL_LLEGAR, sinHistorial: true });
  assert.equal(cartelDe(sinHistorial.documento).hidden, false, 'el cartel queda, con su enlace para cerrarlo');
  assert.equal(sinHistorial.cuadros.length, 1, 'las cifras cuentan igual');

  const falla = correr(conCartel, { direccion: AL_LLEGAR, historialFalla: true });
  assert.equal(falla.cuadros.length, 1, 'un replaceState que lanza no deja a las cifras sin contar');

  // Sin URLSearchParams, o con una dirección rara, el inicio a secas.
  assert.deepEqual(correr(conCartel, { direccion: AL_LLEGAR, sinURLSearchParams: true }).reemplazos.map((r) => r.url), ['/']);
  assert.deepEqual(correr(conCartel, { direccion: { pathname: '//otro.example/x', search: '?llego=1', hash: '' } }).reemplazos.map((r) => r.url), ['/']);
  assert.deepEqual(correr(conCartel, { direccion: { search: '?llego=1' } }).reemplazos.map((r) => r.url), ['/']);
});

// ---- Copiar

const conCopiar = (documento) => {
  documento.body.append(documento.crear('button', { type: 'button', 'data-copiar': '22.222.222-2', hidden: '' }, 'Copiar'));
  documento.body.append(documento.crear('p', { class: 'solo-lectores', 'aria-live': 'polite', 'data-anuncio': '' }));
};

test('copiar: copia, dice «Copiado», lo anuncia y vuelve a los 1,5 s', async () => {
  const { documento, copiados, tiempo } = correr(conCopiar);
  const boton = documento.querySelector('[data-copiar]');
  assert.equal(boton.hidden, false, 'con portapapeles, el botón se muestra');
  boton.click();
  await vuelta();
  assert.deepEqual(copiados, ['22.222.222-2']);
  assert.equal(boton.textContent, 'Copiado');
  assert.equal(boton.classList.contains('copiado'), true);
  assert.equal(documento.querySelector('[data-anuncio]').textContent, 'Copiado: 22.222.222-2');
  tiempo.avanzar(1499);
  assert.equal(boton.textContent, 'Copiado');
  tiempo.avanzar(1);
  assert.equal(boton.textContent, 'Copiar');
  assert.equal(boton.classList.contains('copiado'), false);
});

test('copiar dos veces seguidas no vuelve antes de tiempo', async () => {
  const { documento, tiempo } = correr(conCopiar);
  const boton = documento.querySelector('[data-copiar]');
  boton.click();
  await vuelta();
  tiempo.avanzar(1000);
  boton.click();
  await vuelta();
  tiempo.avanzar(1000);
  assert.equal(boton.textContent, 'Copiado');
  tiempo.avanzar(500);
  assert.equal(boton.textContent, 'Copiar');
});

test('sin portapapeles el botón sigue oculto; si copiar falla, lo anuncia; sin región, la crea', async () => {
  const sin = correr(conCopiar, { sinPortapapeles: true });
  assert.equal(sin.documento.querySelector('[data-copiar]').hidden, true);

  const falla = correr(conCopiar, { portapapelesFalla: true });
  falla.documento.querySelector('[data-copiar]').click();
  await vuelta();
  assert.match(falla.documento.querySelector('[data-anuncio]').textContent, /No se pudo copiar/);
  assert.equal(falla.documento.querySelector('[data-copiar]').textContent, 'Copiar');

  const sinRegion = correr((d) => d.body.append(d.crear('button', { 'data-copiar': '1205' }, 'Copiar folio')));
  sinRegion.documento.querySelector('[data-copiar]').click();
  await vuelta();
  const region = sinRegion.documento.querySelector('[data-anuncio]');
  assert.equal(region.getAttribute('aria-live'), 'polite');
  assert.equal(region.textContent, 'Copiado: 1205');
});

// ---- Confirmar

const conBorrar = (documento) => {
  const enviar = documento.crear('button', { type: 'submit', class: 'boton' }, 'Borrar los datos');
  documento.body.append(documento.crear('form', { method: 'post', action: '/borrar', 'data-confirmar': '¿Borrar los datos de Ferretería <b>El Faro</b> SpA?' }, enviar));
};

test('confirmar: el envío espera la respuesta; Cancelar no envía y devuelve el foco', () => {
  const { documento } = correr(conBorrar);
  const formulario = documento.querySelector('form');
  const enviar = formulario.querySelector('button');
  enviar.focus();
  const evento = formulario.dispatchEvent({ type: 'submit', submitter: enviar });
  assert.equal(evento.defaultPrevented, true);
  const dialogo = documento.querySelector('dialog.confirmacion');
  assert.equal(dialogo.open, true);
  assert.equal(dialogo.getAttribute('role'), 'alertdialog');
  assert.equal(dialogo.querySelector('.confirmacion-texto').textContent, '¿Borrar los datos de Ferretería <b>El Faro</b> SpA?');
  assert.equal(documento.querySelector('b'), null, 'el texto no se interpreta como HTML');
  const [cancelar, aceptar] = dialogo.querySelectorAll('button');
  assert.equal(cancelar.textContent, 'Cancelar');
  assert.equal(cancelar.hasAttribute('autofocus'), true, 'lo seguro tiene el foco');
  assert.equal(aceptar.textContent, 'Borrar los datos');
  cancelar.focus(); // el autofocus del <dialog>
  cancelar.click();
  assert.equal(dialogo.open, false);
  assert.equal(formulario.enviados, 0);
  assert.equal(documento.activeElement, enviar);
});

test('confirmar: Aceptar envía una vez; la próxima vez vuelve a preguntar', () => {
  const { documento } = correr(conBorrar);
  const formulario = documento.querySelector('form');
  formulario.dispatchEvent({ type: 'submit' });
  const dialogo = documento.querySelector('dialog.confirmacion');
  dialogo.querySelectorAll('button')[1].click();
  assert.equal(dialogo.open, false);
  assert.equal(formulario.enviados, 1);
  assert.equal(formulario.dispatchEvent({ type: 'submit' }).defaultPrevented, true, 'vuelve a preguntar');
  assert.equal(documento.querySelectorAll('dialog.confirmacion').length, 1, 'reusa el mismo diálogo');
});

test('confirmar sin <dialog>: el formulario envía como sin JavaScript', () => {
  const { documento } = correr(conBorrar, { sinDialogo: true });
  assert.equal(documento.querySelector('form').dispatchEvent({ type: 'submit' }).defaultPrevented, false);
  assert.equal(documento.querySelector('dialog'), null);
});

// ---- Sin las APIs del navegador

test('sin fetch, sin portapapeles, sin <dialog> y sin animación no lanza y deja la página como vino', () => {
  const todo = (documento) => {
    conBuscador(documento);
    conCifras(documento);
    conCopiar(documento);
    conBorrar(documento);
  };
  for (const opciones of [{ sinFetch: true }, { sinDialogo: true }, { sinFetch: true, sinDialogo: true, sinPortapapeles: true, sinAnimacion: true, sinMatchMedia: true }]) {
    const { documento } = correr(todo, opciones);
    if (opciones.sinFetch || opciones.sinDialogo) assert.equal(dialogoDe(documento), null, JSON.stringify(opciones));
    // El atajo no hace nada, y no lanza.
    assert.equal(tecla(documento.body, 'k', { metaKey: true }).defaultPrevented, false);
    assert.equal(tecla(documento.body, '/').defaultPrevented, false);
  }
  // Sin document.body (un contexto vacío), tampoco.
  assert.doesNotThrow(() => vm.runInContext(JS, vm.createContext({})));
  assert.doesNotThrow(() => vm.runInContext(JS, vm.createContext({ document: { body: null } })));
});

test('ui.js no deja nombres globales: convive con journey.js y puede correr dos veces', () => {
  const { contexto } = correr(conBuscador);
  assert.doesNotThrow(() => vm.runInContext(JS, contexto));
  const journey = new vm.Script('const marca = 1; function mostrarError() {}');
  assert.doesNotThrow(() => journey.runInContext(contexto));
  assert.deepEqual(Object.keys(contexto).sort(), ['AbortController', 'clearTimeout', 'document', 'fetch', 'location', 'matchMedia', 'mostrarError', 'navigator', 'requestAnimationFrame', 'setTimeout']);
});

test('ui.js arma todo con nodos: sin innerHTML, sin estilos en línea, sin eval', () => {
  const codigo = JS.replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(codigo, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|\.style\b|setAttribute\('style'|setAttribute\('on/);
  assert.doesNotMatch(codigo, /new RegExp\(/);
});
