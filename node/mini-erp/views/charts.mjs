// Los gráficos del Mini ERP, en SVG armado en el servidor: sin librería, sin JavaScript y sin estilos en
// línea. Lo que depende de un dato (el alto o el ancho de una barra) va como atributo del SVG, que la
// política de seguridad (CSP) sí deja; el color y el movimiento los pone app.css por clase.
//
// Cada gráfico se lee sin verlo: el <svg> lleva role="img" y una descripción con todos los valores, y
// cada barra su <title> (el globo al pasar el puntero). Ningún dato decide un número del SVG sin pasar
// por `aSvg`: un valor que no es número, infinito o enorme no deja un NaN ni un alto negativo.
//
// Es parte de la interfaz del ejemplo, no de la integración: no hace falta copiarlo para integrar.

import { escapar } from './layout.mjs';

// Un número para un atributo del SVG: finito, con un decimal como mucho. Lo que no es un número finito
// queda en 0.
const aSvg = (valor) => (Number.isFinite(valor) ? Math.round(valor * 10) / 10 : 0);
// Un valor de los datos: lo que no es un número finito cuenta 0, para dibujar. La descripción dice el dato.
const valorDe = (valor) => (typeof valor === 'number' && Number.isFinite(valor) ? valor : 0);

// Los valores llevados a [-1, 1] dividiendo por el mayor en valor absoluto. Así la escala nunca suma ni
// resta dos números enormes (que daría Infinity) y con todos en cero no se divide por cero.
function normalizados(valores) {
  const mayor = valores.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return mayor === 0 ? valores.map(() => 0) : valores.map((v) => v / mayor);
}

// Barras verticales, una por punto: las ventas de cada mes.
//
//   barras:      [{ etiqueta: 'may', titulo: 'mayo de 2026', valor: 537559 }]  etiqueta va bajo la barra
//   descripcion: lo que dice el gráfico, para el lector de pantalla («Ventas por mes»)
//   formato:     un valor a texto («$537.559»); por omisión, String
//
// Con valores negativos (un mes con más notas de crédito que ventas), la barra baja de la línea del cero.
// Sin barras, o con todas en cero, el gráfico queda con su línea del cero y lo dice en la descripción.
export function graficoDeBarras(barras, { descripcion, formato = String, clase = '' } = {}) {
  const lista = Array.isArray(barras) ? barras : [];
  const ANCHO = 480;
  const ALTO = 200;
  const ARRIBA = 12;
  const ABAJO = 28;
  const util = ALTO - ARRIBA - ABAJO;

  const valores = lista.map((b) => valorDe(b?.valor));
  const escala = normalizados(valores);
  const maximo = Math.max(0, ...escala);
  const minimo = Math.min(0, ...escala);
  const rango = maximo - minimo;
  // La línea del cero: abajo si todo es positivo, más arriba si hay negativos.
  const cero = ARRIBA + (rango === 0 ? util : (maximo / rango) * util);
  const porPixel = rango === 0 ? 0 : util / rango;

  const paso = lista.length > 0 ? ANCHO / lista.length : ANCHO;
  // Un 60 % del paso, hasta 44; con muchas barras, al menos 2 o el paso entero, sin salirse del lienzo.
  const ancho = Math.min(44, Math.max(paso * 0.6, Math.min(2, paso)));
  const rectasHtml = lista.map((b, i) => {
    const alto = Math.abs(escala[i]) * porPixel;
    const y = escala[i] >= 0 ? cero - alto : cero;
    const x = i * paso + (paso - ancho) / 2;
    const texto = `${b?.titulo ?? b?.etiqueta ?? ''}: ${formato(b?.valor)}`;
    return `<g class="grafico-barra${escala[i] < 0 ? ' grafico-barra-negativa' : ''}"><title>${escapar(texto)}</title><rect x="${aSvg(x)}" y="${aSvg(y)}" width="${aSvg(ancho)}" height="${aSvg(alto)}" rx="3"></rect></g>`;
  });
  const etiquetasHtml = lista.map((b, i) => `<text x="${aSvg(i * paso + paso / 2)}" y="${ALTO - 8}">${escapar(b?.etiqueta ?? '')}</text>`);

  const detalle = lista.length === 0 ? 'sin datos' : lista.map((b) => `${b?.titulo ?? b?.etiqueta ?? ''} ${formato(b?.valor)}`).join(', ');
  const alternativo = `${descripcion ?? 'Gráfico de barras'}: ${detalle}.`;
  return `<svg class="grafico${clase ? ` ${escapar(clase)}` : ''}" viewBox="0 0 ${ANCHO} ${ALTO}" role="img" aria-label="${escapar(alternativo)}">
            <line class="grafico-cero" x1="0" y1="${aSvg(cero)}" x2="${ANCHO}" y2="${aSvg(cero)}"></line>
            <g class="grafico-barras">${rectasHtml.join('')}</g>
            <g class="grafico-etiquetas" aria-hidden="true">${etiquetasHtml.join('')}</g>
          </svg>`;
}

// Una barra horizontal que dice cuánto es un valor respecto del mayor de la lista: la de cada uno de los
// mejores clientes. Es decorativa (aria-hidden): el valor está escrito al lado, en el texto.
// Un valor negativo, cero o que no es número da una barra vacía; uno mayor que el máximo, una llena.
export function barraProporcional(valor, maximo) {
  const v = valorDe(valor);
  const m = valorDe(maximo);
  const fraccion = m > 0 && v > 0 ? Math.min(1, v / m) : 0;
  return `<svg class="proporcion" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true" focusable="false"><rect class="proporcion-fondo" x="0" y="0" width="100" height="8" rx="4"></rect><rect class="proporcion-valor" x="0" y="0" width="${aSvg(fraccion * 100)}" height="8" rx="4"></rect></svg>`;
}

// Un mini gráfico de área de una serie (lo vendido de un producto mes a mes), sin ejes: dice la forma, no
// los números. Decorativo (aria-hidden): quien lo necesita tiene la cifra al lado y la ficha. Con valores
// negativos el piso es el cero; con todos en cero o sin serie, una línea plana.
export function miniSerie(valores) {
  const lista = (Array.isArray(valores) ? valores : []).map((v) => Math.max(0, valorDe(v)));
  const ANCHO = 100;
  const ALTO = 24;
  const escala = normalizados(lista);
  const paso = lista.length > 1 ? ANCHO / (lista.length - 1) : ANCHO;
  const puntosHtml = (lista.length > 1 ? escala : [escala[0] ?? 0, escala[0] ?? 0]).map((v, i) => `${aSvg(i * paso)},${aSvg(ALTO - 2 - v * (ALTO - 4))}`);
  const vacia = escala.every((v) => v === 0);
  return `<svg class="mini-serie${vacia ? ' mini-serie-vacia' : ''}" viewBox="0 0 ${ANCHO} ${ALTO}" preserveAspectRatio="none" aria-hidden="true" focusable="false"><polygon class="mini-serie-area" points="0,${ALTO} ${puntosHtml.join(' ')} ${ANCHO},${ALTO}"></polygon><polyline class="mini-serie-linea" points="${puntosHtml.join(' ')}"></polyline></svg>`;
}
