// Las fichas: un cliente, un proveedor o un producto, con sus cifras, su actividad y sus documentos.
//
// Los datos llegan ya armados de queries.ficha (app.mjs los pide): esta vista no lee nada. Las listas del
// ERP enlazan cada contraparte y cada producto con hrefDeFicha, así una ficha nueva entra sola al rastreo.

import { cuantos, escapar, fecha, hrefDeDocumento, monto, numero, pagina } from './layout.mjs';
import { barraProporcional } from './charts.mjs';
import { avatar, giroLegible, haceCuanto, iconoDeTipo, nombreLegible, nombreSinCodigo, porcentaje, puntoDeEstado } from './maestros.mjs';

// Cada ficha: su lista, sus palabras y el libro de sus documentos.
export const FICHAS = {
  clientes: { lista: 'Clientes', ruta: '/clientes', singular: 'Cliente', libro: 'ventas', total: 'Total vendido', desde: 'Cliente desde', ultimo: 'Última venta', porMes: 'Ventas por mes', productos: 'Lo que le vendes', promedio: 'Venta promedio', cada: 'Te compra cada', mas: 'Lo que más te compra' },
  proveedores: { lista: 'Proveedores', ruta: '/proveedores', singular: 'Proveedor', libro: 'compras', total: 'Total comprado', desde: 'Proveedor desde', ultimo: 'Última compra', porMes: 'Compras por mes', productos: 'Lo que le compras', promedio: 'Compra promedio', cada: 'Le compras cada', mas: 'Lo que más le compras' },
  productos: { lista: 'Productos', ruta: '/productos', singular: 'Producto' },
};

// Un RUT como lo guarda el respaldo: el número sin puntos y el dígito verificador.
const FORMA_DEL_RUT = /^\d{7,8}-[0-9K]$/;

// La clave de una ficha tal como se busca, o null si no puede ser una: un RUT con su forma (con la k en
// mayúscula), o un código de producto sin barras, sin «..» y sin caracteres de control. Lo que no pasa
// este filtro es un 404 sin consultar nada. app.mjs la usa con lo que llega en la URL; hrefDeFicha, con lo
// que trae el respaldo, para no enlazar a una ficha que el ERP no serviría.
export function claveDeFicha(cual, clave) {
  if (typeof clave !== 'string' || !Object.hasOwn(FICHAS, cual)) return null;
  if (cual === 'productos') {
    if (clave === '' || clave.length > 200 || /[/\\\u0000-\u001f\u007f]/.test(clave) || clave.includes('..')) return null;
    return clave;
  }
  const rut = clave.toUpperCase();
  return FORMA_DEL_RUT.test(rut) ? rut : null;
}

// El enlace a la ficha de un cliente, un proveedor o un producto, o null si esa clave no tiene ficha.
// Sin escapar: se escapa al interpolar, como todo.
export function hrefDeFicha(cual, clave) {
  const valida = claveDeFicha(cual, clave);
  return valida === null ? null : `${FICHAS[cual].ruta}/${encodeURIComponent(valida)}`;
}

// Un nombre con enlace a su ficha, o el nombre solo si no hay ficha. `clase`: la del enlace.
export function enlaceAFicha(cual, clave, texto, clase = '') {
  const href = hrefDeFicha(cual, clave);
  if (href === null) return escapar(texto);
  return `<a${clase ? ` class="${escapar(clase)}"` : ''} href="${escapar(href)}">${escapar(texto)}</a>`;
}

// 22222222-2 → 22.222.222-2, como se lee. Otra cosa sale tal cual.
export function rutConPuntos(rut) {
  const partes = /^(\d+)-([\dkK])$/.exec(typeof rut === 'string' ? rut : '');
  return partes ? `${partes[1].replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${partes[2].toUpperCase()}` : String(rut ?? '');
}

// El botón de copiar: ui.js lo muestra si hay portapapeles y anuncia «Copiado» en la región
// data-anuncio. Sin JavaScript queda oculto (hidden): el valor ya está a la vista para seleccionarlo. Su
// texto es solo texto: ui.js lo cambia por «Copiado» y lo restaura.
export const botonCopiar = (valor, que) => `<button type="button" data-copiar="${escapar(valor)}" hidden>Copiar ${escapar(que)}</button>`;

// La región donde ui.js anuncia «Copiado» para un lector de pantalla.
export const regionDeAnuncios = () => '        <p class="solo-lectores" aria-live="polite" data-anuncio></p>\n';

// ---- Gráficos mínimos -----------------------------------------------------------------------------
// SVG con atributos y sin estilos en línea (la CSP no los deja): el alto de cada barra es un atributo.
// Siempre con texto alternativo; nunca un NaN ni un alto negativo, aunque los datos sean raros.

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const mesCorto = (mes) => {
  const n = Number(String(mes ?? '').slice(5, 7));
  return n >= 1 && n <= 12 ? MESES_CORTOS[n - 1] : String(mes ?? '');
};
const finito = (valor) => (typeof valor === 'number' && Number.isFinite(valor) ? valor : 0);
// Redondeo a dos decimales: los atributos SVG quedan cortos y estables.
const r2 = (valor) => Math.round(valor * 100) / 100;

// Barras por mes: [{ mes: 'AAAA-MM', monto }]. Un monto negativo (más notas de crédito que ventas en el
// mes) dibuja una barra vacía: su valor sigue en el <title> y en la descripción.
export function barrasPorMes(porMes, { titulo, id }) {
  const meses = Array.isArray(porMes) ? porMes : [];
  const ALTO = 120;
  const ANCHO_BARRA = 28;
  const PASO = 40;
  const ancho = Math.max(PASO, meses.length * PASO);
  const maximo = Math.max(0, ...meses.map((m) => finito(m.monto)));
  const descripcion = meses.length === 0
    ? 'Sin meses que mostrar.'
    : meses.map((m) => `${mesCorto(m.mes)} ${String(m.mes ?? '').slice(0, 4)}: ${monto(finito(m.monto))}`).join('; ');
  const barrasHtml = meses.map((m, i) => {
    const valor = finito(m.monto);
    const alto = maximo > 0 && valor > 0 ? Math.max(2, r2((valor / maximo) * ALTO)) : 0;
    return `<g class="ficha-grafico-columna">
              <rect class="ficha-grafico-barra${valor < 0 ? ' ficha-grafico-barra-negativa' : ''}" x="${i * PASO + (PASO - ANCHO_BARRA) / 2}" y="${r2(ALTO - alto)}" width="${ANCHO_BARRA}" height="${escapar(alto)}" rx="3"><title>${escapar(`${mesCorto(m.mes)} ${String(m.mes ?? '').slice(0, 4)}: ${monto(valor)}`)}</title></rect>
              <text class="ficha-grafico-eje" x="${i * PASO + PASO / 2}" y="${ALTO + 16}" text-anchor="middle">${escapar(mesCorto(m.mes))}</text>
            </g>`;
  });
  return `<figure class="ficha-grafico">
            <svg class="ficha-grafico-svg" viewBox="0 0 ${escapar(ancho)} ${ALTO + 22}" role="img" aria-labelledby="${escapar(id)}-titulo ${escapar(id)}-desc" preserveAspectRatio="xMidYMid meet">
              <title id="${escapar(id)}-titulo">${escapar(titulo)}</title>
              <desc id="${escapar(id)}-desc">${escapar(descripcion)}</desc>
              <line class="ficha-grafico-base" x1="0" y1="${ALTO}" x2="${escapar(ancho)}" y2="${ALTO}"></line>
              ${barrasHtml.join('\n              ')}
            </svg>
          </figure>`;
}

// La línea de precios: [{ fecha, precio, documento }], en orden. Con un solo precio, un punto al medio;
// con todos iguales, una línea plana al medio.
export function lineaDePrecios(precios, { titulo, id, moneda = 'CLP' }) {
  const puntos = (Array.isArray(precios) ? precios : []).filter((p) => typeof p?.precio === 'number' && Number.isFinite(p.precio));
  const ANCHO = 560;
  const ALTO = 140;
  const MARGEN = 28;
  const minimo = puntos.length ? Math.min(...puntos.map((p) => p.precio)) : 0;
  const maximo = puntos.length ? Math.max(...puntos.map((p) => p.precio)) : 0;
  const xDe = (i) => (puntos.length <= 1 ? ANCHO / 2 : r2(MARGEN + (i * (ANCHO - 2 * MARGEN)) / (puntos.length - 1)));
  const yDe = (precio) => (maximo === minimo ? ALTO / 2 : r2(ALTO - MARGEN - ((precio - minimo) * (ALTO - 2 * MARGEN)) / (maximo - minimo)));
  const descripcion = puntos.length === 0
    ? 'Sin ventas con precio.'
    : `${cuantos(puntos.length, 'venta', 'ventas')}; mínimo ${monto(minimo, moneda)}, máximo ${monto(maximo, moneda)}. ${puntos.map((p) => `${fecha(p.fecha)}: ${monto(p.precio, moneda)}`).join('; ')}`;
  const trazoHtml = puntos.length > 1 ? `<polyline class="ficha-grafico-linea" points="${puntos.map((p, i) => `${xDe(i)},${yDe(p.precio)}`).join(' ')}"></polyline>` : '';
  const marcasHtml = puntos.map(
    (p, i) => `<circle class="ficha-grafico-punto" cx="${xDe(i)}" cy="${yDe(p.precio)}" r="4"><title>${escapar(`${fecha(p.fecha)}: ${monto(p.precio, moneda)}`)}</title></circle>`,
  );
  return `<figure class="ficha-grafico">
            <svg class="ficha-grafico-svg" viewBox="0 0 ${ANCHO} ${ALTO}" role="img" aria-labelledby="${escapar(id)}-titulo ${escapar(id)}-desc" preserveAspectRatio="xMidYMid meet">
              <title id="${escapar(id)}-titulo">${escapar(titulo)}</title>
              <desc id="${escapar(id)}-desc">${escapar(descripcion)}</desc>
              ${trazoHtml}
              ${marcasHtml.join('\n              ')}
            </svg>
          </figure>`;
}

// ---- Piezas de las fichas ----------------------------------------------------------------------------

// Las cifras de arriba: [[rótulo, valor, nota]]; la nota, opcional, va chica debajo del valor.
function cifrasDeFicha(cifras) {
  return `<dl class="ficha-cifras">
          ${cifras
            .map(([rotulo, valor, nota]) => `<div class="tarjeta ficha-cifra"><dt class="cifra-etiqueta">${escapar(rotulo)}</dt><dd class="cifra">${escapar(valor)}</dd>${nota ? `<dd class="ficha-cifra-nota">${escapar(nota)}</dd>` : ''}</div>`)
            .join('\n          ')}
        </dl>`;
}

// Los primeros de una lista con su barra: lo que más compra un cliente o quién más compra un producto.
// filas: [{ cual, clave, texto, detalle, monto }], ya ordenadas: cada una enlaza a la ficha de `cual` con
// `clave` (sin clave, solo el texto), con el detalle tenue al lado; `ver`: el ancla de la tabla entera.
function losPrimeros(id, titulo, filas, ver, { tope = 5, vacia }) {
  const primeros = filas.slice(0, tope);
  const mayor = primeros.reduce((m, f) => Math.max(m, f.monto), 0);
  return `<section class="tarjeta seccion" aria-labelledby="${escapar(id)}">
            <h2 class="tarjeta-titulo" id="${escapar(id)}">${escapar(titulo)}</h2>
            ${primeros.length
              ? `<ol class="ficha-primeros">
              ${primeros
                .map((f) => `<li><span class="ficha-primeros-nombre">${f.clave ? enlaceAFicha(f.cual, f.clave, f.texto) : escapar(f.texto)}${f.detalle ? ` <span class="tenue mono">${escapar(f.detalle)}</span>` : ''}</span><span class="ficha-primeros-monto">${escapar(monto(f.monto))}</span>${barraProporcional(f.monto, mayor)}</li>`)
                .join('\n              ')}
            </ol>${filas.length > primeros.length ? `\n            <a class="ficha-ver-todo" href="#${escapar(ver)}">Ver los ${escapar(numero(filas.length))}</a>` : ''}`
              : `<p class="tenue">${escapar(vacia)}</p>`}
          </section>`;
}

// La navegación entre páginas de una lista de la ficha. `base`: la ruta de la ficha; `ancla`: la sección.
function paginacion(base, { pagina: actual, paginas }, ancla, que) {
  if (paginas <= 1) return '';
  // La primera página es la ficha misma, sin ?pagina=1: una sola dirección por página.
  const enlace = (n, texto, rel) => `<a class="boton boton-chico" rel="${escapar(rel)}" href="${escapar(`${base}${n > 1 ? `?pagina=${n}` : ''}#${ancla}`)}">${escapar(texto)}</a>`;
  return `<nav class="paginacion" aria-label="${escapar(`Páginas de ${que}`)}">
            ${actual > 1 ? enlace(actual - 1, 'Anterior', 'prev') : ''}
            <span>Página ${escapar(numero(actual))} de ${escapar(numero(paginas))}</span>
            ${actual < paginas ? enlace(actual + 1, 'Siguiente', 'next') : ''}
          </nav>`;
}

// Contado, crédito o sin costo (forma_pago del DTE), con el vencimiento si hay. Nunca «pagado»: el
// respaldo no lo sabe.
function condicion(d) {
  // Una nota de crédito no tiene forma de pago propia: dice qué documento corrige.
  if (d.tipo_dte === 61 || d.tipo_dte === 112) {
    const folios = (Array.isArray(d.referencias) ? d.referencias : []).map((r) => r?.folio).filter((f) => (typeof f === 'string' && f.trim() !== '') || Number.isFinite(f));
    if (folios.length > 0) return `Corrige ${folios.length === 1 ? 'el' : 'los'} N° ${folios.join(', ')}`;
  }
  const forma = d.forma_pago === 1 ? 'Contado' : d.forma_pago === 2 ? 'Crédito' : d.forma_pago === 3 ? 'Sin costo' : '';
  const vence = d.fecha_vencimiento ? `vence el ${fecha(d.fecha_vencimiento)}` : '';
  return [forma, vence].filter(Boolean).join(' · ') || '—';
}

const nombreCorto = (d) => `${d.tipo_dte_nombre || `Documento tipo ${d.tipo_dte}`} N° ${d.folio ?? '—'}`;

// Una tabla de la ficha, con su caja de desplazamiento. En un teléfono la caja se corre de lado, y una caja
// que se desplaza tiene que poder recibir el foco: sin enlaces adentro (un proveedor cuyas líneas no traen
// código), con el teclado no se podría leer lo que queda fuera. `rotulo` la nombra para el lector de pantalla.
// Con `pagina`, la tabla de los documentos: no se desplaza adentro sino con la página, como una lista
// (tiene sus páginas de 50); una caja con su propia barra dentro de la página atrapaba la rueda del mouse.
function tablaDeFicha(columnas, filasHtml, vacia, rotulo, { pagina: conLaPagina = false } = {}) {
  if (filasHtml.length === 0) return `<p class="tenue">${escapar(vacia)}</p>`;
  return `<div class="tabla-caja${conLaPagina ? ' tabla-caja-lista' : ''}" tabindex="0" role="region" aria-label="${escapar(rotulo)}">
            <table class="tabla">
              <thead><tr>${columnas.map(([titulo, numerica]) => `<th scope="col"${numerica ? ' class="num"' : ''}>${escapar(titulo)}</th>`).join('')}</tr></thead>
              <tbody>
                ${filasHtml.join('\n                ')}
              </tbody>
            </table>
          </div>`;
}

// ---- Ficha de un cliente o un proveedor ---------------------------------------------------------------

// Los otros contactos o correos del maestro, en una línea. El respaldo los trae como objetos, del más
// reciente al más antiguo ({ nombre, ultimo_documento } y { email, ultimo_documento }); un texto suelto
// también se acepta. Lo que no es ninguna de las dos cosas se omite.
function otrosDe(lista, campo) {
  if (!Array.isArray(lista)) return '';
  return lista
    .map((v) => (typeof v === 'string' ? v : typeof v?.[campo] === 'string' ? v[campo] : ''))
    .filter((v) => v.trim() !== '')
    .join(' · ');
}

// cual: clientes o proveedores. ficha: la de queries.ficha. opciones: { conteos } para el menú.
export function paginaFichaContraparte(config, cual, ficha, { conteos = null } = {}) {
  const { lista, ruta, singular, libro, total, desde, ultimo, porMes, productos: rotuloProductos, promedio, cada, mas } = FICHAS[cual];
  const c = ficha.contraparte;
  const nombre = nombreLegible(c.razon_social) || rutConPuntos(c.rut);
  const actividad = ficha.actividad ?? {};
  const giro = giroLegible(c.giro);
  const base = hrefDeFicha(cual, c.rut);
  const docs = ficha.documentos;
  const lugar = [c.comuna, c.ciudad !== c.comuna ? c.ciudad : null].filter(Boolean).join(', ');
  // Cuántos documentos quedan fuera, no cuánto suman: fuera es un monto, y puede ser cero o negativo
  // aunque haya documentos fuera (una factura de exportación y su nota de crédito).
  const fueraHtml = ficha.cifras.documentosFuera > 0
    ? `<p class="tenue ficha-nota">${escapar(cuantos(ficha.cifras.documentosFuera, 'documento no entra', 'documentos no entran'))} en el total: están en otra moneda o no son ${libro === 'ventas' ? 'una venta' : 'una compra'} (como una guía de despacho).</p>`
    : '';

  const contacto = [
    ['Contacto', c.contacto],
    ['Correo', c.email],
    ['Teléfono', c.telefono],
    ['Dirección', [c.direccion, c.comuna, c.ciudad !== c.comuna ? c.ciudad : null].filter(Boolean).join(', ')],
    ['Otros contactos', otrosDe(c.otros_contactos, 'nombre')],
    ['Otros correos', otrosDe(c.otros_emails, 'email')],
  ].filter(([, valor]) => typeof valor === 'string' && valor !== '');

  const filasDocsHtml = docs.filas.map(
    (d) => `<tr class="fila-enlace">
                  <td><a class="estirar" href="${escapar(hrefDeDocumento(`/${libro}`, d.id))}">${escapar(nombreCorto(d))}</a>${d.enSuma ? '' : '<span class="secundario">No entra en el total</span>'}</td>
                  <td class="sin-corte">${escapar(fecha(d.fecha_emision))}</td>
                  <td>${escapar(condicion(d))}</td>
                  <td class="num">${escapar(monto(d.totalConSigno, d.moneda))}</td>
                </tr>`,
  );
  const filasProductosHtml = ficha.productos.map(
    (p) => `<tr>
                  <td>${p.codigo ? enlaceAFicha('productos', p.codigo, nombreSinCodigo(p.nombre ?? p.codigo, p.codigo)) : escapar(p.nombre ?? '—')}</td>
                  <td class="mono">${escapar(p.codigo ?? '—')}</td>
                  <td class="num">${escapar(numero(p.cantidad))}</td>
                  <td class="num">${escapar(monto(p.monto))}</td>
                </tr>`,
  );

  return pagina(config, {
    titulo: `${singular} ${nombre}, ${rutConPuntos(c.rut)}${docs.pagina > 1 ? ` · página ${numero(docs.pagina)}` : ''}`,
    actual: ruta,
    conteos,
    migas: [{ texto: lista, href: ruta }, { texto: nombre }],
    cuerpo: `${regionDeAnuncios()}        <header class="encabezado encabezado-fila ficha-encabezado">
          <div class="ficha-identidad">
            ${avatar(nombre, c.rut, { grande: true })}
            <div>
              <p class="sobretitulo">${escapar(`${singular} · ${rutConPuntos(c.rut)}`)}</p>
              <h1>${escapar(nombre)}</h1>
              <ul class="ficha-etiquetas" aria-label="Datos de ${escapar(singular.toLowerCase())}">
                ${[actividad.estado ? `<li>${puntoDeEstado(cual, actividad.estado)}</li>` : '', giro ? `<li class="etiqueta">${escapar(giro)}</li>` : '', lugar ? `<li class="etiqueta">${escapar(lugar)}</li>` : ''].filter(Boolean).join('\n                ')}
              </ul>
            </div>
          </div>
          <div class="acciones">${botonCopiar(c.rut, 'RUT')}</div>
        </header>
        ${cifrasDeFicha([
          [total, monto(ficha.cifras.monto), actividad.participacion > 0 ? `${porcentaje(actividad.participacion)} del total` : null],
          ['Documentos', numero(ficha.cifras.documentos)],
          [promedio, typeof actividad.ticket === 'number' ? monto(actividad.ticket) : '—'],
          [cada, typeof actividad.frecuencia === 'number' ? cuantos(actividad.frecuencia, 'día', 'días') : '—', typeof actividad.frecuencia === 'number' ? 'en promedio' : 'Con menos de dos días con documentos no hay promedio'],
          [desde, fecha(ficha.cifras.primero)],
          [ultimo, fecha(ficha.cifras.ultimo), haceCuanto(actividad.dias)],
        ])}
        ${fueraHtml}
        <div class="ficha-rejilla">
          <section class="tarjeta seccion" aria-labelledby="ficha-por-mes">
            <h2 class="tarjeta-titulo" id="ficha-por-mes">${escapar(porMes)}</h2>
            <p class="tenue">De ${escapar(mesLargo(ficha.periodo?.desde))} a ${escapar(mesLargo(ficha.periodo?.hasta))}, neto de notas de crédito y solo en pesos.</p>
            ${barrasPorMes(ficha.porMes, { titulo: `${porMes} de ${nombre}`, id: 'grafico-por-mes' })}
          </section>
          ${losPrimeros(
            'ficha-lo-mas',
            mas,
            ficha.productos.filter((p) => p.monto > 0).map((p) => ({ cual: 'productos', clave: p.codigo, texto: nombreSinCodigo(p.nombre ?? p.codigo ?? '—', p.codigo), detalle: p.codigo, monto: p.monto })),
            'productos',
            { vacia: 'Sus documentos no traen líneas.' },
          )}
        </div>
        <section class="tarjeta seccion ficha-contacto" aria-labelledby="ficha-contacto">
          <h2 class="tarjeta-titulo" id="ficha-contacto">Contacto</h2>
          ${contacto.length
            ? `<dl class="datos datos-en-fila">
            ${contacto.map(([clave, valor]) => `<div><dt>${escapar(clave)}</dt><dd>${escapar(valor)}</dd></div>`).join('\n            ')}
          </dl>`
            : '<p class="tenue">Sin datos de contacto.</p>'}
        </section>
        <section class="tarjeta seccion" id="documentos" aria-labelledby="ficha-documentos">
          <h2 class="tarjeta-titulo" id="ficha-documentos">Documentos <span class="tenue">${escapar(numero(docs.total))}</span></h2>
          ${tablaDeFicha([['Documento'], ['Fecha'], ['Condición'], ['Total', true]], filasDocsHtml, 'No hay documentos.', 'Documentos', { pagina: true })}
          ${paginacion(base, docs, 'documentos', 'documentos')}
        </section>
        <section class="tarjeta seccion" id="productos" aria-labelledby="ficha-productos">
          <h2 class="tarjeta-titulo" id="ficha-productos">${escapar(rotuloProductos)} <span class="tenue">${escapar(numero(ficha.productos.length))}</span></h2>
          ${libro === 'compras' ? '<p class="tenue">Las líneas de compra no traen código: se agrupan por el nombre que puso el proveedor.</p>' : ''}
          ${tablaDeFicha([['Producto'], ['Código'], ['Cantidad', true], ['Monto neto', true]], filasProductosHtml, 'Sus documentos no traen líneas.', rotuloProductos)}
        </section>`,
  });
}

const NOMBRES_DE_MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function mesLargo(mes) {
  const n = Number(String(mes ?? '').slice(5, 7));
  return n >= 1 && n <= 12 ? `${NOMBRES_DE_MES[n - 1]} de ${String(mes).slice(0, 4)}` : '—';
}

// ---- Ficha de un producto -------------------------------------------------------------------------------

export function paginaFichaProducto(config, ficha, { conteos = null } = {}) {
  const p = ficha.producto;
  const moneda = Array.isArray(p.monedas) && typeof p.monedas[0] === 'string' ? p.monedas[0] : 'CLP';
  const nombre = nombreSinCodigo(p.nombre || p.codigo, p.codigo);
  const base = hrefDeFicha('productos', p.codigo);
  const movs = ficha.movimientos;
  const tipo = p.tipo === 'servicio' ? 'Servicio' : p.tipo === 'producto' ? 'Producto' : p.tipo;
  const sobre = [p.codigo, tipo, p.unidad ? `se vende por ${p.unidad}` : null, p.exento === true ? 'exento de IVA' : p.exento === false ? 'afecto a IVA' : null];
  const vendido = `${numero(ficha.cifras.cantidad)}${p.unidad ? ` ${p.unidad}` : ''}`;
  // El rango habitual de sus ventas en pesos (queries: sin los precios atípicos); sin ventas en pesos con
  // precio, el mínimo y el máximo del catálogo.
  const rango = ficha.rango ?? null;
  const minMax = rango
    ? `${monto(rango.minimo)} · ${monto(rango.maximo)}`
    : typeof p.precio?.minimo === 'number' && typeof p.precio?.maximo === 'number'
      ? `${monto(p.precio.minimo, moneda)} · ${monto(p.precio.maximo, moneda)}`
      : '—';

  const alias = ficha.alias ?? [];
  const otrosNombresHtml = alias.length
    ? `<section class="tarjeta seccion" aria-labelledby="ficha-alias">
            <h2 class="tarjeta-titulo" id="ficha-alias">También aparece como</h2>
            <ul class="ficha-alias">
              ${alias.map((a) => `<li>${escapar(a)}</li>`).join('\n              ')}
            </ul>
          </section>`
    : '';

  const filasMovsHtml = movs.filas.map(
    (m) => `<tr class="fila-enlace">
                  <td><a class="estirar" href="${escapar(hrefDeDocumento(`/${m.libro}`, m.id))}">${escapar(nombreCorto(m))}</a><span class="secundario">${escapar(fecha(m.fecha_emision))}</span>${m.enSuma ? '' : '<span class="secundario">No entra en el total</span>'}</td>
                  <td>${m.contraparte?.rut ? enlaceAFicha('clientes', m.contraparte.rut, nombreLegible(m.contraparte.razon_social) ?? m.contraparte.rut) : escapar(m.contraparte?.razon_social ?? '—')}</td>
                  <td class="num">${escapar(numero(m.signo * m.cantidad))}</td>
                  <td class="num">${escapar(monto(m.precio, m.moneda ?? moneda))}</td>
                </tr>`,
  );
  const filasClientesHtml = (ficha.clientes ?? []).map(
    (c) => `<tr>
                  <td>${enlaceAFicha('clientes', c.rut, nombreLegible(c.razon_social) ?? c.rut)}</td>
                  <td class="num">${escapar(numero(c.cantidad))}</td>
                  <td class="num">${escapar(monto(c.monto))}</td>
                </tr>`,
  );
  const precios = ficha.precios ?? [];
  const habituales = precios.filter((x) => !x.atipico);
  const atipicos = precios.filter((x) => x.atipico);
  const atipicosHtml = atipicos.length
    ? `<p class="ficha-atipicos">${escapar(cuantos(atipicos.length, 'venta con un precio fuera de lo habitual, que el gráfico no muestra', 'ventas con un precio fuera de lo habitual, que el gráfico no muestra'))}: ${atipicos
        .map((x) => `<a href="${escapar(`/ventas/${x.documento}`)}">${escapar(`${fecha(x.fecha)} · folio ${x.folio ?? '—'}`)}</a> <span class="mono">${escapar(monto(x.precio))}</span>`)
        .join(', ')}.</p>`
    : '';

  return pagina(config, {
    titulo: `Producto ${nombre}, ${p.codigo}${movs.pagina > 1 ? ` · página ${numero(movs.pagina)}` : ''}`,
    actual: '/productos',
    conteos,
    migas: [{ texto: 'Productos', href: '/productos' }, { texto: nombre }],
    cuerpo: `${regionDeAnuncios()}        <header class="encabezado encabezado-fila ficha-encabezado">
          <div class="ficha-identidad">
            ${iconoDeTipo(p.tipo, { grande: true })}
            <div>
              <p class="sobretitulo">${escapar(sobre.filter(Boolean).join(' · '))}</p>
              <h1>${escapar(nombre)}</h1>
            </div>
          </div>
          <div class="acciones">${botonCopiar(p.codigo, 'código')}</div>
        </header>
        ${cifrasDeFicha([
          ['Precio último', monto(p.precio?.ultimo, moneda), precios.some((x) => x.atipico && x.precio === p.precio?.ultimo) ? 'Fuera de lo habitual' : null],
          [rango?.atipicos ? 'Precio habitual' : 'Mínimo · máximo', minMax, rango?.atipicos ? `Sin contar ${cuantos(rango.atipicos, 'precio atípico', 'precios atípicos')}` : null],
          ['Vendido', vendido],
          ['Monto neto', monto(ficha.cifras.monto), ficha.peso?.participacion > 0 ? `${porcentaje(ficha.peso.participacion)} de lo vendido` : null],
          ['Clientes', numero(ficha.peso?.clientes ?? (ficha.clientes ?? []).length)],
        ])}
        <div class="ficha-rejilla">
          <section class="tarjeta seccion" aria-labelledby="ficha-precios">
            <h2 class="tarjeta-titulo" id="ficha-precios">Precio en cada venta</h2>
            ${habituales.length
              ? `${lineaDePrecios(habituales, { titulo: `Precio de ${nombre} en cada venta`, id: 'grafico-precios', moneda: 'CLP' })}
            ${atipicosHtml}
            <a class="ficha-ver-todo" href="#movimientos">Ver cada venta</a>`
              : '<p class="tenue">No hay ventas en pesos con su precio.</p>'}
          </section>
          <div class="ficha-columna">
          ${losPrimeros(
            'ficha-mejores',
            'Quién más lo compra',
            (ficha.clientes ?? []).filter((c) => c.monto > 0).map((c) => ({ cual: 'clientes', clave: c.rut, texto: nombreLegible(c.razon_social) ?? c.rut, monto: c.monto })),
            'clientes',
            { vacia: 'Ningún cliente lo compró en pesos.' },
          )}
          ${otrosNombresHtml}
          </div>
        </div>
        <section class="tarjeta seccion" id="clientes" aria-labelledby="ficha-clientes">
          <h2 class="tarjeta-titulo" id="ficha-clientes">Quién lo compra <span class="tenue">${escapar(numero(filasClientesHtml.length))}</span></h2>
          ${tablaDeFicha([['Cliente'], ['Cantidad', true], ['Monto neto', true]], filasClientesHtml, 'Ningún cliente lo compró en pesos.', 'Quién lo compra')}
        </section>
        <section class="tarjeta seccion" id="movimientos" aria-labelledby="ficha-movimientos">
          <h2 class="tarjeta-titulo" id="ficha-movimientos">Movimientos <span class="tenue">${escapar(numero(movs.total))}</span></h2>
          ${tablaDeFicha([['Documento'], ['Cliente'], ['Cantidad', true], ['Precio', true]], filasMovsHtml, 'No aparece en ninguna venta.', 'Movimientos', { pagina: true })}
          ${paginacion(base, movs, 'movimientos', 'movimientos')}
        </section>`,
  });
}
