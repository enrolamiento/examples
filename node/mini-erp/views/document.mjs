// El detalle de una venta, una compra o una guía de despacho: el PDF primero, su línea de tiempo, sus referencias en los dos
// sentidos, las partes, las líneas y el XML plegado. Los datos llegan de queries.documento (app.mjs los
// pide): esta vista no lee nada.

import { nombreLegible } from './maestros.mjs';
import { cuantos, escapar, fecha, hrefDeDocumento, monto, numero, pagina } from './layout.mjs';
import { LIBROS, esGuia, nombreDelTipo } from './lists.mjs';
import { botonCopiar, enlaceAFicha, regionDeAnuncios, rutConPuntos } from './records.mjs';

// El XML como texto, en la codificación que declara: los DTE del SII suelen venir en ISO-8859-1. Se
// muestra siempre escapado y no se parsea: ningún parser ve sus entidades ni su DOCTYPE.
function textoDelXml(bytes) {
  const declaracion = /encoding\s*=\s*["']([^"']+)["']/i.exec(bytes.subarray(0, 200).toString('latin1'));
  const latin1 = declaracion && /^(iso-8859-1|latin-?1|windows-1252)$/i.test(declaracion[1]);
  return new TextDecoder(latin1 ? 'latin1' : 'utf-8').decode(bytes);
}

function parteDelDocumento(titulo, parte = {}) {
  const datos = [
    ['RUT', parte.rut],
    ['Giro', parte.giro],
    ['Dirección', [parte.direccion, parte.comuna, parte.ciudad !== parte.comuna ? parte.ciudad : null].filter(Boolean).join(', ')],
    ['Correo', parte.email],
  ].filter(([, valor]) => valor);
  return `<div class="tarjeta parte">
            <h2 class="tarjeta-titulo">${escapar(titulo)}</h2>
            <p class="parte-nombre">${escapar(nombreLegible(parte.razon_social))}</p>
            <dl class="datos">
              ${datos.map(([clave, valor]) => `<div><dt>${escapar(clave)}</dt><dd>${escapar(valor)}</dd></div>`).join('\n              ')}
            </dl>
          </div>`;
}

function lineaDelDetalle(linea, moneda) {
  const codigo = linea.codigo_producto ?? linea.codigos?.[0]?.valor ?? '';
  const descuentoHtml = typeof linea.descuento_monto === 'number' && linea.descuento_monto !== 0
    ? `<span class="secundario">Descuento ${escapar(monto(linea.descuento_monto, moneda))}${typeof linea.descuento_pct === 'number' ? ` (${escapar(numero(linea.descuento_pct))} %)` : ''}</span>`
    : '';
  return `<tr>
                <td class="num tenue">${escapar(linea.linea)}</td>
                <td class="mono">${escapar(codigo)}</td>
                <td>${escapar(linea.nombre)}${linea.descripcion ? `<span class="secundario">${escapar(linea.descripcion)}</span>` : ''}${descuentoHtml}</td>
                <td class="num sin-corte">${escapar(numero(linea.cantidad))}${linea.unidad ? ` ${escapar(linea.unidad)}` : ''}</td>
                <td class="num">${escapar(monto(linea.precio_unitario, moneda))}</td>
                <td class="num">${escapar(monto(linea.monto, moneda))}</td>
              </tr>`;
}

function totalesDelDocumento(totales = {}, moneda) {
  const filas = [
    totales.neto !== null && totales.neto !== undefined ? ['Neto', monto(totales.neto, moneda)] : null,
    totales.exento !== null && totales.exento !== undefined ? ['Exento', monto(totales.exento, moneda)] : null,
    totales.iva !== null && totales.iva !== undefined
      ? [typeof totales.tasa_iva === 'number' ? `IVA (${numero(totales.tasa_iva)} %)` : 'IVA', monto(totales.iva, moneda)]
      : null,
    ...(totales.otros_impuestos ?? []).map((i) => [
      `Impuesto ${i.tipo ?? ''}${typeof i.tasa === 'number' ? ` (${numero(i.tasa)} %)` : ''}`,
      monto(i.monto, moneda),
    ]),
  ].filter(Boolean);
  return `<dl class="totales">
              ${filas.map(([clave, valor]) => `<div><dt>${escapar(clave)}</dt><dd>${escapar(valor)}</dd></div>`).join('\n              ')}
              <div class="totales-total"><dt>Total</dt><dd>${escapar(monto(totales.total, moneda))}</dd></div>
            </dl>`;
}

// El nombre corto de un tipo de documento, para las referencias: el respaldo da el nombre del documento
// mismo, no el de los que nombra. Un tipo que no está acá (una orden de compra, un código propio) se
// muestra con su número.
const TIPOS_CORTOS = {
  30: 'Factura', 32: 'Factura exenta', 33: 'Factura', 34: 'Factura exenta', 39: 'Boleta', 41: 'Boleta exenta',
  43: 'Liquidación-factura', 46: 'Factura de compra', 52: 'Guía de despacho', 56: 'Nota de débito', 61: 'Nota de crédito',
  110: 'Factura de exportación', 111: 'Nota de débito de exportación', 112: 'Nota de crédito de exportación',
  801: 'Orden de compra',
};
const tipoCorto = (tipo) => TIPOS_CORTOS[Number(tipo)] ?? `Documento tipo ${tipo ?? '—'}`;
const NOTAS_DE_CREDITO = [61, 112];

// Una referencia como enlace a su documento si está en el respaldo, o como texto si no.
function documentoReferido(r, rutaDelLibro) {
  const texto = `${tipoCorto(r.tipo)} N° ${r.folio ?? '—'}`;
  return r.id ? `<a href="${escapar(hrefDeDocumento(rutaDelLibro, r.id))}">${escapar(texto)}</a>` : `${escapar(texto)} <span class="tenue">(no registrado)</span>`;
}

// Las referencias en los dos sentidos: a qué documentos se refiere este, y cuáles se refieren a él (una
// nota de crédito que lo corrige, por ejemplo).
function referenciasDelDocumento(refiereA, referidoPor, rutaDelLibro) {
  if (refiereA.length === 0 && referidoPor.length === 0) return '';
  const idaHtml = refiereA.map(
    (r) => `<li>${documentoReferido(r, rutaDelLibro)}${r.fecha ? `, del ${escapar(fecha(r.fecha))}` : ''}${r.razon ? `: ${escapar(r.razon)}` : ''}</li>`,
  );
  const vueltaHtml = referidoPor.map(
    (r) => `<li>${documentoReferido(r, rutaDelLibro)}${r.fecha ? `, del ${escapar(fecha(r.fecha))}` : ''}</li>`,
  );
  return `
        <section class="tarjeta seccion" aria-labelledby="doc-referencias">
          <h2 class="tarjeta-titulo" id="doc-referencias">Referencias</h2>
          <div class="referencias-dos">
            ${idaHtml.length ? `<div><h3 class="referencias-titulo">Se refiere a</h3><ul class="referencias">${idaHtml.join('')}</ul></div>` : ''}
            ${vueltaHtml.length ? `<div><h3 class="referencias-titulo">Se refieren a este</h3><ul class="referencias">${vueltaHtml.join('')}</ul></div>` : ''}
          </div>
        </section>`;
}

// Contado, crédito o sin costo (forma_pago del DTE). Nunca «pagado»: el respaldo no lo sabe.
const FORMAS_DE_PAGO = { 1: 'al contado', 2: 'a crédito', 3: 'sin costo' };

// La línea de tiempo: la emisión, lo que este documento corrige, lo que lo corrige después y el
// vencimiento. En orden de fecha; lo que no trae fecha, al final.
function lineaDeTiempo(libro, documento, refiereA, referidoPor, contraparte) {
  const { ruta } = LIBROS[libro];
  const quien = contraparte?.razon_social ?? documento.contraparte?.razon_social ?? null;
  const forma = FORMAS_DE_PAGO[documento.forma_pago];
  // Cada hito guarda texto, no HTML: el HTML se arma al final, al interpolar, y ahí se escapa. Un hito que
  // nombra otro documento guarda la referencia (`referido`), y su enlace lo arma documentoReferido.
  const hitos = [
    {
      fecha: documento.fecha_emision,
      titulo: libro === 'ventas' ? `Emitida${quien ? ` a ${quien}` : ''}` : `Recibida${quien ? ` de ${quien}` : ''}`,
      detalle: [fecha(documento.fecha_emision), `${monto(documento.totales?.total, documento.moneda)}${forma ? ` ${forma}` : ''}`].join(' · '),
    },
    ...refiereA.map((r) => ({
      fecha: r.fecha,
      titulo: 'Corrige o completa ',
      referido: r,
      detalle: [r.fecha ? fecha(r.fecha) : null, r.razon].filter(Boolean).join(' · '),
    })),
    ...referidoPor.map((r) => ({
      fecha: r.fecha,
      titulo: '',
      referido: r,
      detalle: `${fecha(r.fecha)} · ${NOTAS_DE_CREDITO.includes(Number(r.tipo)) ? 'resta de este documento' : 'se refiere a este documento'}`,
    })),
    ...(documento.fecha_vencimiento
      ? [{ fecha: documento.fecha_vencimiento, titulo: 'Vencimiento', detalle: fecha(documento.fecha_vencimiento) }]
      : []),
  ];
  const ordenable = (f) => (typeof f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : '9999');
  const ordenados = hitos.map((h, i) => [h, i]).sort(([a, i], [b, j]) => (ordenable(a.fecha) < ordenable(b.fecha) ? -1 : ordenable(a.fecha) > ordenable(b.fecha) ? 1 : i - j));
  return `<section class="tarjeta seccion" aria-labelledby="doc-tiempo">
            <h2 class="tarjeta-titulo" id="doc-tiempo">Línea de tiempo</h2>
            <ol class="linea-de-tiempo">
              ${ordenados.map(([h]) => `<li><span class="linea-de-tiempo-titulo">${escapar(h.titulo)}${h.referido ? documentoReferido(h.referido, ruta) : ''}</span><span class="tenue">${escapar(h.detalle)}</span></li>`).join('\n              ')}
            </ol>
          </section>`;
}

// Lo que el ERP reconoce del documento: su contraparte y, por línea, su producto del catálogo.
function enElErp(config, libro, documento, contraparte, lineas) {
  const itemsHtml = [];
  if (contraparte) {
    const verbo = libro === 'ventas' ? 'Le vendes' : 'Le compras';
    itemsHtml.push(`<div><dt>${escapar(libro === 'ventas' ? 'Cliente' : 'Proveedor')}</dt><dd>${enlaceAFicha(contraparte.cual, contraparte.rut, nombreLegible(contraparte.razon_social) ?? contraparte.rut)}<span class="secundario">${escapar(`${verbo} desde el ${fecha(contraparte.primero)} · ${cuantos(contraparte.documentos, 'documento', 'documentos')}`)}</span></dd></div>`);
  }
  for (const { linea, producto } of lineas) {
    if (!producto) continue;
    itemsHtml.push(`<div><dt>${escapar(`Línea ${linea ?? '—'}`)}</dt><dd>${enlaceAFicha('productos', producto.codigo, producto.nombre ?? producto.codigo)}</dd></div>`);
  }
  if (itemsHtml.length === 0) return '';
  return `<section class="tarjeta seccion" aria-labelledby="doc-en-el-erp">
            <h2 class="tarjeta-titulo" id="doc-en-el-erp">En ${escapar(config.marca.nombre)}</h2>
            <dl class="datos">
              ${itemsHtml.join('\n              ')}
            </dl>
          </section>`;
}

// En una compra: lo que pagas por cada línea contra el precio último al que lo vendes. Solo con las líneas
// que calzan exacto con un nombre del catálogo (queries ya lo decidió) y en pesos de los dos lados: un
// parecido no basta para comparar precios.
function compraContraVenta(documento, lineas) {
  if ((documento.moneda ?? 'CLP') !== 'CLP') return '';
  const porLinea = new Map((documento.detalle ?? []).map((l) => [l.linea, l]));
  const filasHtml = lineas
    .filter(({ linea, producto }) => producto && producto.moneda === 'CLP' && typeof producto.precio === 'number' && typeof porLinea.get(linea)?.precio_unitario === 'number')
    .map(({ linea, producto }) => `<li>
              ${enlaceAFicha('productos', producto.codigo, producto.nombre ?? producto.codigo, 'compra-venta-nombre')}
              <span>Lo compras a <strong>${escapar(monto(porLinea.get(linea).precio_unitario))}</strong> y lo vendes a <strong>${escapar(monto(producto.precio))}</strong></span>
            </li>`);
  if (filasHtml.length === 0) return '';
  return `<section class="tarjeta seccion" aria-labelledby="doc-compra-venta">
            <h2 class="tarjeta-titulo" id="doc-compra-venta">Lo compras a… y lo vendes a…</h2>
            <p class="tenue">El precio de esta factura contra el precio último de venta del catálogo. Solo las líneas cuyo nombre calza exacto con un producto.</p>
            <ul class="compra-venta">
            ${filasHtml.join('\n            ')}
            </ul>
          </section>`;
}

// Cómo abre el visor de PDF del navegador: sin el panel de miniaturas y con la página al ancho del marco
// (navpanes y view los lee Chrome; pagemode y zoom, el de Firefox). Sin esto, Chrome mostraba la página
// entera, chica, al lado de sus miniaturas. Es un fragmento: no llega al servidor.
const VISOR_DE_PDF = '#navpanes=0&pagemode=none&view=FitH&zoom=page-width';

// El detalle de una venta o una compra. `documento`: el de queries.documento (o el del almacén); `xml`: el
// Buffer del XML, o null; `hayPdf`: si el respaldo trae el PDF. Lo demás sale de queries.documento: sus
// referencias en los dos sentidos, la contraparte y el producto de cada línea.
export function paginaDocumento(config, libro, documento, { xml, hayPdf, refiereA = null, referidoPor = [], contraparte = null, lineas = [], conteos = null }) {
  const { ruta } = LIBROS[libro];
  // Una guía de despacho vive en su propio libro: las migas y el menú llevan a Guías de despacho.
  const deLaLista = esGuia(documento) ? LIBROS.guias : LIBROS[libro];
  const base = hrefDeDocumento(ruta, documento.id);
  const nombre = `${nombreDelTipo(documento)} N° ${documento.folio}`;
  const moneda = documento.moneda;
  const filasHtml = (documento.detalle ?? []).map((linea) => lineaDelDetalle(linea, moneda));
  // Sin las de queries, las referencias que trae el documento, sin enlace.
  const ida = refiereA ?? (Array.isArray(documento.referencias) ? documento.referencias : []).map((r) => ({ tipo: r.tipo_doc, folio: r.folio, fecha: r.fecha, razon: r.razon, id: null }));
  const rutContraparte = contraparte?.rut ?? (libro === 'ventas' ? documento.receptor?.rut : documento.emisor?.rut) ?? null;
  const corregida = referidoPor.some((r) => NOTAS_DE_CREDITO.includes(Number(r.tipo)));
  const insigniasHtml = [
    documento.estado_sii ? `<span class="insignia${/acept/i.test(documento.estado_sii) ? ' insignia-exito' : ''}">${escapar(documento.estado_sii)}</span>` : '',
    corregida ? '<span class="insignia insignia-aviso">Con nota de crédito</span>' : '',
  ].filter(Boolean);
  // Copiar el folio y el RUT van junto a esos datos; arriba a la derecha, solo las descargas.
  const accionesHtml = [
    xml ? `<a class="boton" href="${escapar(base)}/xml" download="${escapar(documento.id)}.xml">Descargar XML</a>` : '',
    hayPdf ? `<a class="boton boton-primario" href="${escapar(base)}/pdf" download="${escapar(documento.id)}.pdf">Descargar PDF</a>` : '',
  ].filter(Boolean);
  const emitido = libro === 'compras' ? 'Recibido, emitido el' : 'Emitido el';
  return pagina(config, {
    titulo: nombre,
    actual: deLaLista.ruta,
    conteos,
    migas: [{ texto: deLaLista.titulo, href: deLaLista.ruta }, { texto: nombre }],
    cuerpo: `${regionDeAnuncios()}        <header class="encabezado encabezado-fila">
          <div>
            <p class="sobretitulo">Tipo ${escapar(documento.tipo_dte)}${rutContraparte ? ` · ${escapar(libro === 'ventas' ? 'cliente' : 'proveedor')} <span class="mono">${escapar(rutConPuntos(rutContraparte))}</span> ${botonCopiar(rutContraparte, 'RUT')}` : ''}</p>
            <h1>${escapar(nombre)}</h1>
            <p class="entrada"><strong class="documento-total">${escapar(monto(documento.totales?.total, moneda))}</strong> · ${escapar(emitido.toLowerCase())} ${escapar(fecha(documento.fecha_emision))}${documento.fecha_vencimiento ? escapar(` · vence el ${fecha(documento.fecha_vencimiento)}`) : ''} ${botonCopiar(String(documento.folio ?? ''), 'folio')}</p>
            ${insigniasHtml.length ? `<p class="documento-insignias">${insigniasHtml.join(' ')}</p>` : ''}
          </div>
          <div class="acciones">${accionesHtml.join('')}</div>
        </header>
        <div class="documento-rejilla">
          <section class="tarjeta seccion documento-pdf" aria-labelledby="doc-pdf">
            <div class="documento-pdf-cabeza">
              <h2 class="tarjeta-titulo" id="doc-pdf">PDF</h2>
              ${hayPdf ? `<a class="boton boton-chico pdf-abrir" href="${escapar(base)}/pdf" target="_blank" rel="noopener">Abrir el PDF<span class="solo-lectores"> en otra pestaña</span></a>` : ''}
            </div>
            ${hayPdf ? `<iframe class="pdf" src="${escapar(`${base}/pdf${VISOR_DE_PDF}`)}" title="${escapar(`PDF de ${nombre}`)}"></iframe>` : '<p class="tenue">Este documento no tiene PDF.</p>'}
          </section>
          <div class="documento-lado">
          ${lineaDeTiempo(libro, documento, ida, referidoPor, contraparte)}
          ${enElErp(config, libro, documento, contraparte, lineas)}
          </div>
        </div>${libro === 'compras' ? `\n        ${compraContraVenta(documento, lineas)}` : ''}
        <div class="partes">
          ${parteDelDocumento('Emisor', documento.emisor)}
          ${parteDelDocumento('Receptor', documento.receptor)}
        </div>
        <section class="tarjeta seccion">
          <h2 class="tarjeta-titulo">Detalle</h2>
          <div class="tabla-marco" tabindex="0" role="region" aria-label="Detalle del documento">
            <table class="tabla">
              <thead><tr><th scope="col" class="num">#</th><th scope="col">Código</th><th scope="col">Descripción</th><th scope="col" class="num">Cantidad</th><th scope="col" class="num">Precio unitario</th><th scope="col" class="num">Monto</th></tr></thead>
              <tbody>
              ${filasHtml.join('\n              ')}
              </tbody>
            </table>
          </div>
          ${totalesDelDocumento(documento.totales, moneda)}
        </section>${referenciasDelDocumento(ida, referidoPor, ruta)}
        <section class="tarjeta seccion">
          <h2 class="tarjeta-titulo">XML</h2>
          ${xml
            ? `<details class="xml-plegado">
            <summary>XML del SII <span class="tenue">· para el desarrollador</span></summary>
            <pre class="xml"><code>${escapar(textoDelXml(xml))}</code></pre>
          </details>`
            : '<p class="tenue">Este documento no tiene XML.</p>'}
        </section>`,
  });
}
