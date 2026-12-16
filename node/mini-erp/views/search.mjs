// La página de /buscar: lo que calza con la consulta, por grupo, con la coincidencia marcada. Es lo que
// ve quien busca sin JavaScript (el formulario del encabezado lleva acá) y el «Ver todos los resultados»
// del diálogo de ui.js, que pide lo mismo como JSON.

import { cuantos, escapar, numero, pagina } from './layout.mjs';

// Adónde lleva la lista entera de cada grupo, para cuando el tope deja ver menos de lo que calzó.
const LISTA_DE = { clientes: '/clientes', proveedores: '/proveedores', productos: '/productos', ventas: '/ventas', compras: '/compras' };

// Un texto con el tramo [inicio, fin) dentro de <mark>. Cada parte se escapa por separado: la marca es lo
// único que no viene del respaldo. Un tramo que no calza con el texto se ignora.
export function conMarca(texto, tramo) {
  const valor = texto === null || texto === undefined ? '' : String(texto);
  if (!Array.isArray(tramo) || tramo.length !== 2) return escapar(valor);
  const [inicio, fin] = tramo;
  if (!Number.isInteger(inicio) || !Number.isInteger(fin) || inicio < 0 || fin > valor.length || inicio >= fin) return escapar(valor);
  return `${escapar(valor.slice(0, inicio))}<mark>${escapar(valor.slice(inicio, fin))}</mark>${escapar(valor.slice(fin))}`;
}

function grupo(g) {
  // Un resultado sin ficha (un código con / o ..) se muestra igual, sin enlace: se encontró, pero no
  // hay página adonde llevarlo.
  const itemsHtml = g.resultados.map((r) => {
    const contenidoHtml = `<span class="busqueda-texto">${conMarca(r.texto, r.coincidencia)}</span>${r.detalle ? `<span class="secundario">${conMarca(r.detalle, r.coincidenciaDetalle)}</span>` : ''}`;
    return r.href ? `<li><a class="busqueda-resultado" href="${escapar(r.href)}">${contenidoHtml}</a></li>` : `<li><span class="busqueda-resultado">${contenidoHtml}</span></li>`;
  });
  const total = Number.isInteger(g.total) ? g.total : g.resultados.length;
  const masHtml =
    total > g.resultados.length
      ? `
            <p class="busqueda-mas tenue">${escapar(`Se ven ${numero(g.resultados.length)} de ${numero(total)}. Escribe algo más preciso, o mira `)}<a href="${escapar(LISTA_DE[g.grupo] ?? '/')}">${escapar(`la lista de ${g.titulo.toLowerCase()}`)}</a>.</p>`
      : '';
  const id = `busqueda-${g.grupo}`;
  return `        <section class="tarjeta busqueda-grupo" aria-labelledby="${escapar(id)}">
          <h2 class="tarjeta-titulo" id="${escapar(id)}">${escapar(g.titulo)} <span class="tenue">${escapar(numero(total))}</span></h2>
          <ul class="busqueda-resultados">
            ${itemsHtml.join('\n            ')}
          </ul>${masHtml}
        </section>`;
}

// Algunas búsquedas que sí encuentran algo, tomadas de los datos: un cliente, un producto, un folio.
function sugerenciasDe(sugerencias) {
  if (!sugerencias.length) return '';
  const enlacesHtml = sugerencias.map((s) => `<li><a href="${escapar(`/buscar?q=${encodeURIComponent(s)}`)}">${escapar(s)}</a></li>`);
  return `
          <p>Por ejemplo:</p>
          <ul class="busqueda-sugerencias">
            ${enlacesHtml.join('\n            ')}
          </ul>`;
}

// resultado: el de queries.buscar ({ q, grupos, total }). sugerencias: textos que encuentran algo.
// hayDatos: si hay una empresa importada (sin ella, no hay dónde buscar).
export function paginaBuscar(config, resultado, { conteos = null, sugerencias = [], hayDatos = true } = {}) {
  const q = resultado.q ?? '';
  const titulo = q ? `Buscar «${q}»` : 'Buscar';
  const formularioHtml = `        <form class="busqueda-formulario" role="search" aria-label="Buscar otra cosa" action="/buscar" method="get">
          <label for="busqueda-q">Busca un cliente, un proveedor, un RUT, un folio o un producto</label>
          <div class="busqueda-campo">
            <input id="busqueda-q" name="q" type="search" value="${escapar(q)}" autocomplete="off" enterkeyhint="search">
            <button class="boton boton-primario" type="submit">Buscar</button>
          </div>
        </form>`;
  let cuerpoHtml;
  if (!hayDatos) {
    cuerpoHtml = `        <section class="tarjeta busqueda-vacia">
          <p>Todavía no hay datos donde buscar.</p>
          <p><a class="boton boton-primario" href="/recorrido">Activa tu facturación electrónica</a></p>
        </section>`;
  } else if (!q) {
    cuerpoHtml = `        <section class="tarjeta busqueda-vacia">
          <p>Escribe parte de un nombre, un RUT con o sin puntos, un folio o el código de un producto.</p>${sugerenciasDe(sugerencias)}
        </section>`;
  } else if (resultado.grupos.length === 0) {
    cuerpoHtml = `        <section class="tarjeta busqueda-vacia">
          <p>${escapar(`No encontramos nada con «${q}».`)}</p>
          <p class="tenue">Prueba con menos letras, con otra palabra del nombre o con el RUT sin dígito verificador.</p>${sugerenciasDe(sugerencias)}
        </section>`;
  } else {
    cuerpoHtml = resultado.grupos.map(grupo).join('\n');
  }
  const entradaHtml = !hayDatos || !q ? '' : `\n          <p class="entrada" role="status">${escapar(resultado.total === 0 ? 'Sin resultados.' : `${cuantos(resultado.total, 'resultado', 'resultados')}.`)}</p>`;
  return pagina(config, {
    titulo,
    actual: null,
    conteos,
    cuerpo: `        <header class="encabezado">
          <h1>${escapar(q ? `Resultados para «${q}»` : 'Buscar')}</h1>${entradaHtml}
        </header>
${formularioHtml}
${cuerpoHtml}`,
  });
}
