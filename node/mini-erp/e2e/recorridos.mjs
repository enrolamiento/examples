// Los diez recorridos. Cada uno es { nombre, sitio, correr, … }:
//   sitio(): las opciones de levantarSitio (testing/site.mjs) para el ERP del recorrido; el widget lo pone correr.mjs.
//   correr(t): el recorrido. `t` trae la página, el sitio y las ayudas (correr.mjs): ok, igual, ir, esperarRuta,
//     marco, tabular, axe, capturar, levantar (otro ERP, para otro estado).
//   movimiento: 'reduce' para emular prefers-reduced-motion. javascript: false para apagarlo.
//   pantallas: si el recorrido es de una sola (telefono). statusEsperados: [status, ruta] que el navegador anota
//     como error de consola y el recorrido pide a propósito. esperaViolaciones: control_de_csp.

import { readFile } from 'node:fs/promises';
import { armarRespaldo, descripcionAlAzar } from '../testing/backups.mjs';

const EJEMPLO = await readFile(new URL('../../node_modules/enrolamiento/assets/respaldo-de-ejemplo.zip', import.meta.url));
// 130 ventas: tres páginas de 50, con facturas y notas de crédito.
const MUCHAS_VENTAS = armarRespaldo(descripcionAlAzar(11, { documentos: 130 }));

// Del respaldo de ejemplo: el cliente que se busca, una factura suya y la nota de crédito que la corrige.
const ROBLES = { nombre: 'Constructora Los Robles SpA', ficha: '/clientes/22222222-2' };
const FACTURA = '/ventas/11111111-1_33_1205';
const NOTA_DE_CREDITO = '/ventas/11111111-1_61_51';
const EMPRESA = 'Ferretería El Faro SpA';

const textoDe = async (locator) => ((await locator.first().textContent()) ?? '').replace(/\s+/g, ' ').trim();
const h1 = (t) => textoDe(t.page.locator('h1'));
// «-$12.345» o «$ 12.345» a número.
const comoNumero = (texto) => Number(`${/-/.test(texto) ? '-' : ''}${texto.replace(/[^\d]/g, '') || '0'}`);

// En el teléfono el menú está plegado: se abre antes de usarlo.
async function abrirMenu(t) {
  if (!t.telefono) return;
  const menu = t.page.locator('details.menu-plegable');
  if ((await menu.getAttribute('open')) === null) await menu.locator('summary').click();
}

// El buscador ⌘K. En escritorio con el atajo; en el teléfono, que no tiene teclas, tocando el campo.
async function abrirBuscador(t) {
  if (t.telefono) await t.page.locator('#q').click();
  else await t.page.keyboard.press('Control+k');
  await t.page.locator('dialog.buscador-dialogo[open]').waitFor();
}

// Del inicio vacío al recorrido, con el widget: el avance, completed y «Simular el aviso», hasta volver al
// inicio con la empresa y el cartel de llegada. Con `teclado`, todo con Tab y Enter.
async function traerLaEmpresa(t, { teclado = false } = {}) {
  const { page } = t;
  t.igual(await h1(t), 'Activa tu facturación electrónica', 'el inicio vacío es el onboarding');
  // El widget, en el inicio mismo: sin un clic más hasta otra página.
  t.igual(t.ruta(), '/', 'el widget se monta en el inicio');
  t.ok(await page.locator('.onboarding-guia').isVisible(), 'al lado, cómo funciona y lo que llega');
  // El esqueleto se va cuando el widget avisa ready.
  await page.locator('#cargando').waitFor({ state: 'hidden' });
  const marco = t.marco();
  await marco.locator('#terminar:enabled').waitFor();
  t.igual(await textoDe(marco.locator('#titulo')), 'Tu facturación electrónica en Andes ERP', 'el widget recibió la marca del ERP');
  t.igual(t.sitio.sesiones.map((s) => s.escenario), ['camino_feliz'], 'una sesión, con el guion desde el principio');
  await t.capturar('widget');

  // El avance de la copia, fuera del widget.
  const avanzar = async () => {
    if (teclado) {
      // La segunda vez el foco sigue en el botón: Enter otra vez, sin dar la vuelta a la página.
      if ((await t.foco()).id !== 'avanzar') await t.tabular((f) => f.enElWidget && f.id === 'avanzar');
      await page.keyboard.press('Enter');
    } else {
      await marco.locator('#avanzar').click();
    }
  };
  await avanzar();
  await page.locator('#avance-texto', { hasText: 'Buscando los documentos en el SII…' }).waitFor();
  await avanzar();
  await page.locator('#avance-texto', { hasText: 'Copiando documentos desde el SII: 40 de 120' }).waitFor();
  t.igual(await page.locator('#avance-barra').evaluate((b) => [b.value, b.max]), [40, 120], 'la barra de avance va en 40 de 120');
  await t.capturar('avance');

  if (teclado) {
    await t.tabular((f) => f.enElWidget && f.id === 'terminar');
    await page.keyboard.press('Enter');
  } else {
    await marco.locator('#terminar').click();
  }
  await page.locator('#esperando').waitFor();
  t.ok(await page.locator('#widget').isHidden(), 'al terminar, el widget se va y queda la espera del aviso');
  t.ok(await page.locator('#avance').isHidden(), 'y el bloque de avance también');
  const simular = page.getByRole('button', { name: 'Simular el aviso' });
  await simular.waitFor();
  await t.capturar('esperando');
  if (teclado) {
    await t.tabular((f) => f.texto === 'Simular el aviso');
    await page.keyboard.press('Enter');
  } else {
    await simular.click();
  }
  // La salida del CLI (la del simulador falso) y la fase en que va el aviso.
  await page.locator('.recorrido-cli-salida', { hasText: 'Firmando el aviso' }).waitFor();
  await page.locator('#esperando h2', { hasText: 'Estamos cargando tus datos…' }).waitFor();
  // Al llegar, la marca verde y, un momento después, el inicio: el recorrido va a /?llego=1, que trae el cartel,
  // y ui.js deja la dirección en / para que recargar no lo repita.
  await page.locator('#esperando h2', { hasText: 'Tus datos ya están en' }).waitFor();
  // Ya estaba en /: espera la página nueva, la del cartel.
  await page.locator('section.llegada').waitFor();
  await t.esperarRuta('/');
  t.igual(await h1(t), EMPRESA, 'el inicio ya muestra la empresa');
  t.igual(await page.title(), 'Tus datos ya están aquí · Andes ERP', 'el recorrido llega al cartel de llegada');
}

const deVacioALleno = {
  nombre: 'de_vacio_a_lleno',
  // Cada paso del simulador dura más que la consulta de /estado (2 s): la página alcanza a mostrar «importando».
  sitio: () => ({ aviso: { zip: EJEMPLO, pausa: 2500 } }),
  async correr(t) {
    const { page } = t;
    await t.ir('/');
    await traerLaEmpresa(t);
    t.ok((await textoDe(page.locator('main'))).includes('$2.185.049'), 'las ventas del respaldo: $2.185.049');
    t.ok((await textoDe(page.locator('main'))).includes('$3.770.944'), 'las compras del respaldo: $3.770.944');

    // El cartel de llegada al que llevó el recorrido, sin abrirlo aparte: las cifras del respaldo, y las que
    // cuentan terminan en su valor.
    t.igual(t.ruta(), '/', 'con el cartel en pantalla, la dirección ya no trae ?llego=1');
    await page.waitForTimeout(900);
    const cifras = await page.locator('.llegada-cifras strong').evaluateAll((items) =>
      items.map((s) => [s.querySelector('.solo-lectores').textContent, s.querySelector('[data-contar]').textContent]),
    );
    const r = t.sitio.almacen.resumen();
    t.igual(cifras.map(([real]) => real), [r.ventas + r.compras, r.clientes, r.proveedores, r.productos].map(String), 'el cartel trae los números del respaldo');
    t.ok(cifras.length === 4 && cifras.every(([real, visto]) => real === visto), `cada cifra terminó de contar en su valor ${JSON.stringify(cifras)}`);
    t.ok((await textoDe(page.locator('section.llegada'))).includes(EMPRESA), 'el cartel nombra la empresa');
    await t.capturar('llegada');

    // No se repite: ir a otra pantalla y volver atrás, o recargar, muestra el inicio sin el cartel.
    await abrirMenu(t);
    await page.locator('nav.navegacion a[href="/ventas"]').click();
    await t.esperarRuta('/ventas');
    await page.goBack();
    await t.esperarRuta('/');
    await page.locator('h1', { hasText: EMPRESA }).waitFor();
    t.igual(await page.locator('section.llegada:visible').count(), 0, 'volver atrás no muestra el cartel otra vez');
    await page.reload();
    await page.locator('h1', { hasText: EMPRESA }).waitFor();
    t.igual(await page.locator('section.llegada').count(), 0, 'recargar tampoco');
    t.igual(await page.title(), 'Inicio · Andes ERP', 'y el título vuelve a ser el del inicio');

    // El enlace de cerrar lleva al inicio sin el cartel.
    await t.ir('/?llego=1');
    await page.locator('section.llegada').waitFor();
    await page.getByRole('link', { name: 'Cerrar el aviso de llegada' }).click();
    await page.waitForLoadState();
    await t.esperarRuta('/');
    t.igual(await page.locator('section.llegada').count(), 0, 'cerrado, el cartel no está');
  },
};

const buscarYLlegar = {
  nombre: 'buscar_y_llegar',
  sitio: () => ({ zip: EJEMPLO }),
  async correr(t) {
    const { page } = t;
    await t.ir('/');
    await abrirBuscador(t);
    await page.locator('#buscador-dialogo-q').fill('robles');
    const primera = page.locator('#buscador-dialogo-lista [role="option"]').first();
    await primera.filter({ hasText: ROBLES.nombre }).waitFor();
    t.igual(await textoDe(primera.locator('mark')), 'Robles', 'la coincidencia va marcada');
    t.igual(await primera.getAttribute('aria-selected'), 'true', 'la primera opción queda elegida');
    await t.capturar('buscador');
    if (t.telefono) await primera.click();
    else await page.keyboard.press('Enter');
    await t.esperarRuta(ROBLES.ficha);
    t.igual(await h1(t), ROBLES.nombre, 'la ficha del cliente');

    await page.locator(`#documentos a[href="${FACTURA}"]`).click();
    await t.esperarRuta(FACTURA);
    t.ok((await h1(t)).endsWith('N° 1205'), 'la factura 1205');
    t.ok((await textoDe(page.locator('.linea-de-tiempo'))).includes('resta de este documento'), 'la línea de tiempo dice que la nota de crédito le resta');
    await page.locator(`.referencias a[href="${NOTA_DE_CREDITO}"]`).click();
    await t.esperarRuta(NOTA_DE_CREDITO);
    t.ok((await h1(t)).endsWith('N° 51'), 'la nota de crédito 51');
    t.igual(await page.locator(`.referencias a[href="${FACTURA}"]`).count(), 1, 'la nota de crédito enlaza de vuelta a su factura');
    await t.capturar('nota-de-credito');

    await page.goBack();
    await t.esperarRuta(FACTURA);
    t.ok((await h1(t)).endsWith('N° 1205'), 'Atrás vuelve a la factura');
    await page.goBack();
    await t.esperarRuta(ROBLES.ficha);
    t.igual(await h1(t), ROBLES.nombre, 'y otra vez Atrás, a la ficha');
  },
};

const listas = {
  nombre: 'listas',
  sitio: () => ({ zip: MUCHAS_VENTAS }),
  async correr(t) {
    const { page } = t;
    const filas = () => page.locator('table.tabla-lista tbody tr.fila-enlace');
    const paginacion = () => textoDe(page.locator('nav.paginacion p'));
    await t.ir('/');
    await abrirMenu(t);
    await page.locator('nav.navegacion a[href="/ventas"]').click();
    await t.esperarRuta('/ventas');
    t.igual(await filas().count(), 50, 'una página trae 50 filas');
    t.ok((await paginacion()).endsWith('página 1 de 3'), `la paginación dice dónde se está: ${await paginacion()}`);

    await page.getByRole('link', { name: 'Siguiente' }).click();
    await t.esperarRuta('/ventas?pagina=2');
    t.igual(await filas().count(), 50, 'la página 2 trae otras 50');
    t.ok((await page.title()).includes('página 2 de 3'), 'el título dice la página');

    // La tabla no se desplaza adentro de su caja: se desplaza la página. En un escritorio, el encabezado
    // de la tabla queda arriba de la ventana al bajar.
    const caja = await page.locator('.tabla-caja-lista').evaluate((c) => ({ alto: c.scrollHeight, visible: c.clientHeight, ancho: innerWidth }));
    t.ok(caja.alto <= caja.visible + 1, `la tabla no tiene su propio desplazamiento vertical ${JSON.stringify(caja)}`);
    if (caja.ancho > 760) {
      await page.locator('table.tabla-lista tbody tr').nth(30).scrollIntoViewIfNeeded();
      const arriba = await page.locator('table.tabla-lista thead th').first().boundingBox();
      t.ok(arriba && arriba.y >= -1 && arriba.y < 4, `al bajar por la página, el encabezado de la tabla queda arriba (y=${arriba?.y})`);
    }

    // Filtrar por tipo: vuelve a la primera página y la opción queda marcada. (En los otros grupos, «Todos»
    // también lleva a /ventas?tipo=61 y también es el elegido: por eso se busca en su grupo.)
    const tipos = () => page.locator('section.filtro', { has: page.locator('h2', { hasText: /^Tipo de documento$/ }) });
    const opcion = tipos().locator('a.filtro-opcion[href="/ventas?tipo=61"]');
    const cuantas = comoNumero(await textoDe(opcion.locator('.filtro-cuenta')));
    await opcion.click();
    await t.esperarRuta('/ventas?tipo=61');
    t.igual(await tipos().locator('a.filtro-opcion[href="/ventas?tipo=61"]').getAttribute('aria-current'), 'true', 'el filtro elegido lleva aria-current');
    t.igual(await filas().count(), cuantas, `el filtro trae las ${cuantas} notas de crédito que contaba`);
    t.igual([...new Set(await page.locator('table.tabla-lista tbody .codigo-tipo').allTextContents())], ['61'], 'todas las filas son del tipo elegido');

    // Ordenar por total: primero de mayor a menor, y otra vez da vuelta el sentido.
    const totales = async () => (await page.locator('table.tabla-lista tbody tr.fila-enlace td:last-child').allTextContents()).map(comoNumero);
    await page.locator('th a.orden', { hasText: 'Total' }).click();
    await t.esperarRuta('/ventas?tipo=61&orden=total');
    t.igual(await page.locator('th[aria-sort]').getAttribute('aria-sort'), 'descending', 'la columna ordenada lo dice');
    const desc = await totales();
    t.igual(desc, [...desc].sort((a, b) => b - a), 'de mayor a menor');
    await page.locator('th a.orden', { hasText: 'Total' }).click();
    await t.esperarRuta('/ventas?tipo=61&orden=total&sentido=asc');
    const asc = await totales();
    t.igual(asc, [...asc].sort((a, b) => a - b), 'y de menor a mayor');

    // El CSV: la misma lista, con los mismos filtros y el mismo orden.
    const [descarga] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Exportar CSV' }).click()]);
    t.igual(descarga.suggestedFilename(), 'ventas.csv', 'el CSV se descarga como ventas.csv');
    const csv = await readFile(await descarga.path(), 'utf8');
    const renglones = csv.replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
    t.ok(csv.startsWith('﻿'), 'con BOM, para que Excel lea los tildes');
    t.igual(renglones.length - 1, cuantas, 'el CSV trae solo lo filtrado');

    await page.getByRole('link', { name: 'Quitar filtros' }).click();
    await t.esperarRuta('/ventas?orden=total&sentido=asc');
    t.ok((await paginacion()).endsWith('página 1 de 3'), 'sin filtros vuelven las tres páginas, con el mismo orden');
    await page.goBack();
    await t.esperarRuta('/ventas?tipo=61&orden=total&sentido=asc');
    t.igual(await filas().count(), cuantas, 'Atrás vuelve al filtro');
    await page.goBack();
    await t.esperarRuta('/ventas?tipo=61&orden=total');
    t.igual(await page.locator('th[aria-sort]').getAttribute('aria-sort'), 'descending', 'y al orden anterior');

    // El desplegable del cliente: se abre, Esc lo cierra y devuelve el foco a su botón; un clic afuera
    // también lo cierra; elegir una opción filtra y conserva el tipo y el orden.
    const cliente = page.locator('details[data-desplegable]', { has: page.locator('xpath=..//h2[@id="filtro-contraparte"]') });
    const abierto = () => cliente.evaluate((d) => d.open);
    await cliente.locator('summary').click();
    t.ok(await abierto(), 'el desplegable se abre');
    t.ok(await cliente.locator('.desplegable-panel').isVisible(), 'con sus opciones a la vista');
    await page.keyboard.press('Escape');
    t.ok(!(await abierto()), 'Esc lo cierra');
    t.ok(await cliente.locator('summary').evaluate((e) => e === document.activeElement), 'y el foco vuelve a su botón');
    await cliente.locator('summary').click();
    await page.locator('h1').click();
    t.ok(!(await abierto()), 'un clic afuera lo cierra');
    await cliente.locator('summary').click();
    const otro = cliente.locator('a.filtro-opcion').nth(1);
    const nombre = await textoDe(otro.locator('.filtro-texto'));
    const destino = await otro.getAttribute('href');
    t.ok(/^\/ventas\?tipo=61&contraparte=[^&]+&orden=total$/.test(destino), `la opción conserva el tipo y el orden: ${destino}`);
    await otro.click();
    await t.esperarRuta(destino);
    t.igual(await textoDe(page.locator('.desplegable-valor').first()), nombre, 'el botón muestra el cliente elegido');
    t.igual([...new Set(await page.locator('table.tabla-lista tbody .codigo-tipo').allTextContents())], ['61'], 'el tipo elegido se conserva');
  },
};

const soloTeclado = {
  nombre: 'solo_teclado',
  sitio: () => ({ aviso: { zip: EJEMPLO, pausa: 2500 } }),
  async correr(t) {
    const { page } = t;
    await t.ir('/');
    // Lo primero es «Saltar al contenido», y lleva el foco al <main>.
    const primero = await t.tabular(() => true);
    t.igual(primero.texto, 'Saltar al contenido', 'el primer Tab es «Saltar al contenido»');
    await page.keyboard.press('Enter');
    t.igual(await page.evaluate(() => document.activeElement?.id), 'contenido', 'y deja el foco en el contenido');

    await traerLaEmpresa(t, { teclado: true });

    // El cartel de llegada se cierra con el teclado.
    await t.tabular((f) => f.texto === 'Cerrar el aviso de llegada');
    await page.keyboard.press('Enter');
    await page.locator('section.llegada').waitFor({ state: 'detached' });
    await t.esperarRuta('/');

    // ⌘K con Ctrl+K: flechas, Enter, y la ficha.
    await page.keyboard.press('Control+k');
    await page.locator('dialog.buscador-dialogo[open]').waitFor();
    t.igual(await page.evaluate(() => document.activeElement?.id), 'buscador-dialogo-q', 'el diálogo pone el foco en su campo');
    await page.keyboard.type('robles');
    const opciones = page.locator('#buscador-dialogo-lista [role="option"]');
    await opciones.first().filter({ hasText: ROBLES.nombre }).waitFor();
    await page.keyboard.press('ArrowDown');
    t.igual(await opciones.nth(1).getAttribute('aria-selected'), 'true', 'flecha abajo elige la siguiente');
    await page.keyboard.press('ArrowUp');
    t.igual(await opciones.first().getAttribute('aria-selected'), 'true', 'flecha arriba vuelve');
    await page.keyboard.press('Enter');
    await t.esperarRuta(ROBLES.ficha);

    await t.tabular((f) => f.href === FACTURA);
    await page.keyboard.press('Enter');
    await t.esperarRuta(FACTURA);
    await t.tabular((f) => f.href === NOTA_DE_CREDITO);
    await page.keyboard.press('Enter');
    await t.esperarRuta(NOTA_DE_CREDITO);
    await page.goBack();
    await t.esperarRuta(FACTURA);

    // Al cerrarse, el diálogo devuelve el foco a donde estaba. «/» también lo abre.
    const antes = await t.tabular((f) => f.href === '/ventas');
    await page.keyboard.press('/');
    await page.locator('dialog.buscador-dialogo[open]').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('dialog.buscador-dialogo').waitFor({ state: 'hidden' });
    const despues = await t.foco();
    t.igual(despues.descripcion, antes.descripcion, 'Esc cierra el diálogo y el foco vuelve al enlace');
    // Mientras se escribe en un campo, «/» es una barra.
    await t.ir('/');
    await t.tabular((f) => f.id === 'q');
    await page.keyboard.press('/');
    t.igual(await page.locator('dialog.buscador-dialogo[open]').count(), 0, 'escribiendo en el campo, «/» no abre el diálogo');
    t.igual(await page.locator('#q').inputValue(), '/', 'y queda escrito');

    // «Borrar los datos» está en Configuración. Pregunta antes, con el foco en Cancelar; Esc no borra y
    // devuelve el foco.
    await t.ir('/configuracion');
    const borrar = await t.tabular((f) => f.texto === 'Borrar los datos');
    await page.keyboard.press('Enter');
    await page.locator('dialog.confirmacion[open]').waitFor();
    t.igual((await t.foco()).texto, 'Cancelar', 'la confirmación abre con el foco en Cancelar');
    await t.capturar('confirmacion');
    await page.keyboard.press('Escape');
    await page.locator('dialog.confirmacion').waitFor({ state: 'hidden' });
    t.igual((await t.foco()).descripcion, borrar.descripcion, 'Esc no borra y el foco vuelve al botón');
    t.ok((await textoDe(page.locator('dl.datos'))).includes(EMPRESA), 'los datos siguen');
  },
};

// Las pantallas del teléfono que se revisan: ninguna se corre de lado.
const PANTALLAS_DEL_TELEFONO = ['/', '/?llego=1', '/ventas', '/compras', '/clientes', '/proveedores', '/productos', ROBLES.ficha, FACTURA, '/buscar?q=robles', '/guias', '/recorrido', '/recorrido?abrir=1', '/configuracion', '/no-existe'];

const telefono = {
  nombre: 'telefono',
  pantallas: ['telefono'],
  sitio: () => ({ zip: EJEMPLO }),
  statusEsperados: [[404, /\/no-existe$/]],
  async correr(t) {
    const { page } = t;
    await t.ir('/');
    // El menú plegado, con un objetivo de 44 px.
    t.ok(await page.locator('nav.navegacion').isHidden(), 'el menú empieza plegado');
    const caja = await page.locator('details.menu-plegable summary').boundingBox();
    t.ok(caja && caja.width >= 44 && caja.height >= 44, `el botón del menú mide al menos 44 px (${caja?.width}×${caja?.height})`);
    await page.locator('details.menu-plegable summary').click();
    t.ok(await page.locator('nav.navegacion').isVisible(), 'al tocarlo, se despliega');
    await t.capturar('menu');
    await page.locator('nav.navegacion a[href="/ventas"]').click();
    await t.esperarRuta('/ventas');

    // La tabla se desplaza en su caja; la página no.
    const tabla = await page.locator('.tabla-caja').first().evaluate((c) => {
      const antes = c.scrollLeft;
      c.scrollLeft = 80;
      return { desborde: getComputedStyle(c).overflowX, ancha: c.scrollWidth > c.clientWidth, movida: c.scrollLeft !== antes, pagina: scrollX };
    });
    t.ok(['auto', 'scroll'].includes(tabla.desborde), `la caja de la tabla se desplaza sola (${tabla.desborde})`);
    t.ok(!tabla.ancha || (tabla.movida && tabla.pagina === 0), `la tabla ancha se corre adentro de su caja y la página queda quieta ${JSON.stringify(tabla)}`);

    for (const ruta of PANTALLAS_DEL_TELEFONO) {
      await t.ir(ruta);
      if (ruta === '/recorrido?abrir=1') await t.marco().locator('#terminar:enabled').waitFor();
      const lado = await page.evaluate(() => {
        const ancho = document.documentElement.clientWidth;
        // Lo que se sale, para el mensaje: elementos más anchos que la ventana fuera de una caja que se desplaza.
        const salidos = [...document.querySelectorAll('body *')]
          .filter((e) => e.getBoundingClientRect().right > ancho + 1 && !e.closest('.tabla-caja, .recorrido-cli-salida, pre'))
          .slice(0, 3)
          .map((e) => `${e.tagName.toLowerCase()}.${e.className}`);
        return { ancho, total: document.documentElement.scrollWidth, salidos };
      });
      t.ok(lado.total <= lado.ancho, `${ruta}: nada se sale de lado (${lado.total} de ${lado.ancho} px)${lado.salidos.length ? ` ${lado.salidos.join(', ')}` : ''}`);
      if (['/', '/ventas', ROBLES.ficha, FACTURA].includes(ruta)) await t.capturar(ruta.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'inicio');
    }
  },
};

const sinMovimiento = {
  nombre: 'sin_movimiento',
  movimiento: 'reduce',
  sitio: () => ({ zip: EJEMPLO }),
  async correr(t) {
    const { page } = t;
    const transiciones = [];
    await page.exposeFunction('__transicionDeVista', (hay) => transiciones.push(hay));
    await page.addInitScript(() => addEventListener('pagereveal', (e) => window.__transicionDeVista(Boolean(e.viewTransition))));
    const animaciones = () => page.evaluate(() => document.getAnimations().map((a) => `${a.constructor.name} ${a.animationName ?? a.transitionProperty ?? ''}`));

    // El control: con movimiento, el inicio sí anima (las barras crecen). Si no, esta prueba no probaría nada.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await t.ir('/?llego=1');
    await page.waitForTimeout(50);
    t.ok((await animaciones()).length > 0, 'con movimiento, el inicio anima (el control de esta prueba)');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    transiciones.length = 0;
    await t.ir('/?llego=1');
    t.igual(await animaciones(), [], 'con movimiento reducido, el inicio no anima nada');
    const cifras = await page.locator('[data-contar]').evaluateAll((items) => items.map((e) => [e.dataset.contar, e.textContent]));
    t.ok(cifras.length > 0 && cifras.every(([, texto]) => !/^\$?0$/.test(texto)), `las cifras no cuentan: están en su valor desde el principio ${JSON.stringify(cifras)}`);

    await abrirMenu(t);
    await page.locator('nav.navegacion a[href="/ventas"]').hover();
    t.igual(await animaciones(), [], 'pasar por el menú no anima');
    await page.locator('nav.navegacion a[href="/ventas"]').click();
    await t.esperarRuta('/ventas');
    await page.locator('table.tabla-lista tbody tr').first().hover();
    await page.keyboard.press('Tab');
    t.igual(await animaciones(), [], 'pasar por una fila o enfocar no anima');
    if (!t.telefono) {
      await page.keyboard.press('Control+k');
      await page.locator('dialog.buscador-dialogo[open]').waitFor();
      t.igual(await animaciones(), [], 'el diálogo del buscador abre sin animar');
    }
    t.ok(transiciones.every((hay) => hay === false), `ninguna navegación usó una transición de vista ${JSON.stringify(transiciones)}`);
  },
};

const sinJavascript = {
  nombre: 'sin_javascript',
  javascript: false,
  sitio: () => ({ zip: EJEMPLO }),
  async correr(t) {
    const { page } = t;
    await t.ir('/');
    t.igual(await h1(t), EMPRESA, 'el inicio con datos');
    t.igual(await page.locator('section.llegada').count(), 0, 'sin ?llego=1, sin el cartel de llegada');
    // El cartel sale con ?llego=1 y se cierra con su enlace; sin ui.js la dirección queda como vino.
    await t.ir('/?llego=1');
    await page.locator('section.llegada').waitFor();
    t.igual(t.ruta(), '/?llego=1', 'sin JavaScript, la dirección no cambia');
    await page.getByRole('link', { name: 'Cerrar el aviso de llegada' }).click();
    await t.esperarRuta('/');
    t.igual(await page.locator('section.llegada').count(), 0, 'cerrado, el cartel no está');
    await abrirMenu(t);
    t.ok(await page.locator('nav.navegacion').isVisible(), 'el menú se abre sin JavaScript (<details>)');
    await page.locator('nav.navegacion a[href="/ventas"]').click();
    await t.esperarRuta('/ventas');
    await page.locator('section.filtro', { has: page.locator('h2', { hasText: /^Tipo de documento$/ }) }).locator('a.filtro-opcion[href="/ventas?tipo=61"]').click();
    await t.esperarRuta('/ventas?tipo=61');
    t.igual(await page.locator('table.tabla-lista tbody tr.fila-enlace').count(), 3, 'el filtro funciona por enlace');
    // El desplegable del cliente, sin JavaScript: un <details> que abre, con enlaces.
    const cliente = page.locator('details[data-desplegable]').first();
    await cliente.locator('summary').click();
    await cliente.locator('a.filtro-opcion[href="/ventas?tipo=61&contraparte=22222222-2"]').click();
    await t.esperarRuta('/ventas?tipo=61&contraparte=22222222-2');
    const delCliente = await page.locator('table.tabla-lista tbody tr.fila-enlace').count();
    t.ok(delCliente >= 1 && delCliente <= 3, `el desplegable filtra por el cliente y conserva el tipo (${delCliente} filas)`);
    await page.goBack();
    await t.esperarRuta('/ventas?tipo=61');
    await page.locator(`a[href="${NOTA_DE_CREDITO}"]`).click();
    await t.esperarRuta(NOTA_DE_CREDITO);
    t.ok((await h1(t)).endsWith('N° 51'), 'el documento');
    t.igual(await page.locator('[data-copiar]:visible').count(), 0, 'sin portapapeles que usar, los botones de copiar no se muestran');
    await page.locator(`.referencias a[href="${FACTURA}"]`).click();
    await t.esperarRuta(FACTURA);
    await page.locator(`main a[href="${ROBLES.ficha}"]`).first().click();
    await t.esperarRuta(ROBLES.ficha);
    t.igual(await h1(t), ROBLES.nombre, 'la ficha');

    // El buscador es un formulario: Enter lleva a la página de resultados.
    await page.locator('#q').fill('robles');
    await page.locator('#q').press('Enter');
    await t.esperarRuta('/buscar?q=robles');
    t.igual(await h1(t), 'Resultados para «robles»', 'la página de resultados');
    await page.locator('main a', { hasText: ROBLES.nombre }).first().click();
    await t.esperarRuta(ROBLES.ficha);
    await t.capturar('ficha');

    // «Borrar los datos», en Configuración, envía sin preguntar: sin JavaScript no hay diálogo.
    // Se espera el GET / que sigue al 303 del POST /reiniciar, y que esa página cargue; si no, en WebKit se
    // leía el <h1> de la página anterior.
    await t.ir('/configuracion');
    const inicioNuevo = page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/' && r.request().redirectedFrom()?.method() === 'POST');
    await page.getByRole('button', { name: 'Borrar los datos' }).click();
    await inicioNuevo;
    await page.waitForLoadState('load');
    await t.esperarRuta('/');
    t.igual(await h1(t), 'Activa tu facturación electrónica', 'borrado, el inicio vuelve a estar vacío');
  },
};

const FALLA_DEL_AVISO = 'El respaldo falló: RESPALDO_FALLIDO.';
const FALLA_EN_CLARO = 'No pudimos completar la copia de tus datos desde el SII.';

const errores = {
  nombre: 'errores',
  sitio: () => ({ sesionesQueFallan: 1, aviso: { zip: EJEMPLO, falla: FALLA_DEL_AVISO } }),
  statusEsperados: [
    [502, /\/sesion$/],
    [404, /\/no-existe$/],
    [404, /\/ventas\/no-existe$/],
  ],
  async correr(t) {
    const { page, sitio } = t;
    // La sesión que falla: el motivo, sin widget, y «Reintentar».
    await t.ir('/recorrido');
    const error = page.locator('#recorrido-error');
    await error.waitFor();
    t.igual(await textoDe(page.locator('#recorrido-error-texto')), 'No pudimos abrir la activación. El widget no está habilitado para su cuenta.', 'el motivo de la API, en palabras');
    t.ok(await page.locator('#widget').isHidden(), 'sin sesión, el recuadro del widget no queda vacío a la vista');
    await t.capturar('sesion-fallida');
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await error.waitFor({ state: 'hidden' });
    const marco = t.marco();
    await marco.locator('#terminar:enabled').waitFor();
    t.igual(sitio.sesiones.length, 2, 'Reintentar pidió otra sesión');

    // Un error dentro del widget es del widget: la página sigue igual.
    await marco.locator('#fallar').click();
    await page.waitForTimeout(200);
    t.ok((await error.isHidden()) && (await page.locator('#widget').isVisible()), 'un error del widget no rompe la página');

    // La sesión vence: se pide otra para la misma empresa, sin reiniciar el guion.
    await marco.locator('#vencer').click();
    await marco.locator('#estado', { hasText: 'Sesión renovada.' }).waitFor();
    t.igual(sitio.sesiones.length, 3, 'una sesión nueva');
    t.igual(sitio.sesiones.at(-1).escenario, undefined, 'que sigue el guion, sin escenario');

    // El aviso llega con error: el motivo, y el botón para reintentar.
    await marco.locator('#terminar').click();
    await page.getByRole('button', { name: 'Simular el aviso' }).click();
    await page.locator('#esperando h2', { hasText: 'No pudimos traer tus datos' }).waitFor();
    t.igual(await textoDe(page.locator('#esperando-detalle')), FALLA_EN_CLARO, 'el detalle del error');
    await page.locator('.recorrido-simular button', { hasText: 'Reintentar' }).waitFor();
    await t.capturar('aviso-con-error');
    await t.ir('/');
    t.igual(await h1(t), 'No pudimos traer tus datos', 'el inicio lo dice también');
    const dicho = await textoDe(page.locator('main'));
    t.ok(dicho.includes(FALLA_EN_CLARO) && dicho.includes('RESPALDO_FALLIDO'), 'con el motivo en claro y el código para soporte');

    // Lo que no existe: 404, el motivo y un buscador.
    for (const ruta of ['/no-existe', '/ventas/no-existe']) {
      const respuesta = await t.ir(ruta);
      t.igual(respuesta.status(), 404, `${ruta} es 404`);
      t.igual(await h1(t), 'Esta página no existe', `${ruta} lo dice`);
    }
    await t.capturar('no-encontrada');
    await page.locator('#buscar-no-encontrada').fill('robles');
    await page.locator('#buscar-no-encontrada').press('Enter');
    await t.esperarRuta('/buscar?q=robles');
    t.igual(await h1(t), 'Resultados para «robles»', 'el buscador de la página no encontrada lleva a buscar');
  },
};

const accesibilidad = {
  nombre: 'accesibilidad',
  // Sin movimiento: axe mide el contraste de la página quieta, no a mitad de una transición.
  movimiento: 'reduce',
  sitio: () => ({ aviso: { zip: EJEMPLO } }),
  statusEsperados: [[404, /\/no-existe$/]],
  async correr(t) {
    const { page } = t;
    // Los estados del inicio sin datos, cada uno en su ERP.
    for (const [nombre, estado] of [
      ['el inicio esperando', { fase: 'esperando' }],
      ['el inicio importando', { fase: 'importando' }],
      ['el inicio con error', { fase: 'error', detalle: 'El respaldo venció: pasó su disponible_hasta y ya no se entrega.' }],
    ]) {
      await t.ir('/', await t.levantar({ estado }));
      await t.axe(nombre);
    }

    await t.ir('/');
    await t.axe('el inicio vacío');
    await t.ir('/recorrido');
    await t.marco().locator('#terminar:enabled').waitFor();
    await t.marco().locator('#avanzar').click();
    await page.locator('#avance').waitFor();
    await t.axe('el recorrido con el widget y el avance');
    await t.marco().locator('#terminar').click();
    await page.getByRole('button', { name: 'Simular el aviso' }).waitFor();
    await t.axe('la espera del aviso');
    await page.getByRole('button', { name: 'Simular el aviso' }).click();
    await t.esperarRuta('/');

    const primero = async (ruta) => {
      await t.ir(ruta);
      return page.locator('table.tabla-lista a.estirar').first().getAttribute('href');
    };
    const proveedor = await primero('/proveedores');
    const producto = await primero('/productos');
    const compra = await primero('/compras');
    const pantallas = [
      ['el inicio con datos', '/'],
      ['el cartel de llegada', '/?llego=1'],
      ['la facturación electrónica, con datos', '/recorrido'],
      ['las ventas', '/ventas'],
      ['las ventas filtradas', '/ventas?tipo=61&orden=total'],
      ['las compras', '/compras'],
      ['los clientes', '/clientes'],
      ['los proveedores', '/proveedores'],
      ['los productos', '/productos'],
      ['la ficha de un cliente', ROBLES.ficha],
      ['la ficha de un proveedor', proveedor],
      ['la ficha de un producto', producto],
      ['una factura de venta', FACTURA],
      ['una nota de crédito', NOTA_DE_CREDITO],
      ['una compra', compra],
      ['el buscador', '/buscar'],
      ['los resultados', '/buscar?q=robles'],
      ['sin resultados', '/buscar?q=zzzz'],
      ['las guías de despacho', '/guias'],
      ['la página no encontrada', '/no-existe'],
      ['Configuración', '/configuracion'],
    ];
    for (const [nombre, ruta] of pantallas) {
      await t.ir(ruta);
      await t.axe(nombre);
    }

    // Los diálogos abiertos.
    await t.ir('/');
    await abrirBuscador(t);
    await page.locator('#buscador-dialogo-q').fill('robles');
    await page.locator('#buscador-dialogo-lista [role="option"]').first().waitFor();
    await t.axe('el diálogo del buscador');
    // El primer Esc borra el campo de búsqueda; el segundo cierra el diálogo.
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.locator('dialog.buscador-dialogo').waitFor({ state: 'hidden' });
    await t.ir('/configuracion');
    await page.getByRole('button', { name: 'Borrar los datos' }).click();
    await page.locator('dialog.confirmacion[open]').waitFor();
    await t.axe('la confirmación de borrar');
    await page.keyboard.press('Escape');
  },
};

// Lo que se inyecta en una página del ERP: un estilo, un atributo style, un script y un manejador en línea.
// La CSP tiene que bloquear los cuatro.
const EN_LINEA = `<style>#contenido { display: none }</style>
<p id="estilo-en-linea" style="color: rgb(255, 0, 0)">Estilo en línea</p>
<script>document.documentElement.dataset.corrio = 'si'</script>
<button id="manejador-en-linea" type="button" onclick="document.documentElement.dataset.clic = 'si'">Manejador en línea</button>`;

const controlDeCsp = {
  nombre: 'control_de_csp',
  esperaViolaciones: true,
  sitio: () => ({ zip: EJEMPLO }),
  async correr(t) {
    const { page, sitio } = t;
    await t.ir('/ventas');
    await page.waitForTimeout(200);
    t.igual(t.violaciones().length, 0, 'la página tal cual no tiene violaciones');

    // La misma página, con sus mismas cabeceras (y su CSP), y lo en línea agregado.
    await page.route(`${sitio.url}/ventas`, async (ruta) => {
      const respuesta = await ruta.fetch();
      const cuerpo = (await respuesta.text()).replace('</main>', `${EN_LINEA}</main>`);
      await ruta.fulfill({ response: respuesta, body: cuerpo });
    });
    const respuesta = await t.ir('/ventas');
    t.ok(/default-src 'self'/.test((await respuesta.allHeaders())['content-security-policy'] ?? ''), 'la página inyectada conserva la CSP');
    await page.locator('#manejador-en-linea').click();
    await page.waitForTimeout(300);
    const efecto = await page.evaluate(() => ({
      contenido: getComputedStyle(document.querySelector('#contenido')).display,
      color: getComputedStyle(document.querySelector('#estilo-en-linea')).color,
      corrio: document.documentElement.dataset.corrio ?? null,
      clic: document.documentElement.dataset.clic ?? null,
    }));
    t.ok(efecto.contenido !== 'none', `el <style> en línea no se aplicó (${efecto.contenido})`);
    t.ok(efecto.color !== 'rgb(255, 0, 0)', `el atributo style no se aplicó (${efecto.color})`);
    t.igual(efecto.corrio, null, 'el <script> en línea no corrió');
    t.igual(efecto.clic, null, 'el manejador onclick no corrió');
    const v = t.violaciones();
    t.ok(v.filter((x) => /style-src/.test(x)).length >= 2, `la CSP avisó los dos estilos (${v.length}): ${v.join(' | ').slice(0, 300)}`);
    t.ok(v.filter((x) => /script-src/.test(x)).length >= 2, 'y los dos scripts');
  },
};

export const RECORRIDOS = [deVacioALleno, buscarYLlegar, listas, soloTeclado, telefono, sinMovimiento, sinJavascript, errores, accesibilidad, controlDeCsp];
