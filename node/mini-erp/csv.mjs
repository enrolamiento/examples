// Una lista a CSV para abrir con doble clic en un Excel en español: con BOM (si no, Excel lee el UTF-8
// como Latin-1 y «Ñandú» sale roto), punto y coma entre columnas (la coma es el separador decimal) y
// CRLF entre filas. Puro: arma texto, no sabe de HTTP ni del almacén.
//
// Un dato del respaldo puede ser una fórmula: «=HYPERLINK(…)» en la razón social de un proveedor se
// ejecutaría al abrir el archivo. Toda celda de texto que empieza con =, +, -, @, tabulación o retorno
// sale con un apóstrofo delante, que Excel muestra como texto y no evalúa.

export const BOM = '﻿';
export const SEPARADOR = ';';
export const FIN_DE_FILA = '\r\n';
// Cuántas filas se arman por parte al escribir de a poco: bastantes para no partir en pedazos
// chiquitos, pocas para no armar en memoria la lista entera.
export const FILAS_POR_PARTE = 500;

const PELIGROSOS = new Set(['=', '+', '-', '@', '\t', '\r']);
const NECESITA_COMILLAS = [SEPARADOR, '"', '\n', '\r'];

// Un valor a una celda. Los números van con coma decimal (como los lee Excel en español) y nunca se
// neutralizan: un -500 es un número, no una fórmula. Lo vacío o lo que no es un número finito, vacío.
export function celda(valor) {
  if (valor === null || valor === undefined) return '';
  if (typeof valor === 'number') return Number.isFinite(valor) ? String(valor).replace('.', ',') : '';
  if (typeof valor === 'bigint') return String(valor);
  let texto = typeof valor === 'boolean' ? (valor ? 'sí' : 'no') : String(valor);
  if (texto.length > 0 && PELIGROSOS.has(texto[0])) texto = `'${texto}`;
  return NECESITA_COMILLAS.some((c) => texto.includes(c)) ? `"${texto.replaceAll('"', '""')}"` : texto;
}

// columnas: [{ titulo, valor }], donde valor es el nombre de un campo o una función (fila) → valor.
const valorDe = (columna, fila) => (typeof columna.valor === 'function' ? columna.valor(fila) : fila?.[columna.valor]);
const renglon = (celdas) => `${celdas.map(celda).join(SEPARADOR)}${FIN_DE_FILA}`;

// El CSV por partes: primero el BOM con los títulos, después las filas de a FILAS_POR_PARTE. `filas`
// puede ser cualquier iterable, también un generador: así una lista de 20.000 documentos se escribe
// sin armar todo el texto en memoria.
export function* partesCsv(filas, columnas, { filasPorParte = FILAS_POR_PARTE } = {}) {
  yield `${BOM}${renglon(columnas.map((c) => c.titulo))}`;
  let parte = '';
  let enLaParte = 0;
  for (const fila of filas) {
    parte += renglon(columnas.map((c) => valorDe(c, fila)));
    enLaParte += 1;
    if (enLaParte >= filasPorParte) {
      yield parte;
      parte = '';
      enLaParte = 0;
    }
  }
  if (parte) yield parte;
}

// El CSV entero, como un solo texto. Para listas chicas y para las pruebas.
export const aCsv = (filas, columnas) => [...partesCsv(filas, columnas)].join('');

// Escribe las partes en un destino que se escribe como un stream de Node (la respuesta HTTP), y espera
// el 'drain' cuando el destino pide pausa: así un cliente lento no hace crecer la memoria. Si el
// destino se cierra a mitad (el navegador canceló la descarga), deja de escribir en vez de esperar un
// 'drain' que no llegará.
export async function escribirCsv(destino, filas, columnas, opciones) {
  for (const parte of partesCsv(filas, columnas, opciones)) {
    if (destino.destroyed) return;
    if (!destino.write(parte)) await pausa(destino);
  }
  if (!destino.destroyed) destino.end();
}

const pausa = (destino) =>
  new Promise((seguir) => {
    const listo = () => {
      destino.off('drain', listo);
      destino.off('close', listo);
      seguir();
    };
    destino.once('drain', listo);
    destino.once('close', listo);
  });
