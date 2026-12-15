// El detalle de una venta o una compra, con su PDF y su XML.

import { escapar, fecha, monto, numero, pagina } from './layout.mjs';
import { LIBROS, nombreDelTipo } from './lists.mjs';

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
            <p class="parte-nombre">${escapar(parte.razon_social)}</p>
            <dl class="datos">
              ${datos.map(([clave, valor]) => `<div><dt>${escapar(clave)}</dt><dd>${escapar(valor)}</dd></div>`).join('\n              ')}
            </dl>
          </div>`;
}

function lineaDelDetalle(linea, moneda) {
  const codigo = linea.codigo_producto ?? linea.codigos?.[0]?.valor ?? '';
  const descuento = typeof linea.descuento_monto === 'number' && linea.descuento_monto !== 0
    ? `<span class="secundario">Descuento ${escapar(monto(linea.descuento_monto, moneda))}${typeof linea.descuento_pct === 'number' ? ` (${escapar(numero(linea.descuento_pct))} %)` : ''}</span>`
    : '';
  return `<tr>
                <td class="num tenue">${escapar(linea.linea)}</td>
                <td class="mono">${escapar(codigo)}</td>
                <td>${escapar(linea.nombre)}${linea.descripcion ? `<span class="secundario">${escapar(linea.descripcion)}</span>` : ''}${descuento}</td>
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

function referenciasDelDocumento(referencias = []) {
  if (referencias.length === 0) return '';
  const items = referencias.map(
    (r) => `<li>Tipo ${escapar(r.tipo_doc)}, folio <strong>${escapar(r.folio)}</strong>${r.fecha ? `, del ${escapar(fecha(r.fecha))}` : ''}${r.razon ? `: ${escapar(r.razon)}` : ''}</li>`,
  );
  return `
        <section class="tarjeta seccion">
          <h2 class="tarjeta-titulo">Se refiere a</h2>
          <ul class="referencias">
            ${items.join('\n            ')}
          </ul>
        </section>`;
}

// El detalle de una venta o una compra: encabezado, partes, líneas y totales, el PDF incrustado
// (servido por este mismo origen) y el XML como texto. `xml` es el Buffer del almacén, o null.
export function paginaDocumento(config, libro, documento, { xml, hayPdf, conteos = null }) {
  const { titulo, ruta } = LIBROS[libro];
  const base = `${ruta}/${documento.id}`;
  const nombre = `${nombreDelTipo(documento)} N° ${documento.folio}`;
  const moneda = documento.moneda;
  const lineas = (documento.detalle ?? []).map((linea) => lineaDelDetalle(linea, moneda));
  const vence = documento.fecha_vencimiento ? ` · vence el ${fecha(documento.fecha_vencimiento)}` : '';
  const acciones = [
    xml ? `<a class="boton" href="${escapar(base)}/xml" download="${escapar(documento.id)}.xml">Descargar XML</a>` : '',
    hayPdf ? `<a class="boton boton-primario" href="${escapar(base)}/pdf" download="${escapar(documento.id)}.pdf">Descargar PDF</a>` : '',
  ].filter(Boolean);
  return pagina(config, {
    titulo: nombre,
    actual: ruta,
    conteos,
    cuerpo: `        <nav class="migas" aria-label="Ruta"><a href="${escapar(ruta)}">${escapar(titulo)}</a> <span aria-hidden="true">/</span> ${escapar(nombre)}</nav>
        <header class="encabezado encabezado-fila">
          <div>
            <p class="sobretitulo">${escapar(nombreDelTipo(documento))} · tipo ${escapar(documento.tipo_dte)}</p>
            <h1>Folio ${escapar(documento.folio)}</h1>
            <p class="entrada">Emitido el ${escapar(fecha(documento.fecha_emision))}${escapar(vence)}${documento.estado_sii ? ` · <span class="etiqueta">${escapar(documento.estado_sii)}</span>` : ''}</p>
          </div>
          ${acciones.length ? `<div class="acciones">${acciones.join('')}</div>` : ''}
        </header>
        <div class="partes">
          ${parteDelDocumento('Emisor', documento.emisor)}
          ${parteDelDocumento('Receptor', documento.receptor)}
        </div>${referenciasDelDocumento(documento.referencias)}
        <section class="tarjeta seccion">
          <h2 class="tarjeta-titulo">Detalle</h2>
          <div class="tabla-marco">
            <table class="tabla">
              <thead><tr><th scope="col" class="num">#</th><th scope="col">Código</th><th scope="col">Descripción</th><th scope="col" class="num">Cantidad</th><th scope="col" class="num">Precio unitario</th><th scope="col" class="num">Monto</th></tr></thead>
              <tbody>
              ${lineas.join('\n              ')}
              </tbody>
            </table>
          </div>
          ${totalesDelDocumento(documento.totales, moneda)}
        </section>
        <section class="tarjeta seccion">
          <h2 class="tarjeta-titulo">PDF</h2>
          ${hayPdf ? `<iframe class="pdf" src="${escapar(base)}/pdf" title="${escapar(`PDF de ${nombre}`)}"></iframe>` : '<p class="tenue">El respaldo no trae el PDF de este documento.</p>'}
        </section>
        <section class="tarjeta seccion">
          <h2 class="tarjeta-titulo">XML</h2>
          ${xml ? `<pre class="xml"><code>${escapar(textoDelXml(xml))}</code></pre>` : '<p class="tenue">El respaldo no trae el XML de este documento.</p>'}
        </section>`,
  });
}
