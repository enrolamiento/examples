// El inicio en cada uno de sus estados, por HTTP y con el ERP entero (testing/site.mjs): vacío, esperando,
// importando, error y con datos, fijando el estado del almacén. Y lo que va con él: el cartel de llegada,
// el período con su selector de año, que el tablero no habla de la importación, «Borrar los datos» sin JavaScript y
// los conteos del menú en toda página con datos.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { CLIENTES, HOSTILES, CRUDOS, armarRespaldo, linea, respaldoDe } from './testing/backups.mjs';
import { cuantas, enLinea, etiquetas, levantarSitio, sinEntidades, textoDe } from './testing/site.mjs';
import { llegoDelRecorrido } from './app.mjs';

const EJEMPLO = await readFile(new URL('../node_modules/enrolamiento/assets/respaldo-de-ejemplo.zip', import.meta.url));
const abiertos = [];
after(() => Promise.all(abiertos.map((sitio) => sitio.cerrar())));

async function sitioCon(opciones) {
  const sitio = await levantarSitio(opciones);
  abiertos.push(sitio);
  return sitio;
}

async function pedir(sitio, ruta = '/') {
  const respuesta = await fetch(`${sitio.url}${ruta}`, { redirect: 'manual' });
  const html = await respuesta.text();
  return { respuesta, html, texto: sinEntidades(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ') };
}

// Lo de toda versión del inicio: 200, sin guardar, nada en línea, un solo <h1> y un solo <main>.
function comoPagina({ respuesta, html }) {
  assert.equal(respuesta.status, 200);
  assert.equal(respuesta.headers.get('cache-control'), 'no-store');
  assert.equal(enLinea(html), null);
  assert.equal(cuantas(html, 'h1'), 1);
  assert.equal(cuantas(html, 'main'), 1);
  for (const crudo of CRUDOS) assert.ok(!html.includes(crudo), `llegó sin escapar ${crudo}`);
}

// Los conteos del menú: { ventas: '20', … } de los .menu-cuenta, o {} si no vienen.
function conteosDelMenu(html) {
  const conteos = {};
  for (const [, ruta, cuenta] of html.matchAll(/<a href="\/(ventas|compras|clientes|proveedores|productos)"[^>]*>(?:<svg[\s\S]*?<\/svg>)?<span class="menu-texto">[^<]*<\/span><span class="menu-cuenta"><span class="solo-lectores">, <\/span>([^<]*)<\/span>/g)) conteos[ruta] = cuenta;
  return conteos;
}

// --- Los estados sin datos ---------------------------------------------------------------------------

test('vacío: el inicio es el onboarding, con el widget montado, «Cómo funciona» y la nota del modo, sin conteos en el menú', async () => {
  const sitio = await sitioCon({ zip: null });
  const pagina = await pedir(sitio);
  comoPagina(pagina);
  assert.equal(textoDe(pagina.html, 'h1'), 'Trae tu empresa desde el facturador gratuito');
  // El widget, acá mismo: sin un clic más hasta /recorrido.
  assert.match(pagina.html, /<div class="onboarding">\s*<div class="onboarding-widget">[\s\S]*?<section id="widget" class="tarjeta tarjeta-widget"[\s\S]*?<div id="portabilidad"><\/div>/);
  assert.match(pagina.html, /<script src="[^"]+\/v1\/enrolamiento\.js"><\/script>\s*<script src="\/public\/journey\.js"><\/script>/);
  assert.ok(!etiquetas(pagina.html, 'a').some((a) => a.href === '/recorrido' && /boton-primario/.test(a.class ?? '')), 'sin el botón que llevaba al widget');
  assert.match(pagina.texto, /Cómo funciona/);
  assert.equal((/<ol class="onboarding-pasos">([\s\S]*?)<\/ol>/.exec(pagina.html)?.[1].match(/<li>/g) ?? []).length, 3, 'los tres pasos');
  assert.ok(pagina.html.indexOf('onboarding-widget') < pagina.html.indexOf('onboarding-guia'), 'el widget primero, la guía al lado');
  assert.match(pagina.texto, /Modo prueba: la sesión no consulta al SII/);
  // Sin recorrido empezado, el aviso de arriba no está (el panel «Esperando el aviso» del widget va oculto).
  assert.doesNotMatch(pagina.html, /inicio-espera|data-confirmar|action="\/reiniciar"/);
  assert.match(pagina.html, /<section id="esperando" class="tarjeta panel-esperando recorrido-espera" hidden>/);
  assert.deepEqual(conteosDelMenu(pagina.html), {});

  const real = await sitioCon({ zip: null, modo: 'real' });
  assert.match((await pedir(real)).texto, /Modo real: la empresa certifica ante el SII/);
});

test('esperando: un recorrido empezado deja el mismo onboarding, con el widget, sin un aviso encima', async () => {
  const sitio = await sitioCon({ zip: null, estado: { fase: 'esperando' } });
  const pagina = await pedir(sitio);
  comoPagina(pagina);
  // Pedir la sesión ya anota «esperando»: recargar el inicio no puede perder el widget ni llenarlo de avisos.
  assert.equal(textoDe(pagina.html, 'h1'), 'Trae tu empresa desde el facturador gratuito');
  assert.match(pagina.html, /<div id="portabilidad"><\/div>/);
  assert.doesNotMatch(pagina.html, /inicio-espera/);
  assert.equal(pagina.html, (await pedir(await sitioCon({ zip: null }))).html, 'igual que vacío');
});

test('importando: lo dice en el título, qué falta y dónde ver el avance', async () => {
  const sitio = await sitioCon({ zip: null, estado: { fase: 'importando' } });
  const pagina = await pedir(sitio);
  comoPagina(pagina);
  assert.equal(textoDe(pagina.html, 'h1'), 'Importando el respaldo');
  assert.equal(textoDe(pagina.html, 'title'), 'Importando el respaldo · Andes ERP');
  assert.match(pagina.texto, /falta terminar de copiar los documentos/);
  assert.ok(etiquetas(pagina.html, 'a').some((a) => a.href === '/recorrido' && /Ver el avance/.test(pagina.html)));
});

test('error: el motivo, escapado, qué hacer, «Reintentar» y «Borrar los datos»', async () => {
  const sitio = await sitioCon({ zip: null, estado: { fase: 'error', detalle: `El respaldo falló: ${HOSTILES.etiqueta}` } });
  const pagina = await pedir(sitio);
  comoPagina(pagina);
  assert.equal(textoDe(pagina.html, 'h1'), 'No se pudo traer la empresa');
  const alerta = /<div class="aviso aviso-error" role="alert">[\s\S]*?<\/div>/.exec(pagina.html)?.[0] ?? '';
  assert.ok(alerta.includes('El respaldo falló: &lt;script&gt;hostil1()&lt;/script&gt;'), alerta);
  assert.match(pagina.texto, /Qué hacer Vuelve a Traer empresa para repetir el recorrido de prueba/);
  assert.ok(etiquetas(pagina.html, 'a').some((a) => a.href === '/recorrido'));
  assert.ok(etiquetas(pagina.html, 'form').some((f) => f.action === '/reiniciar' && f.method === 'post' && f['data-confirmar']));

  // Sin detalle, lo dice.
  const sinDetalle = await sitioCon({ zip: null, estado: { fase: 'error' } });
  assert.match((await pedir(sinDetalle)).texto, /El aviso no dijo el motivo\./);
});

// --- Con datos -------------------------------------------------------------------------------------------

test('con datos: la empresa, las cuatro cifras del ejemplo con su período y su regla', async () => {
  const sitio = await sitioCon({ zip: EJEMPLO });
  const pagina = await pedir(sitio);
  comoPagina(pagina);
  assert.equal(textoDe(pagina.html, 'h1'), 'Ferretería El Faro SpA');
  assert.equal(textoDe(pagina.html, 'title'), 'Inicio · Andes ERP');
  assert.match(pagina.texto, /RUT 11111111-1/);
  // Debajo del nombre, el giro y la comuna, como en cualquier ERP; nada de dónde vinieron los datos.
  assert.equal(sinEntidades(/<p class="entrada">([^<]*)<\/p>/.exec(pagina.html)?.[1] ?? ''), 'Venta al por menor de artículos de ferretería · Valparaíso');
  assert.doesNotMatch(pagina.texto, /respaldo/i);
  // El período, dicho una vez arriba, con la regla de la suma.
  assert.match(pagina.texto, /Últimos 12 meses: nov 2025 – oct 2026 · 30 documentos · Con IVA, en pesos; las notas de crédito restan\./);
  // Lo vendido a crédito, también como parte de las ventas: 1.695.268 / 2.185.049 = 77,6 %.
  assert.match(pagina.texto, /Vendido a crédito \$1\.695\.268 78 % de las ventas/);
  // El ejemplo empieza en mayo de 2026: no hay un año antes entero con qué comparar, y no se compara.
  assert.doesNotMatch(pagina.html, /cifra-cambio-(sube|baja)|% vs\./);
  assert.equal((pagina.texto.match(/nov 2025 – oct 2026/g) ?? []).length, 1, 'el período no se repite en cada tarjeta');
  const cifras = [...pagina.html.matchAll(/<li class="tarjeta inicio-cifra">([\s\S]*?)<\/li>/g)].map(([, c]) => ({
    titulo: textoDe(c, 'h2'),
    valor: /<p class="cifra">([^<]*)<\/p>/.exec(c)[1],
    regla: sinEntidades(/<p class="cifra-etiqueta">([^<]*)<\/p>/.exec(c)[1]),
  }));
  assert.deepEqual(
    cifras.map((c) => [c.titulo, c.valor]),
    [
      ['Ventas', '$2.185.049'],
      ['Compras', '$3.770.944'],
      ['IVA débito menos crédito', '-$236.445'],
      ['Vendido a crédito', '$1.695.268'],
    ],
  );
  assert.match(cifras[2].regla, /Débito \$336\.899 · crédito \$573\.344/);
  assert.equal(cifras[3].regla, 'Facturas con forma de pago crédito, menos sus notas de crédito.');
  // A la empresa se le habla de tú, también en la regla de las compras.
  assert.equal(cifras[1].regla, 'Lo que te facturaron tus proveedores, menos las notas de crédito.');
  // Nada que los documentos no digan.
  assert.doesNotMatch(pagina.texto, /pagado|por cobrar|utilidad/i);
  // Ni los conteos de la importación: el menú ya dice cuántos hay de cada cosa.
  assert.doesNotMatch(pagina.html, /inicio-respaldo|Lo que trajo/);
});

test('con datos: ventas por mes en un gráfico descrito, y los mismos números en una tabla', async () => {
  const sitio = await sitioCon({ zip: EJEMPLO });
  const { html } = await pedir(sitio);
  const [grafico] = etiquetas(html, 'svg').filter((s) => s.role === 'img');
  assert.match(grafico['aria-label'], /^Ventas por mes: noviembre de 2025 \$0, .*mayo de 2026 \$537\.559, .*octubre de 2026 \$182\.487\.$/);
  assert.equal((/<g class="grafico-barras">([\s\S]*?)<\/g>\s*<g class="grafico-etiquetas"/.exec(html)?.[1].match(/<title>/g) ?? []).length, 12);
  const tabla = /<details class="inicio-datos">[\s\S]*?<\/details>/.exec(html)?.[0] ?? '';
  assert.match(tabla, /<th scope="row">mayo de 2026<\/th><td class="num">\$537\.559<\/td><td class="num">\$1\.717\.884<\/td>/);
  assert.equal((tabla.match(/<th scope="row">/g) ?? []).length, 12);
});

test('con datos: los mejores clientes y lo más vendido, en orden y enlazados a su ficha', async () => {
  const sitio = await sitioCon({ zip: EJEMPLO });
  const { html } = await pedir(sitio);
  const bloque = (id) => new RegExp(`aria-labelledby="${id}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? '';
  const filas = (b) => [...b.matchAll(/<a href="([^"]+)">\s*<span class="inicio-primero-fila"><span>([^<]*)(?: <span class="tenue mono">[^<]*<\/span>)?<\/span><strong>([^<]*)<\/strong>/g)].map((m) => [m[1], sinEntidades(m[2]), m[3]]);
  assert.deepEqual(filas(bloque('clientes-titulo'))[0], ['/clientes/22222222-2', 'Constructora Los Robles SpA', '$1.031.004']);
  assert.equal(filas(bloque('clientes-titulo')).length, 5);
  assert.deepEqual(filas(bloque('productos-titulo'))[0], ['/productos/PRD-008', 'Cemento 25 kg', '$740.600']);
  assert.match(bloque('clientes-titulo'), /Por monto vendido, neto de notas de crédito\./);
  // Los mejores proveedores, al lado de lo que más vende, cada uno a su ficha.
  const proveedores = filas(bloque('proveedores-titulo'));
  assert.equal(proveedores.length, 4);
  assert.ok(proveedores.every(([href]) => href.startsWith('/proveedores/')));
  const montos = proveedores.map(([, , m]) => Number(m.replace(/[$.]/g, '')));
  assert.deepEqual(montos, [...montos].sort((a, b) => b - a), 'del que más se le compró al que menos');
  assert.equal(montos.reduce((a, b) => a + b, 0), 3_770_944, 'suman las compras del período');
  // La barra de cada uno es decorativa: el monto está escrito.
  for (const svg of etiquetas(bloque('clientes-titulo'), 'svg')) assert.equal(svg['aria-hidden'], 'true');
});

test('el tablero no habla de la importación: ni del catálogo unido ni de lo que no suma', async () => {
  for (const caso of [EJEMPLO, respaldoDe('catalogo_sin_normalizar'), respaldoDe('con_guias'), respaldoDe('varias_monedas'), respaldoDe('tipo_desconocido')]) {
    const pagina = await pedir(await sitioCon({ zip: caso }));
    comoPagina(pagina);
    assert.doesNotMatch(pagina.texto, /Catálogo ordenado|Fuera de las cifras|no suman?\b|no entran? en las cifras/);
  }
});

test('los documentos que el SII no entregó no van en el tablero: se dicen en Configuración', async () => {
  const pagina = await pedir(await sitioCon({ zip: respaldoDe('con_faltantes') }));
  comoPagina(pagina);
  assert.doesNotMatch(pagina.html, /inicio-faltantes|no entregó/);
});

test('otras monedas, guías y tipos desconocidos no entran en las cifras', async () => {
  const monedas = await pedir(await sitioCon({ zip: respaldoDe('varias_monedas') }));
  comoPagina(monedas);
  // La venta en pesos: 10 × 5.290 con IVA. Las de USD no suman.
  assert.match(monedas.html, /<h2 class="tarjeta-titulo">Ventas<\/h2>\s*<p class="cifra">\$62\.951<\/p>/);
  const desconocido = await pedir(await sitioCon({ zip: respaldoDe('tipo_desconocido') }));
  assert.match(desconocido.html, /<h2 class="tarjeta-titulo">Ventas<\/h2>\s*<p class="cifra">\$0<\/p>/);
});

test('un respaldo sin ventas ni compras: cifras en cero, un gráfico sin barras altas y sin primeros', async () => {
  const pagina = await pedir(await sitioCon({ zip: respaldoDe('vacio') }));
  comoPagina(pagina);
  assert.match(pagina.html, /<h2 class="tarjeta-titulo">Ventas<\/h2>\s*<p class="cifra">\$0<\/p>/);
  for (const r of etiquetas(pagina.html, 'rect').filter((r) => !r.class)) assert.equal(r.height, '0');
  assert.match(pagina.texto, /No hay ventas en pesos en el período\./);
  assert.doesNotMatch(pagina.html, /NaN|Infinity/);
});

test('con varios años: el selector de año por GET cambia el período, y un año sin documentos se ignora', async () => {
  const sitio = await sitioCon({ zip: respaldoDe('varios_anios') });
  const inicio = await pedir(sitio);
  comoPagina(inicio);
  const selector = /<nav class="inicio-anios"[\s\S]*?<\/nav>/.exec(inicio.html)?.[0] ?? '';
  const enlaces = etiquetas(selector, 'a');
  assert.deepEqual(enlaces.map((a) => a.href), ['/', '/?anio=2026', '/?anio=2025', '/?anio=2024', '/?anio=2023', '/?anio=2022']);
  assert.equal(enlaces[0]['aria-current'], 'page');

  const anio = await pedir(sitio, '/?anio=2023');
  comoPagina(anio);
  assert.equal(textoDe(anio.html, 'title'), 'Inicio, 2023 · Andes ERP');
  assert.match(anio.texto, /Año 2023 · \d+ documentos/);
  assert.equal(etiquetas(/<nav class="inicio-anios"[\s\S]*?<\/nav>/.exec(anio.html)[0], 'a').find((a) => a['aria-current'])?.href, '/?anio=2023');
  assert.match(etiquetas(anio.html, 'svg').find((s) => s.role === 'img')['aria-label'], /^Ventas por mes: enero de 2023 .* diciembre de 2023 /);

  // Un año sin documentos, o algo que no es un año: el período de siempre, sin error.
  for (const raro of ['1999', 'abc', '', '2023.5', '-1', '9'.repeat(400)]) {
    const pagina = await pedir(sitio, `/?anio=${encodeURIComponent(raro)}`);
    comoPagina(pagina);
    assert.equal(textoDe(pagina.html, 'title'), 'Inicio · Andes ERP', raro);
  }
});

test('con un solo año de datos no hay selector', async () => {
  assert.doesNotMatch((await pedir(await sitioCon({ zip: EJEMPLO }))).html, /inicio-anios/);
});

test('con datos y una importación o un error, los datos siguen y arriba se dice qué pasa; un recorrido empezado, no', async () => {
  for (const [estado, texto] of [
    [{ fase: 'importando' }, /Se están importando datos nuevos\. Hasta que termine, ves los anteriores\./],
    [{ fase: 'error', detalle: HOSTILES.atributo }, /La última importación falló:.*hostil2.*Ves los datos anteriores\./],
  ]) {
    const pagina = await pedir(await sitioCon({ zip: EJEMPLO, estado }));
    comoPagina(pagina);
    assert.equal(textoDe(pagina.html, 'h1'), 'Ferretería El Faro SpA', estado.fase);
    assert.match(pagina.texto, texto, estado.fase);
    assert.match(pagina.html, /<div class="aviso[^"]*inicio-aviso" role="(?:status|alert)">/, estado.fase);
    assert.ok(pagina.html.includes('<a class="boton boton-chico" href="/configuracion">Ver en Configuración</a>'), estado.fase);
  }
  // Un recorrido empezado todavía no cambia nada de lo que se ve: el tablero no lo dice.
  const esperando = await pedir(await sitioCon({ zip: EJEMPLO, estado: { fase: 'esperando' } }));
  assert.doesNotMatch(esperando.html, /inicio-aviso|recorrido en curso/);
  assert.doesNotMatch((await pedir(await sitioCon({ zip: EJEMPLO }))).html, /inicio-aviso/);
});

// --- El cartel de llegada ---------------------------------------------------------------------------

test('el cartel «Llegó tu empresa» sale solo con ?llego=1 y datos, con los números del respaldo', async () => {
  const sitio = await sitioCon({ zip: EJEMPLO });
  assert.doesNotMatch((await pedir(sitio)).html, /class="llegada"/, 'sin ?llego=1 no sale');
  assert.doesNotMatch((await pedir(sitio, '/?llego=0')).html, /class="llegada"/);

  const pagina = await pedir(sitio, '/?llego=1');
  comoPagina(pagina);
  assert.equal(textoDe(pagina.html, 'title'), 'Llegó tu empresa · Andes ERP');
  // data-llegada: ui.js le quita el ?llego=1 a la dirección para que recargar no lo repita.
  assert.match(pagina.html, /<section class="llegada" aria-labelledby="llegada-titulo" data-llegada>/);
  const cartel = /<section class="llegada"[\s\S]*?<\/section>/.exec(pagina.html)?.[0] ?? '';
  assert.match(cartel, /<h2 id="llegada-titulo">Llegó tu empresa<\/h2>/);
  assert.match(cartel, /Ferretería El Faro SpA ya está en Andes ERP/);
  // No promete «toda su historia»: el respaldo puede traer faltantes, y el cartel no los mira.
  assert.doesNotMatch(cartel, /toda su historia/);
  // Cada número: el valor real para el lector de pantalla y su gemelo aria-hidden con data-contar.
  const numeros = [...cartel.matchAll(/<li><strong><span class="solo-lectores">([^<]*)<\/span><span aria-hidden="true" data-contar="([^"]*)">([^<]*)<\/span><\/strong> ([^<]*)<\/li>/g)].map((m) => m.slice(1));
  assert.deepEqual(numeros, [
    ['30', '30', '30', 'documentos'],
    ['5', '5', '5', 'clientes'],
    ['4', '4', '4', 'proveedores'],
    ['12', '12', '12', 'productos'],
  ]);
  // Se cierra con un enlace, sin JavaScript.
  assert.ok(etiquetas(cartel, 'a').some((a) => a.href === '/' && a['aria-label'] === 'Cerrar el aviso de llegada'));
  // El <h1> sigue siendo la empresa.
  assert.equal(textoDe(pagina.html, 'h1'), 'Ferretería El Faro SpA');
});

test('sin datos, ?llego=1 no inventa un cartel: muestra el estado que corresponde', async () => {
  for (const estado of [null, { fase: 'esperando' }, { fase: 'importando' }, { fase: 'error', detalle: 'x' }, { fase: 'listo' }]) {
    const pagina = await pedir(await sitioCon({ zip: null, estado }), '/?llego=1');
    comoPagina(pagina);
    assert.doesNotMatch(pagina.html, /class="llegada"|data-llegada|data-contar/, JSON.stringify(estado));
  }
});

test('?llego= con otro valor no es el del recorrido: sin cartel, y el inicio de siempre', async () => {
  const sitio = await sitioCon({ zip: EJEMPLO });
  for (const ruta of ['/?llego=0', '/?llego=', '/?llego', '/?llego=true', '/?llego=si', '/?llego=11', '/?llego=01', '/?llego=1.0', '/?llego=%201', '/?llego=1%20', '/?LLEGO=1', '/?llego=1&llego=1', '/?llego=1&llego=0', '/?llego=0&llego=1', '/?llego[]=1']) {
    const pagina = await pedir(sitio, ruta);
    comoPagina(pagina);
    assert.doesNotMatch(pagina.html, /class="llegada"|data-llegada/, ruta);
    assert.equal(textoDe(pagina.html, 'title'), 'Inicio · Andes ERP', ruta);
    assert.equal(textoDe(pagina.html, 'h1'), 'Ferretería El Faro SpA', ruta);
  }
  // Junto a otros parámetros, llego=1 sigue valiendo.
  const conAnio = await pedir(sitio, '/?anio=2025&llego=1');
  assert.match(conAnio.html, /<section class="llegada"[^>]* data-llegada>/);
  assert.match(textoDe(conAnio.html, 'title'), /^Llegó tu empresa/);
});

test('con datos pero el aviso en otra fase que listo, ?llego=1 no muestra el cartel: los datos son los de antes', async () => {
  // Un respaldo nuevo que se espera o se importa todavía no llegó, y uno con error no va a llegar.
  for (const estado of [{ fase: 'esperando' }, { fase: 'importando' }, { fase: 'error', detalle: 'El respaldo falló: X.' }]) {
    const pagina = await pedir(await sitioCon({ zip: EJEMPLO, estado }), '/?llego=1');
    comoPagina(pagina);
    assert.doesNotMatch(pagina.html, /class="llegada"|data-llegada/, estado.fase);
    assert.equal(textoDe(pagina.html, 'title'), 'Inicio · Andes ERP', estado.fase);
    if (estado.fase !== 'esperando') assert.match(pagina.html, /inicio-aviso/, `${estado.fase}: el aviso de su fase sí se muestra`);
  }
  // Listo, anotado por el receptor, sí.
  const listo = await pedir(await sitioCon({ zip: EJEMPLO, estado: { fase: 'listo', detalle: 'Respaldo importado: 20 ventas y 12 compras.' } }), '/?llego=1');
  assert.match(listo.html, /<section class="llegada"[^>]* data-llegada>/);
});

test('llegoDelRecorrido: un único llego=1 y el aviso en listo', () => {
  const listo = { fase: 'listo' };
  const de = (query) => new URL(`http://erp.test/${query}`);
  assert.equal(llegoDelRecorrido(de('?llego=1'), listo), true);
  assert.equal(llegoDelRecorrido(de('?anio=2025&llego=1#x'), listo), true);
  for (const query of ['', '?llego=0', '?llego=', '?llego', '?llego=1&llego=1', '?llego=true', '?Llego=1']) assert.equal(llegoDelRecorrido(de(query), listo), false, query);
  for (const estado of [null, undefined, {}, { fase: 'vacio' }, { fase: 'esperando' }, { fase: 'importando' }, { fase: 'error' }, { fase: 'LISTO' }]) {
    assert.equal(llegoDelRecorrido(de('?llego=1'), estado), false, JSON.stringify(estado));
  }
});

test('con un respaldo hostil, el cartel y el tablero escapan todo', async () => {
  const sitio = await sitioCon({ zip: respaldoDe('hostil') });
  for (const ruta of ['/', '/?llego=1']) {
    const pagina = await pedir(sitio, ruta);
    comoPagina(pagina);
    assert.ok(pagina.html.includes('&lt;script&gt;hostil1()&lt;/script&gt;'), ruta);
  }
  const form = etiquetas((await pedir(sitio, '/configuracion')).html, 'form').find((f) => f.action === '/reiniciar');
  assert.equal(form['data-confirmar'], `¿Borrar los datos de ${HOSTILES.etiqueta}? Andes ERP queda como recién instalado.`);
});

// --- «Borrar los datos» ----------------------------------------------------------------------------

test('«Borrar los datos» está en Configuración, no en el tablero; pide confirmación con el nombre de la empresa, y sin JavaScript sigue siendo un POST que exige el Origin', async () => {
  const sitio = await sitioCon({ zip: EJEMPLO });
  assert.doesNotMatch((await pedir(sitio)).html, /action="\/reiniciar"/, 'el tablero no tiene botones destructivos');
  const { html } = await pedir(sitio, '/configuracion');
  const form = etiquetas(html, 'form').find((f) => f.action === '/reiniciar');
  assert.equal(form.method, 'post');
  assert.equal(form['data-confirmar'], '¿Borrar los datos de Ferretería El Faro SpA? Andes ERP queda como recién instalado.');
  assert.match(/<form method="post" action="\/reiniciar"[\s\S]*?<\/form>/.exec(html)[0], /<button class="boton boton-peligro" type="submit">Borrar los datos<\/button>/);

  // Sin Origin (el sitio de prueba lo exige) o de otro sitio: no borra.
  for (const headers of [{}, { Origin: 'https://otro.example' }]) {
    const respuesta = await fetch(`${sitio.url}/reiniciar`, { method: 'POST', redirect: 'manual', headers });
    assert.equal(respuesta.status, 403);
    assert.equal(textoDe((await pedir(sitio)).html, 'h1'), 'Ferretería El Faro SpA');
  }
  // Desde el propio ERP, como lo manda el formulario: borra y vuelve al inicio vacío.
  const respuesta = await fetch(`${sitio.url}/reiniciar`, { method: 'POST', redirect: 'manual', headers: { Origin: sitio.url } });
  assert.equal(respuesta.status, 303);
  assert.equal(respuesta.headers.get('location'), '/');
  assert.equal(textoDe((await pedir(sitio)).html, 'h1'), 'Trae tu empresa desde el facturador gratuito');
});

// --- Los conteos del menú --------------------------------------------------------------------------------

test('toda página con datos lleva los conteos en el menú; sin datos, no', async () => {
  const sitio = await sitioCon({ zip: EJEMPLO });
  const esperados = { productos: '12', clientes: '5', proveedores: '4', ventas: '20', compras: '10' };
  for (const ruta of ['/', '/?llego=1', '/productos', '/clientes', '/proveedores', '/ventas', '/compras', '/ventas/11111111-1_33_1201', '/compras/77777777-7_33_8812']) {
    assert.deepEqual(conteosDelMenu((await pedir(sitio, ruta)).html), esperados, ruta);
  }
  // Después de borrar, el menú vuelve a no tener conteos: el índice se descarta con el almacén.
  await fetch(`${sitio.url}/reiniciar`, { method: 'POST', headers: { Origin: sitio.url } });
  assert.deepEqual(conteosDelMenu((await pedir(sitio)).html), {});
});

// Un respaldo dañado o hecho a mano puede traer un monto de 22 cifras: toFixed lo escribe entonces en notación
// exponencial («1e+21»), y numero() no puede romper la página por eso.
test('un monto de más de 21 cifras no rompe el inicio, las listas ni las fichas: se escribe entero', async () => {
  const zip = armarRespaldo({ ventas: [{ folio: 1, fecha: '2026-05-02', contraparte: CLIENTES[0], lineas: [linea('Cemento 25 kg', 1, 1e21)] }] });
  const sitio = await sitioCon({ zip, estado: { fase: 'listo', detalle: null } });
  for (const ruta of ['/', '/?llego=1', '/ventas', '/clientes', '/productos', `/clientes/${CLIENTES[0].rut}`, '/productos/PRD-001']) {
    const { respuesta, html } = await pedir(sitio, ruta);
    assert.equal(respuesta.status, 200, ruta);
    assert.doesNotMatch(html, /e\+21/, ruta);
  }
  // Con todas sus cifras: 22, en ocho grupos.
  assert.match((await pedir(sitio, '/ventas')).html, /\$\d{1,3}(?:\.\d{3}){7}\b/);
});

test('«Cerrar» en el cartel deja el inicio como estaba: con el año elegido, si se eligió uno', async () => {
  const sitio = await sitioCon({ zip: respaldoDe('varios_anios') });
  const cerrar = (html) => etiquetas(/<section class="llegada"[\s\S]*?<\/section>/.exec(html)?.[0] ?? '', 'a').find((a) => a.class === 'llegada-cerrar')?.href;
  assert.equal(cerrar((await pedir(sitio, '/?llego=1')).html), '/');
  assert.equal(cerrar((await pedir(sitio, '/?anio=2024&llego=1')).html), '/?anio=2024');
  // Un año sin documentos se ignora, como en el selector: cerrar lleva al inicio a secas.
  assert.equal(cerrar((await pedir(sitio, '/?anio=1999&llego=1')).html), '/');
});

test('con un año antes entero, ventas y compras dicen cuánto cambiaron; sin él, no', async () => {
  const sitio = await sitioCon({ zip: respaldoDe('varios_anios') });
  const pagina = await pedir(sitio);
  comoPagina(pagina);
  const cambios = [...pagina.html.matchAll(/<p class="cifra-cambio cifra-cambio-(sube|baja|igual)">([^<]*)<\/p>/g)].map((m) => sinEntidades(m[2]));
  // Ventas, compras y la parte a crédito de las ventas; el IVA no se compara.
  assert.equal(cambios.length, 3, cambios.join(' | '));
  assert.match(cambios[0], /^[+−]?\d+ % vs\. [a-z]{3}(–[a-z]{3} \d{4}| \d{4} – [a-z]{3} \d{4})$/);
  assert.match(cambios[1], /% vs\./);
  assert.match(cambios[2], /^\d+ % de las ventas$/);
  // El año más antiguo no tiene uno antes: sin comparación.
  const primero = await pedir(sitio, '/?anio=2022');
  assert.doesNotMatch(primero.html, /% vs\./);
});
