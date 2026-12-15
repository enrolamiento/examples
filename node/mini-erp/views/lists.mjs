// Las listas: productos, clientes, proveedores, ventas y compras.

import { cuantos, encabezadoDeLista, escapar, fecha, monto, numero, pagina, tabla } from './layout.mjs';
import { enlaceAFicha, hrefDeFicha } from './records.mjs';

// La fila de una lista, con la fila entera como enlace a su ficha (M2) si la tiene.
const fila = (href) => (href === null ? '<tr>' : '<tr class="fila-enlace">');

// Productos: el catálogo normalizado del respaldo. Los alias son los otros nombres con que aparece
// el mismo producto en los documentos.
export function paginaProductos(config, datos, { conteos = null } = {}) {
  const filas = datos.items.map((p) => {
    const alias = (p.alias ?? []).filter((a) => a !== p.nombre);
    const href = hrefDeFicha('productos', p.codigo);
    return `${fila(href)}
                <td class="mono">${escapar(p.codigo)}</td>
                <td>${enlaceAFicha('productos', p.codigo, p.nombre, 'estirar')}${alias.length ? `<span class="secundario">También: ${escapar(alias.join(' · '))}</span>` : ''}</td>
                <td><span class="etiqueta">${escapar(p.tipo === 'servicio' ? 'Servicio' : p.tipo === 'producto' ? 'Producto' : p.tipo)}</span></td>
                <td class="num">${escapar(monto(p.precio?.ultimo, p.monedas?.[0]))}</td>
              </tr>`;
  });
  return pagina(config, {
    titulo: 'Productos',
    actual: '/productos',
    conteos,
    cuerpo: `${encabezadoDeLista('Productos', `${cuantos(datos.items.length, 'producto o servicio', 'productos y servicios')} de ${datos.empresa?.razon_social ?? 'la empresa'}.`)}
${tabla(
  [{ titulo: 'Código' }, { titulo: 'Nombre' }, { titulo: 'Tipo' }, { titulo: 'Precio último', numerica: true }],
  filas,
  'El respaldo no trae productos.',
)}`,
  });
}

const CONTRAPARTES = {
  clientes: { titulo: 'Clientes', ruta: '/clientes', singular: 'cliente', plural: 'clientes', vacia: 'El respaldo no trae clientes.' },
  proveedores: { titulo: 'Proveedores', ruta: '/proveedores', singular: 'proveedor', plural: 'proveedores', vacia: 'El respaldo no trae proveedores.' },
};

// Clientes o proveedores. El monto total ya resta las notas de crédito.
export function paginaContrapartes(config, cual, datos, { conteos = null } = {}) {
  const { titulo, ruta, singular, plural, vacia } = CONTRAPARTES[cual];
  const filas = datos.items.map(
    (c) => `${fila(hrefDeFicha(cual, c.rut))}
                <td class="mono sin-corte">${escapar(c.rut)}</td>
                <td>${enlaceAFicha(cual, c.rut, c.razon_social, 'estirar')}${c.giro ? `<span class="secundario">${escapar(c.giro)}</span>` : ''}</td>
                <td class="num">${escapar(numero(c.cantidad_documentos))}</td>
                <td class="num">${escapar(monto(c.monto_total))}</td>
              </tr>`,
  );
  return pagina(config, {
    titulo,
    actual: ruta,
    conteos,
    cuerpo: `${encabezadoDeLista(titulo, `${cuantos(datos.items.length, singular, plural)}, con los documentos de cada uno y su monto neto de notas de crédito.`)}
${tabla(
  [{ titulo: 'RUT' }, { titulo: 'Razón social' }, { titulo: 'Documentos', numerica: true }, { titulo: 'Monto total', numerica: true }],
  filas,
  vacia,
)}`,
  });
}

export const LIBROS = {
  ventas: { titulo: 'Ventas', ruta: '/ventas', contraparte: 'receptor', rotulo: 'Cliente', verbo: 'emitidos', vacia: 'El respaldo no trae ventas.' },
  compras: { titulo: 'Compras', ruta: '/compras', contraparte: 'emisor', rotulo: 'Proveedor', verbo: 'recibidos', vacia: 'El respaldo no trae compras.' },
};

// Lo más nuevo primero. Copia la lista: la del almacén se comparte entre pedidos.
const masNuevoPrimero = (items) =>
  [...items].sort((a, b) => String(b.fecha_emision ?? '').localeCompare(String(a.fecha_emision ?? '')) || (b.folio ?? 0) - (a.folio ?? 0));

export const nombreDelTipo = (d) => d.tipo_dte_nombre || `Documento tipo ${d.tipo_dte}`;

// Ventas o compras: una fila por documento, con el folio como acceso al detalle.
export function paginaDocumentos(config, libro, datos, { conteos = null } = {}) {
  const { titulo, ruta, contraparte, rotulo, verbo, vacia } = LIBROS[libro];
  const filas = masNuevoPrimero(datos.items).map((d) => {
    const parte = d[contraparte] ?? {};
    return `<tr>
                <td><span class="codigo-tipo">${escapar(d.tipo_dte)}</span> ${escapar(nombreDelTipo(d))}</td>
                <td class="num"><a href="${escapar(ruta)}/${escapar(d.id)}">${escapar(d.folio)}</a></td>
                <td class="sin-corte">${escapar(fecha(d.fecha_emision))}</td>
                <td>${enlaceAFicha(contraparte === 'receptor' ? 'clientes' : 'proveedores', parte.rut, parte.razon_social)}<span class="secundario mono">${escapar(parte.rut)}</span></td>
                <td class="num">${escapar(monto(d.totales?.total, d.moneda))}</td>
              </tr>`;
  });
  return pagina(config, {
    titulo,
    actual: ruta,
    conteos,
    cuerpo: `${encabezadoDeLista(titulo, `${cuantos(datos.items.length, `documento ${verbo.slice(0, -1)}`, `documentos ${verbo}`)}, del más nuevo al más antiguo.`)}
${tabla(
  [{ titulo: 'Tipo' }, { titulo: 'Folio', numerica: true }, { titulo: 'Fecha' }, { titulo: rotulo }, { titulo: 'Total', numerica: true }],
  filas,
  vacia,
)}`,
  });
}
