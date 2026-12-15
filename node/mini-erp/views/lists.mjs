// Las listas: productos, clientes, proveedores, ventas, compras y guías de despacho. Cada una es una página de
// queries.listar: 50 filas, con sus filtros, su orden y la suma de lo filtrado en el pie.
//
// Filtros, orden y páginas son enlaces GET, no JavaScript: funcionan sin él, se pueden compartir y
// la tecla Atrás hace lo esperado. Cada enlace lleva solo los parámetros que no valen lo de omisión, en
// un orden fijo: la misma lista tiene una sola dirección. El tipo de documento va como fichas; la
// contraparte y el mes, que pueden ser cientos, en un desplegable.

import { cuantos, escapar, fecha, hrefDeDocumento, monto, numero, pagina } from './layout.mjs';
import { barraProporcional, miniSerie } from './charts.mjs';
import { avatar, giroLegible, haceCuanto, nombreLegible, porcentaje, puntoDeEstado } from './maestros.mjs';
import { hrefDeFicha } from './records.mjs';

export const LIBROS = {
  ventas: { titulo: 'Ventas', ruta: '/ventas', contraparte: 'receptor', rotulo: 'Cliente', verbo: 'emitidos', vacia: 'Todavía no hay ventas.', fichas: '/clientes' },
  compras: { titulo: 'Compras', ruta: '/compras', contraparte: 'emisor', rotulo: 'Proveedor', verbo: 'recibidos', vacia: 'Todavía no hay compras.', fichas: '/proveedores' },
  // Las guías de despacho, emitidas y recibidas: el detalle de cada una sigue en su libro (d.libro).
  guias: { titulo: 'Guías de despacho', ruta: '/guias', rotulo: 'Cliente o proveedor', verbo: 'emitidas y recibidas', vacia: 'Todavía no hay guías de despacho.' },
};

export const nombreDelTipo = (d) => d.tipo_dte_nombre || `Documento tipo ${d.tipo_dte}`;

// Una guía de despacho (tipo 52): la misma regla que analytics.esGuia, que las vistas no importan.
export const esGuia = (d) => d?.tipo_dte === 52;

// Las notas de crédito: su total se muestra negativo, como resta en las sumas.
const NOTAS_DE_CREDITO = [61, 112];
const signoDe = (d) => (NOTAS_DE_CREDITO.includes(d.tipo_dte) ? -1 : 1);

// El orden de los parámetros en una dirección: los filtros primero, después el orden y la página.
const PARAMETROS = ['tipo', 'estado', 'lado', 'contraparte', 'mes', 'orden', 'sentido', 'pagina'];

// Las columnas de cada tipo de lista. `orden` es el campo de queries.mjs por el que ordena (sin él, la
// columna no ordena) y `sentido`, el de omisión de ese campo, el mismo que en queries.mjs. La columna con
// `omision` es el orden de omisión de la lista. `asc` y `desc` dicen ese orden en palabras.
const COLUMNAS = {
  documentos: [
    { titulo: 'Tipo', orden: 'tipo', sentido: 'asc', asc: 'por tipo, de menor a mayor', desc: 'por tipo, de mayor a menor' },
    { titulo: 'Folio', numerica: true, orden: 'folio', sentido: 'desc', asc: 'por folio, de menor a mayor', desc: 'por folio, de mayor a menor' },
    { titulo: 'Fecha', orden: 'fecha', sentido: 'desc', omision: true, asc: 'del más antiguo al más nuevo', desc: 'del más nuevo al más antiguo' },
    { titulo: null, orden: 'contraparte', sentido: 'asc', asc: 'por nombre, de la A a la Z', desc: 'por nombre, de la Z a la A' },
    { titulo: 'Total', numerica: true, orden: 'total', sentido: 'desc', asc: 'por total, de menor a mayor', desc: 'por total, de mayor a menor' },
  ],
  // El RUT va bajo el nombre y la participación con el monto: cuatro columnas que se leen de un vistazo.
  contrapartes: [
    { titulo: 'Razón social', orden: 'razon_social', sentido: 'asc', omision: true, asc: 'por nombre, de la A a la Z', desc: 'por nombre, de la Z a la A' },
    { titulo: 'Último documento', orden: 'ultimo', sentido: 'desc', asc: 'por el último documento, del más antiguo al más nuevo', desc: 'por el último documento, del más nuevo al más antiguo' },
    { titulo: 'Documentos', numerica: true, orden: 'documentos', sentido: 'desc', asc: 'por documentos, de menos a más', desc: 'por documentos, de más a menos' },
    { titulo: 'Monto total', numerica: true, orden: 'monto', sentido: 'desc', asc: 'por monto, de menor a mayor', desc: 'por monto, de mayor a menor' },
  ],
  productos: [
    { titulo: 'Producto', orden: 'nombre', sentido: 'asc', omision: true, asc: 'por nombre, de la A a la Z', desc: 'por nombre, de la Z a la A' },
    { titulo: 'Últimos 12 meses', clase: 'celda-serie' },
    { titulo: 'Precio último', numerica: true, orden: 'precio', sentido: 'desc', asc: 'por precio, de menor a mayor', desc: 'por precio, de mayor a menor' },
    { titulo: 'Vendido neto', numerica: true, orden: 'monto', sentido: 'desc', asc: 'por lo vendido, de menos a más', desc: 'por lo vendido, de más a menos' },
  ],
};

// La dirección de una lista con estos parámetros: en orden fijo y sin los vacíos.
export function direccion(ruta, valores = {}) {
  const params = new URLSearchParams();
  for (const clave of PARAMETROS) {
    const valor = valores[clave];
    if (valor !== undefined && valor !== null && valor !== '') params.set(clave, String(valor));
  }
  const consulta = params.toString();
  return consulta ? `${ruta}?${consulta}` : ruta;
}

// Orden y sentido como parámetros, sin los que valen lo de omisión: el campo de omisión de la lista no se
// escribe, ni el sentido de omisión de ese campo.
function parametrosDelOrden(columnas, campo, sentido) {
  const columna = columnas.find((c) => c.orden === campo);
  if (!columna) return {};
  const omision = columnas.find((c) => c.omision);
  return { orden: campo === omision.orden ? null : campo, sentido: sentido === columna.sentido ? null : sentido };
}

const conOrdenDeOmision = (columnas, lista) => {
  const omision = columnas.find((c) => c.omision);
  return lista.orden.campo === omision.orden && lista.orden.sentido === omision.sentido;
};

// Lo que define la lista que se está viendo: sus filtros y su orden. La página no: al cambiar un filtro
// o el orden se vuelve a la primera.
function estadoDe(lista, columnas) {
  return { ...lista.filtros.activos, ...parametrosDelOrden(columnas, lista.orden.campo, lista.orden.sentido) };
}

// El encabezado de una columna: si ordena, un enlace. La que ordena lleva aria-sort y su enlace da vuelta
// el sentido; las otras ordenan por su sentido de omisión.
function encabezado(ruta, columnas, columna, lista, estado) {
  const clases = [columna.numerica ? 'num' : null, columna.clase ?? null].filter(Boolean);
  const claseHtml = clases.length ? ` class="${escapar(clases.join(' '))}"` : '';
  if (!columna.orden) return `<th scope="col"${claseHtml}>${escapar(columna.titulo)}</th>`;
  const activa = lista.orden.campo === columna.orden;
  const sentido = activa ? (lista.orden.sentido === 'asc' ? 'desc' : 'asc') : columna.sentido;
  const href = direccion(ruta, { ...estado, ...parametrosDelOrden(columnas, columna.orden, sentido) });
  const ariaHtml = activa ? ` aria-sort="${lista.orden.sentido === 'asc' ? 'ascending' : 'descending'}"` : '';
  const flechaHtml = activa ? `<span class="orden-flecha" aria-hidden="true">${lista.orden.sentido === 'asc' ? '↑' : '↓'}</span>` : '';
  return `<th scope="col"${claseHtml}${ariaHtml}><a class="orden" href="${escapar(href)}">${escapar(columna.titulo)}${flechaHtml}<span class="solo-lectores">: ordenar ${escapar(columna[sentido])}</span></a></th>`;
}

// En palabras, cómo está ordenada la lista.
function ordenEnPalabras(columnas, lista) {
  const columna = columnas.find((c) => c.orden === lista.orden.campo);
  return columna ? columna[lista.orden.sentido] : '';
}

// El <title>: qué filtros, qué orden (si no es el de omisión) y qué página. Cada dirección es una página
// distinta, y el historial del navegador y el lector de pantalla las distinguen. Una contraparte va con su
// RUT: dos clientes pueden llamarse igual.
function tituloConEstado(titulo, columnas, lista) {
  const partes = [titulo];
  const { activos, opciones } = lista.filtros;
  for (const [nombre, valor] of Object.entries(activos)) {
    const texto = (opciones[nombre] ?? []).find((x) => x.valor === valor)?.texto ?? valor;
    partes.push(nombre === 'contraparte' && texto !== valor ? `${texto} (${valor})` : texto);
  }
  if (!conOrdenDeOmision(columnas, lista)) partes.push(ordenEnPalabras(columnas, lista));
  if (lista.paginas > 1) partes.push(`página ${lista.pagina} de ${lista.paginas}`);
  return partes.join(' · ');
}

// Un enlace de filtro, con su conteo. El elegido lleva aria-current.
function opcionDeFiltro(href, texto, n, elegida, unidad) {
  const lectoresHtml = unidad ? `<span class="solo-lectores"> ${escapar(n === 1 ? unidad[0] : unidad[1])}</span>` : '';
  return `<li><a class="filtro-opcion" href="${escapar(href)}"${elegida ? ' aria-current="true"' : ''}><span class="filtro-texto">${escapar(texto)}</span><span class="filtro-cuenta"><span class="solo-lectores">, </span>${escapar(numero(n))}${lectoresHtml}</span></a></li>`;
}

// Una fila de fichas: «Todos» y cada opción con su conteo, como enlaces. Para un filtro de pocas
// opciones (el tipo de documento), que se ven todas sin ocupar alto.
function fichasDeFiltro(ruta, nombre, titulo, opciones, lista, estado, unidad) {
  const activo = lista.filtros.activos[nombre] ?? null;
  const enlace = (o) => opcionDeFiltro(direccion(ruta, { ...estado, [nombre]: o.valor }), o.texto ?? o.valor, o.cuantos, o.valor === activo, unidad);
  const todos = { valor: null, texto: 'Todos', cuantos: opciones.reduce((suma, o) => suma + o.cuantos, 0) };
  const id = `filtro-${nombre}`;
  return `<section class="filtro filtro-fichas" aria-labelledby="${escapar(id)}">
              <h2 class="filtro-titulo" id="${escapar(id)}">${escapar(titulo)}</h2>
              <ul class="filtro-opciones">
                ${[todos, ...opciones].map(enlace).join('\n                ')}
              </ul>
            </section>`;
}

// Un filtro de muchas opciones (la contraparte, el mes) como desplegable: un <details> con todas las
// opciones como enlaces, con su conteo. Cerrado ocupa una línea aunque haya cientos y muestra lo elegido;
// abierto, la lista se desplaza en su panel. Sin JavaScript funciona igual (son enlaces); ui.js le suma un
// campo para buscar adentro y lo cierra con Esc o al hacer clic afuera. No es un <select>: el de WebKit
// arma su interior con estilos en línea, y la CSP del ERP los bloquea.
function desplegableDeFiltro(ruta, nombre, titulo, opciones, lista, estado, unidad) {
  const activo = lista.filtros.activos[nombre] ?? null;
  const enlace = (o) => opcionDeFiltro(direccion(ruta, { ...estado, [nombre]: o.valor }), o.texto ?? o.valor, o.cuantos, o.valor === activo, unidad);
  const todos = { valor: null, texto: 'Todos', cuantos: opciones.reduce((suma, o) => suma + o.cuantos, 0) };
  const elegida = opciones.find((o) => o.valor === activo) ?? todos;
  const id = `filtro-${nombre}`;
  return `<section class="filtro filtro-desplegable" aria-labelledby="${escapar(id)}">
              <h2 class="filtro-titulo" id="${escapar(id)}">${escapar(titulo)}</h2>
              <details class="desplegable" data-desplegable>
                <summary class="desplegable-boton"><span class="desplegable-valor" title="${escapar(elegida.texto ?? elegida.valor)}">${escapar(elegida.texto ?? elegida.valor)}</span><span class="filtro-cuenta"><span class="solo-lectores">, </span>${escapar(numero(elegida.cuantos))}<span class="solo-lectores"> ${escapar(elegida.cuantos === 1 ? unidad[0] : unidad[1])}</span></span></summary>
                <div class="desplegable-panel">
                  <ul class="filtro-opciones">
                    ${[todos, ...opciones].map(enlace).join('\n                    ')}
                  </ul>
                </div>
              </details>
            </section>`;
}

// «Quitar filtros»: la misma lista, con el mismo orden y sin filtros. Solo si hay alguno.
function quitarFiltros(ruta, columnas, lista) {
  if (Object.keys(lista.filtros.activos).length === 0) return '';
  const href = direccion(ruta, parametrosDelOrden(columnas, lista.orden.campo, lista.orden.sentido));
  return `<a class="boton boton-chico filtro-quitar" href="${escapar(href)}">Quitar filtros</a>`;
}

// La navegación entre páginas: qué tramo se ve, y Anterior y Siguiente. Con una sola página, nada.
function paginacion(ruta, lista, estado, unidad) {
  if (lista.paginas <= 1) return '';
  const desde = (lista.pagina - 1) * lista.porPagina + 1;
  const hasta = desde + lista.filas.length - 1;
  const ir = (n) => direccion(ruta, { ...estado, pagina: n === 1 ? null : n });
  const boton = (n, texto, rel) =>
    n >= 1 && n <= lista.paginas
      ? `<a class="boton boton-chico" href="${escapar(ir(n))}" rel="${escapar(rel)}">${escapar(texto)}</a>`
      : `<span class="boton boton-chico" aria-disabled="true">${escapar(texto)}</span>`;
  return `
          <nav class="paginacion" aria-label="Páginas">
            <p>${escapar(`${numero(desde)}–${numero(hasta)} de ${numero(lista.total)} ${unidad} · página ${numero(lista.pagina)} de ${numero(lista.paginas)}`)}</p>
            <div class="paginacion-botones">${boton(lista.pagina - 1, 'Anterior', 'prev')}${boton(lista.pagina + 1, 'Siguiente', 'next')}</div>
          </nav>`;
}

// Lo que no entra en el monto del pie, una frase por motivo: «2 documentos en USD no entran en el
// total». Cada documento cuenta en un solo motivo.
function fueraDelTotal(pie) {
  const verbo = (n) => (n === 1 ? 'entra' : 'entran');
  return [
    ...(pie.otrasMonedas ?? []).map((m) => `${cuantos(m.documentos, 'documento', 'documentos')} en ${m.moneda} no ${verbo(m.documentos)} en el total: se suman solo pesos.`),
    ...(pie.fueraDeSuma ?? []).map((t) => `${cuantos(t.documentos, 'documento', 'documentos')} de tipo «${t.nombre ?? `Documento tipo ${t.tipo}`}» no ${verbo(t.documentos)} en el total.`),
  ]
    .map(escapar)
    .join(' ');
}

const notaDelPie = (pie, columnas) => {
  const notaHtml = fueraDelTotal(pie);
  return notaHtml ? `\n              <tr><td colspan="${escapar(columnas)}" class="pie-nota">${notaHtml}</td></tr>` : '';
};

// La caja de la tabla con su pie, o el estado vacío.
// `documentos`: es la tabla de ventas o compras, que en un teléfono va como tarjetas (app.css).
// `maestros`: es la de clientes, proveedores o productos, que en un teléfono deja fuera una columna.
function tablaDeLista({ ruta, columnas, lista, estado, filasHtml, pieHtml, vacia, documentos = false, maestros = false }) {
  if (lista.total === 0) return `        <p class="tarjeta tabla-vacia">${escapar(vacia)}</p>`;
  return `        <div class="tarjeta tabla-caja tabla-caja-lista">
          <table class="tabla tabla-lista${documentos ? ' tabla-documentos' : ''}${maestros ? ' tabla-maestros' : ''}">
            <thead><tr>${columnas.map((c) => encabezado(ruta, columnas, c, lista, estado)).join('')}</tr></thead>
            <tbody>
              ${filasHtml.join('\n              ')}
            </tbody>
            <tfoot>
              ${pieHtml}
            </tfoot>
          </table>
        </div>`;
}

// El título, en qué está la lista y «Exportar CSV»: la misma lista, con los mismos filtros y el mismo
// orden, entera.
function encabezadoDeLaLista(titulo, entrada, ruta, estado) {
  return `        <header class="encabezado encabezado-fila">
          <div>
            <h1>${escapar(titulo)}</h1>
            <p class="entrada">${escapar(entrada)}</p>
          </div>
          <div class="acciones"><a class="boton" href="${escapar(direccion(`${ruta}.csv`, estado))}" download>Exportar CSV</a></div>
        </header>`;
}

// La fila de una lista: con enlace, la fila entera lo es; sin él, una fila común.
const fila = (href) => (href === null ? '<tr>' : '<tr class="fila-enlace">');

// --- Ventas y compras -------------------------------------------------------------------------------

// Ventas o compras. `lista`: la de queries.listar(libro, …). conteos: los del menú.
export function paginaDocumentos(config, libro, lista, { conteos = null } = {}) {
  const { titulo, ruta, rotulo, verbo, vacia } = LIBROS[libro];
  const guias = libro === 'guias';
  // En las guías, la primera columna dice si se emitió o se recibió: todas son del mismo tipo.
  // Y su orden por fecha se dice en femenino: «de la más nueva a la más antigua».
  const columnas = COLUMNAS.documentos.map((c) => {
    if (c.orden === 'contraparte') return { ...c, titulo: rotulo };
    if (guias && c.orden === 'tipo') return { titulo: 'Guía' };
    if (guias && c.orden === 'fecha') return { ...c, asc: 'de la más antigua a la más nueva', desc: 'de la más nueva a la más antigua' };
    return c;
  });
  const estado = estadoDe(lista, columnas);
  const filtrada = Object.keys(lista.filtros.activos).length > 0;
  const unidad = ['documento', 'documentos'];

  const filasHtml = lista.filas.map((d) => {
    const parte = d.contraparte ?? {};
    const nombre = parte.razon_social ?? parte.rut ?? '—';
    // La ficha, con la misma dirección que sirve app.mjs (hrefDeFicha); un RUT sin su forma no tiene.
    const delLibro = guias ? d.libro : libro;
    const ficha = hrefDeFicha(delLibro === 'ventas' ? 'clientes' : 'proveedores', parte.rut);
    const contraparteHtml = ficha !== null
      ? `<a class="nombre-largo" href="${escapar(ficha)}" title="${escapar(nombre)}">${escapar(nombre)}</a><span class="secundario mono">${escapar(parte.rut)}</span>`
      : `<span class="nombre-largo" title="${escapar(nombre)}">${escapar(nombre)}</span>${typeof parte.rut === 'string' && parte.rut !== '' ? `<span class="secundario mono">${escapar(parte.rut)}</span>` : ''}`;
    const total = typeof d.total === 'number' ? signoDe(d) * d.total : null;
    const fueraHtml = d.enSuma || guias ? '' : '<span class="secundario">No entra en el total</span>';
    const tipoHtml = guias
      ? `<span class="nombre-tipo">${d.lado === 'emitidas' ? 'Emitida' : 'Recibida'}</span>`
      : `<span class="codigo-tipo">${escapar(d.tipo_dte)}</span> <span class="nombre-tipo">${escapar(nombreDelTipo(d))}</span>`;
    return `<tr class="fila-enlace">
                <td>${tipoHtml}</td>
                <td class="num"><a class="estirar" href="${escapar(hrefDeDocumento(LIBROS[delLibro]?.ruta ?? ruta, d.id))}">${escapar(d.folio)}</a></td>
                <td class="sin-corte">${escapar(fecha(d.fecha_emision))}</td>
                <td>${contraparteHtml}</td>
                <td class="num${total < 0 ? ' monto-negativo' : ''}">${escapar(monto(total, d.moneda ?? 'CLP'))}${fueraHtml}</td>
              </tr>`;
  });
  // Las guías no suman: trasladan mercadería, no la venden ni la compran. Su pie solo dice cuántas son.
  const pieHtml = guias
    ? `<tr>
                <td colspan="5">${escapar(`${cuantos(lista.pie.documentos ?? lista.total, 'guía', 'guías')}. No son venta ni compra: no se suman.`)}</td>
              </tr>`
    : `<tr>
                <td colspan="4">${escapar(`Total de lo filtrado (${cuantos(lista.pie.documentos ?? lista.total, 'documento', 'documentos')}, notas de crédito restadas)`)}</td>
                <td class="num">${escapar(monto(lista.pie.monto))}</td>
              </tr>${notaDelPie(lista.pie, 5)}`;

  const o = lista.filtros.opciones;
  const filtrosHtml =
    lista.total === 0 && !filtrada
      ? ''
      : `
          <aside class="filtros filtros-arriba" aria-label="Filtros">
            ${guias ? fichasDeFiltro(ruta, 'lado', 'Guías', o.lado ?? [], lista, estado, ['guía', 'guías']) : fichasDeFiltro(ruta, 'tipo', 'Tipo de documento', o.tipo ?? [], lista, estado, unidad)}
            <div class="filtros-fila">
            ${desplegableDeFiltro(ruta, 'contraparte', rotulo, o.contraparte ?? [], lista, estado, unidad)}
            ${desplegableDeFiltro(ruta, 'mes', 'Mes', o.mes ?? [], lista, estado, unidad)}
            ${quitarFiltros(ruta, columnas, lista)}
            </div>
          </aside>`;
  const resumen = `${guias ? cuantos(lista.total, 'guía de despacho', `guías de despacho ${verbo}`) : cuantos(lista.total, `documento ${verbo.slice(0, -1)}`, `documentos ${verbo}`)}${filtrada ? ' con estos filtros' : ''}, ${ordenEnPalabras(columnas, lista)}.`;
  return pagina(config, {
    titulo: tituloConEstado(titulo, columnas, lista),
    actual: ruta,
    conteos,
    cuerpo: `${encabezadoDeLaLista(titulo, resumen, ruta, estado)}
        <div class="lista-con-filtros">${filtrosHtml}
          <section class="lista-cuerpo" aria-label="${escapar(titulo)}">
${tablaDeLista({ ruta, columnas, lista, estado, filasHtml, pieHtml, vacia: filtrada ? 'Ningún documento con estos filtros.' : vacia, documentos: true })}${paginacion(ruta, lista, estado, 'documentos')}
          </section>
        </div>`,
  });
}

// --- Clientes y proveedores -------------------------------------------------------------------------

const CONTRAPARTES = {
  clientes: { titulo: 'Clientes', ruta: '/clientes', singular: 'cliente', plural: 'clientes', vacia: 'Todavía no hay clientes.' },
  proveedores: { titulo: 'Proveedores', ruta: '/proveedores', singular: 'proveedor', plural: 'proveedores', vacia: 'Todavía no hay proveedores.' },
};

// Clientes o proveedores. El monto resta las notas de crédito y suma solo documentos en pesos.
export function paginaContrapartes(config, cual, lista, { conteos = null } = {}) {
  const { titulo, ruta, singular, plural, vacia } = CONTRAPARTES[cual];
  const columnas = COLUMNAS.contrapartes;
  const estado = estadoDe(lista, columnas);
  const filasHtml = lista.filas.map((c) => {
    const ficha = hrefDeFicha(cual, c.rut);
    const nombre = nombreLegible(c.razon_social ?? c.rut);
    const nombreHtml = escapar(nombre);
    const giro = giroLegible(c.giro);
    const hace = haceCuanto(c.dias);
    return `${fila(ficha)}
                <td>
                  <div class="maestro-celda">
                    ${avatar(nombre, c.rut)}
                    <div class="maestro-texto">
                      ${ficha === null ? `<span class="maestro-nombre">${nombreHtml}</span>` : `<a class="estirar" href="${escapar(ficha)}">${nombreHtml}</a>`}
                      <span class="secundario"><span class="mono">${escapar(c.rut)}</span>${giro ? `<span class="maestro-giro"> · ${escapar(giro)}</span>` : ''}</span>
                    </div>
                  </div>
                </td>
                <td class="sin-corte">${puntoDeEstado(cual, c.estado)}<span class="secundario">${hace ? `<time datetime="${escapar(c.ultimo)}" title="${escapar(fecha(c.ultimo))}">${escapar(hace)}</time>` : '—'}</span></td>
                <td class="num">${escapar(numero(c.documentos))}</td>
                <td class="num">
                  <span class="${c.monto < 0 ? 'monto-negativo' : ''}">${escapar(monto(c.monto))}</span>
                  <span class="participacion">${barraProporcional(c.participacion, lista.resumen?.mayor)}<span class="participacion-texto">${escapar(porcentaje(c.participacion))}<span class="solo-lectores"> del total</span></span></span>
                </td>
              </tr>`;
  });
  const pieHtml = `<tr>
                <td colspan="2">Total${Object.keys(lista.filtros.activos).length ? ' de lo filtrado' : ''}, con las notas de crédito restadas</td>
                <td class="num">${escapar(numero(lista.pie.documentos))}</td>
                <td class="num">${escapar(monto(lista.pie.monto))}</td>
              </tr>${notaDelPie(lista.pie, 4)}`;
  const activo = lista.filtros.activos.estado ?? null;
  const resumen = `${cuantos(lista.total, singular, plural)}${activo ? ' con este filtro' : ''}, ${ordenEnPalabras(columnas, lista)}. Activo: con un documento en los últimos 90 días; en riesgo: entre 91 y 365.`;
  return pagina(config, {
    titulo: tituloConEstado(titulo, columnas, lista),
    actual: ruta,
    conteos,
    cuerpo: `${encabezadoDeLaLista(titulo, resumen, ruta, estado)}
${resumenDeContrapartes(cual, lista.resumen)}${filtroDeLista(ruta, 'estado', 'Estado', lista, estado, columnas)}
        <section class="lista-cuerpo" aria-label="${escapar(titulo)}">
${tablaDeLista({ ruta, columnas, lista, estado, filasHtml, pieHtml, vacia: activo ? `Ningún ${singular} con este filtro.` : vacia, maestros: true })}${paginacion(ruta, lista, estado, plural)}
        </section>`,
  });
}

// Las cifras de arriba de una lista de maestros: cada una con su número grande y lo que significa.
function cifrasDeMaestros(tarjetas, etiqueta) {
  return `        <ul class="maestro-cifras" aria-label="${escapar(etiqueta)}">
          ${tarjetas
            .map(
              (t) => `<li class="tarjeta maestro-cifra${t.clase ? ` maestro-cifra-${escapar(t.clase)}` : ''}">
            <span class="tarjeta-titulo">${escapar(t.titulo)}</span>
            <span class="cifra">${escapar(t.valor)}</span>
            <span class="cifra-etiqueta">${escapar(t.regla)}</span>
          </li>`,
            )
            .join('\n          ')}
        </ul>
`;
}

// Clientes o proveedores en cuatro cifras, siempre sobre todos: activos, nuevos, concentración y en riesgo.
function resumenDeContrapartes(cual, r) {
  if (!r || r.total === 0) return '';
  const quienes = cual === 'clientes' ? 'clientes' : 'proveedores';
  const verbo = cual === 'clientes' ? 'ventas' : 'compras';
  return cifrasDeMaestros(
    [
      { titulo: 'Activos', valor: `${numero(r.activos)} de ${numero(r.total)}`, regla: 'Con un documento en los últimos 90 días.', clase: 'activo' },
      { titulo: 'Nuevos', valor: numero(r.nuevos), regla: 'Su primer documento es de los últimos 12 meses.' },
      { titulo: `Los 5 primeros`, valor: porcentaje(r.top5), regla: `De las ${verbo}: cuánto depende de pocos ${quienes}.` },
      { titulo: 'En riesgo', valor: numero(r.enRiesgo), regla: 'Sin documentos hace entre 91 y 365 días.', clase: 'en_riesgo' },
    ],
    `Resumen de ${quienes}`,
  );
}

// Un filtro de pocas opciones como fila de fichas arriba de la tabla: «Todos» y cada opción con su conteo.
// Sin más de una opción no hay nada que filtrar.
function filtroDeLista(ruta, nombre, etiqueta, lista, estado) {
  const opciones = lista.filtros.opciones[nombre] ?? [];
  const activo = lista.filtros.activos[nombre] ?? null;
  if (opciones.length < 2 && !activo) return '';
  const todos = { valor: null, texto: 'Todos', cuantos: opciones.reduce((s, o) => s + o.cuantos, 0) };
  return `
        <nav class="filtro-fila" aria-label="${escapar(etiqueta)}">
          <ul class="filtro-opciones">
            ${[todos, ...opciones]
              .map((o) => opcionDeFiltro(direccion(ruta, { ...estado, [nombre]: o.valor }), o.texto, o.cuantos, o.valor === activo, null))
              .join('\n            ')}
          </ul>
        </nav>`;
}

// --- Productos --------------------------------------------------------------------------------------

const TIPO_DE_PRODUCTO = { servicio: 'Servicio', producto: 'Producto' };

// El nombre de un producto sin el código que algunos catálogos le agregan al final: «Pellet (0040)» con
// código 0040 es «Pellet»; el código va al lado.
export function nombreSinCodigo(nombre, codigo) {
  if (typeof nombre !== 'string' || typeof codigo !== 'string' || codigo === '') return nombre;
  const cola = ` (${codigo})`;
  return nombre.endsWith(cola) && nombre.length > cola.length ? nombre.slice(0, -cola.length) : nombre;
}

// El ícono del tipo: una caja para un producto, una llave para un servicio. Decorativo.
function iconoDeTipo(tipo) {
  const servicio = tipo === 'servicio';
  const trazoHtml = servicio
    ? '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L4 16.8V20h3.2l5.3-5.3a4 4 0 0 0 5.2-5.4l-2.5 2.5-2.3-.7-.7-2.3z"></path>'
    : '<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"></path><path d="M3 7.5 12 12l9-4.5M12 12v9"></path>';
  return `<span class="tipo-icono tipo-icono-${servicio ? 'servicio' : 'producto'}" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${trazoHtml}</svg></span>`;
}

// Productos: el catálogo del respaldo. Los alias son los otros nombres con que aparece el mismo
// producto en los documentos. Lo vendido es neto de notas de crédito, solo en pesos.
export function paginaProductos(config, lista, { conteos = null } = {}) {
  const ruta = '/productos';
  const columnas = COLUMNAS.productos;
  const estado = estadoDe(lista, columnas);
  const filasHtml = lista.filas.map((p) => {
    const nombre = nombreSinCodigo(p.nombre || p.codigo, p.codigo);
    const alias = [...new Set((Array.isArray(p.alias) ? p.alias : []).filter((a) => a !== p.nombre && a !== nombre))];
    // Un código con / o .. no tiene ficha (claveDeFicha): la fila queda sin enlace.
    const ficha = hrefDeFicha('productos', p.codigo);
    const enlaceHtml = ficha === null ? `<span class="maestro-nombre">${escapar(nombre)}</span>` : `<a class="estirar" href="${escapar(ficha)}">${escapar(nombre)}</a>`;
    const tipo = TIPO_DE_PRODUCTO[p.tipo] ?? p.tipo ?? null;
    // Los otros nombres, plegados: con muchos, la fila no crece. El primero se ve.
    const aliasHtml =
      alias.length === 0
        ? ''
        : alias.length === 1
          ? `<span class="secundario">También: ${escapar(alias[0])}</span>`
          : `<details class="alias"><summary>También ${escapar(numero(alias.length))} nombres más</summary><ul>${alias.map((a) => `<li>${escapar(a)}</li>`).join('')}</ul></details>`;
    return `${fila(ficha)}
                <td>
                  <div class="maestro-celda">
                    ${iconoDeTipo(p.tipo)}
                    <div class="maestro-texto">
                      ${enlaceHtml}
                      <span class="secundario"><span class="mono">${escapar(p.codigo)}</span>${tipo ? ` · ${escapar(tipo)}` : ''}</span>
                      ${aliasHtml}
                    </div>
                  </div>
                </td>
                <td class="celda-serie">${miniSerie(p.serie)}</td>
                <td class="num">${escapar(monto(p.precio?.ultimo, p.monedas?.[0]))}</td>
                <td class="num">
                  <span class="${p.monto < 0 ? 'monto-negativo' : ''}">${escapar(monto(p.monto))}</span>
                  <span class="participacion">${barraProporcional(p.participacion, lista.resumen?.mayor)}<span class="participacion-texto">${escapar(porcentaje(p.participacion))}<span class="solo-lectores"> de lo vendido</span></span></span>
                </td>
              </tr>`;
  });
  const pieHtml = `<tr>
                <td colspan="3">Total vendido de lo filtrado, con las notas de crédito restadas</td>
                <td class="num">${escapar(monto(lista.pie.monto))}</td>
              </tr>`;
  const activo = lista.filtros.activos.tipo ?? null;
  const resumen = `${cuantos(lista.total, 'producto o servicio', 'productos y servicios')}${activo ? ' con este filtro' : ''}, ${ordenEnPalabras(columnas, lista)}. El gráfico de cada uno: lo vendido mes a mes en los últimos 12 meses con datos.`;
  const r = lista.resumen;
  const cifrasHtml =
    r && r.total > 0
      ? cifrasDeMaestros(
          [
            { titulo: 'En el catálogo', valor: numero(r.total), regla: 'Productos y servicios que aparecen en las ventas.' },
            { titulo: 'Vendidos en 12 meses', valor: numero(r.vendidos), regla: 'Con al menos una venta en el período.', clase: 'activo' },
            { titulo: 'Los 5 primeros', valor: porcentaje(r.top5), regla: 'De lo vendido: cuánto depende de pocos productos.' },
            { titulo: 'Sin ventas en 12 meses', valor: numero(r.sinVentas), regla: 'Siguen en el catálogo, pero no se vendieron en el período.', clase: 'en_riesgo' },
          ],
          'Resumen de productos',
        )
      : '';
  return pagina(config, {
    titulo: tituloConEstado('Productos', columnas, lista),
    actual: ruta,
    conteos,
    cuerpo: `${encabezadoDeLaLista('Productos', resumen, ruta, estado)}
${cifrasHtml}${filtroDeLista(ruta, 'tipo', 'Tipo', lista, estado)}
        <section class="lista-cuerpo" aria-label="Productos">
${tablaDeLista({ ruta, columnas, lista, estado, filasHtml, pieHtml, vacia: activo ? 'Ningún producto con este filtro.' : 'Todavía no hay productos.', maestros: true })}${paginacion(ruta, lista, estado, 'productos')}
        </section>`,
  });
}

// --- CSV --------------------------------------------------------------------------------------------

// Las columnas del CSV de cada lista, para csv.mjs. Fechas AAAA-MM-DD y montos como números, para que una
// planilla los ordene y los sume; el total de una nota de crédito va negativo, como en la lista.
const COLUMNAS_CSV = {
  documentos: (libro) => [
    { titulo: 'Tipo', valor: 'tipo_dte' },
    { titulo: 'Nombre del tipo', valor: nombreDelTipo },
    { titulo: 'Folio', valor: 'folio' },
    { titulo: 'Fecha de emisión', valor: 'fecha_emision' },
    ...(libro === 'guias' ? [{ titulo: 'Emitida o recibida', valor: (d) => (d.lado === 'emitidas' ? 'Emitida' : 'Recibida') }] : []),
    { titulo: libro === 'guias' ? 'RUT del cliente o proveedor' : `RUT del ${LIBROS[libro].rotulo.toLowerCase()}`, valor: (d) => d.contraparte?.rut },
    { titulo: LIBROS[libro].rotulo, valor: (d) => d.contraparte?.razon_social },
    { titulo: 'Moneda', valor: (d) => d.moneda ?? 'CLP' },
    { titulo: 'Neto', valor: (d) => d.totales?.neto },
    { titulo: 'Exento', valor: (d) => d.totales?.exento },
    { titulo: 'IVA', valor: (d) => d.totales?.iva },
    { titulo: 'Total', valor: (d) => (typeof d.total === 'number' ? signoDe(d) * d.total : null) },
    { titulo: 'Entra en el total', valor: 'enSuma' },
  ],
  contrapartes: () => [
    { titulo: 'RUT', valor: 'rut' },
    { titulo: 'Razón social', valor: 'razon_social' },
    { titulo: 'Giro', valor: 'giro' },
    { titulo: 'Primer documento', valor: 'primero' },
    { titulo: 'Último documento', valor: 'ultimo' },
    { titulo: 'Documentos', valor: 'documentos' },
    { titulo: 'Monto en pesos, notas de crédito restadas', valor: 'monto' },
  ],
  productos: () => [
    { titulo: 'Código', valor: 'codigo' },
    { titulo: 'Nombre', valor: 'nombre' },
    { titulo: 'Tipo', valor: 'tipo' },
    { titulo: 'Precio último', valor: (p) => p.precio?.ultimo },
    { titulo: 'Moneda del precio', valor: (p) => p.monedas?.[0] },
    { titulo: 'Cantidad vendida', valor: 'cantidad' },
    { titulo: 'Vendido en pesos, notas de crédito restadas', valor: 'monto' },
    { titulo: 'También se llama', valor: (p) => (Array.isArray(p.alias) ? p.alias.filter((a) => a !== p.nombre).join(' · ') : '') },
  ],
};

// Las columnas del CSV de un libro: ventas, compras, clientes, proveedores o productos.
export function columnasCsv(libro) {
  if (Object.hasOwn(LIBROS, libro)) return COLUMNAS_CSV.documentos(libro);
  if (Object.hasOwn(CONTRAPARTES, libro)) return COLUMNAS_CSV.contrapartes();
  return COLUMNAS_CSV.productos();
}
