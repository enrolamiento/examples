// La única puerta de las pantallas a los datos: resumen, listas, fichas y documentos, ya filtrados,
// ordenados y paginados. Es parte de la interfaz del ejemplo, no de la integración: no hace falta copiarlo
// para integrar.
//
//   const consultas = crearConsultas(almacen);
//   consultas.resumen({ anio: 2025 });                    // el tablero, o null si no hay datos
//   consultas.listar('ventas', url.searchParams);          // una página de 50, con filtros, orden y pie
//   consultas.ficha('clientes', '22222222-2');             // o null
//   consultas.documento('ventas', '11111111-1_33_1201');   // con sus referencias en los dos sentidos, o null
//   consultas.todas('ventas', url.searchParams);           // las filas de la lista, filtradas y sin paginar (CSV)
//   consultas.buscar('robles', { tope: 5 });               // lo que calza, por grupo (search.mjs)
//
// Hoy lee los JSON del respaldo a través de store.mjs; mañana puede leer un SQLite sin que las pantallas se
// enteren. Por eso devuelve objetos planos y nunca una lista entera: la suite de contrato de queries.test.mjs
// es la que cualquier otra implementación tiene que pasar.
//
// Lo que llega del navegador (filtros, orden, página, un RUT o un código) solo se compara con valores de
// las listas ya leídas: nunca forma una ruta ni una expresión regular. Un parámetro desconocido o inválido
// se ignora; una página fuera de rango se corrige a la más cercana. Nada de eso es un error.
//
// Las cuentas son de analytics.mjs. Acá se arma, una vez por juego de datos, el índice sobre el que se
// responde todo; se descarta cuando el almacén cambia (un reemplazo o un borrado). Sobre ese índice, el
// tablero y cada ficha se calculan una sola vez por lo que los cambia (el año del tablero, la ficha pedida,
// el día de hoy) y se guardan con el índice, así que se descartan con él; lo paginado se corta por pedido.

import {
  catalogoDe,
  cifrasDe,
  concentracion,
  diasEntre,
  frecuenciaEnDias,
  entraEnLaSuma,
  esGuia,
  estadoDeActividad,
  fueraDeLasCifras,
  masVendidosDe,
  mejoresClientesDe,
  mejoresProveedoresDe,
  mesDe,
  monedaDe,
  nombreDelMes,
  periodoAnteriorDe,
  periodoDe,
  rangoHabitual,
  porContraparte,
  porMesDe,
  porProducto,
  referencias,
  textoComparable,
  tipoDe,
  totalConSigno,
  variacion,
  vencimientosDe,
  ventasPorMesDeProducto,
} from './analytics.mjs';
import { armarIndiceDeBusqueda, buscar as buscarEnIndice } from './search.mjs';
import { JSON_DEL_RESPALDO } from './store.mjs';

export const POR_PAGINA = 50;
// Cuántas fichas calculadas se guardan por juego de datos. En la demo alojada cada visitante puede abrir
// fichas sin fin: pasado el tope, se descarta la usada hace más tiempo (y se recalcula si vuelve).
export const TOPE_DE_FICHAS = 200;
// Cuántos tableros calculados se guardan: uno por año del selector y por día; con este tope alcanza.
const TOPE_DE_RESUMENES = 32;

// Cada libro de documentos: de dónde salen, qué lado es la contraparte y cuál es su ficha.
const DOCUMENTOS = {
  ventas: { lado: 'receptor', maestro: 'clientes' },
  compras: { lado: 'emisor', maestro: 'proveedores' },
};
// Las listas de documentos: ventas y compras sin las guías de despacho, y las guías, emitidas y recibidas.
// Las fichas, el detalle de un documento y el buscador siguen viendo todos los documentos de cada libro.
const LISTAS_DE_DOCUMENTOS = ['ventas', 'compras', 'guias'];
// Una guía, por dónde se emitió: las de ventas son emitidas; las de compras, recibidas.
const LADO_DE_GUIA = { ventas: 'emitidas', compras: 'recibidas' };
const TEXTO_DEL_LADO = { emitidas: 'Emitidas', recibidas: 'Recibidas' };

// El estado de una contraparte (analytics.estadoDeActividad), en el orden de las fichas de filtro.
const ESTADOS_DE_CONTRAPARTE = ['activo', 'en_riesgo', 'inactivo', 'sin_montos'];
const TEXTO_DEL_ESTADO = {
  clientes: { activo: 'Activos', en_riesgo: 'En riesgo', inactivo: 'Inactivos', sin_montos: 'Sin ventas' },
  proveedores: { activo: 'Activos', en_riesgo: 'En riesgo', inactivo: 'Inactivos', sin_montos: 'Sin compras' },
};

// Los meses AAAA-MM de un período, de desde a hasta.
function mesesDelPeriodo({ desde, hasta }) {
  const meses = [];
  for (let mes = desde; mes <= hasta && meses.length < 240; ) {
    meses.push(mes);
    const [y, m] = mes.split('-').map(Number);
    mes = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  }
  return meses;
}

// Cada ficha de contraparte: su maestro y el libro de sus documentos.
const CONTRAPARTES = {
  clientes: { libro: 'ventas', lado: 'receptor' },
  proveedores: { libro: 'compras', lado: 'emisor' },
};

// Los órdenes de cada lista: el valor por el que se compara y el sentido por omisión. El primero es el de
// omisión de la lista. A igual valor manda la clave (id, RUT o código), así el orden es total y estable.
const texto = (valor) => (valor === null || valor === undefined ? '' : String(valor));
const ORDENES = {
  documentos: {
    fecha: { valor: (d) => texto(d.fecha_emision), sentido: 'desc' },
    folio: { valor: (d) => (typeof d.folio === 'number' ? d.folio : -Infinity), sentido: 'desc' },
    total: { valor: (d) => totalConSigno(d), sentido: 'desc' },
    tipo: { valor: (d) => (typeof d.tipo_dte === 'number' ? d.tipo_dte : -Infinity), sentido: 'asc' },
    contraparte: { valor: (d) => textoComparable(d.contraparte.razon_social), sentido: 'asc' },
  },
  contrapartes: {
    razon_social: { valor: (c) => textoComparable(c.razon_social), sentido: 'asc' },
    monto: { valor: (c) => c.monto, sentido: 'desc' },
    documentos: { valor: (c) => c.documentos, sentido: 'desc' },
    ultimo: { valor: (c) => texto(c.ultimo), sentido: 'desc' },
    rut: { valor: (c) => c.rut, sentido: 'asc' },
  },
  productos: {
    nombre: { valor: (p) => textoComparable(p.nombre), sentido: 'asc' },
    codigo: { valor: (p) => texto(p.codigo), sentido: 'asc' },
    monto: { valor: (p) => p.monto, sentido: 'desc' },
    precio: { valor: (p) => (typeof p.precio?.ultimo === 'number' ? p.precio.ultimo : -Infinity), sentido: 'desc' },
  },
};
const CLAVE_DE = { documentos: 'id', contrapartes: 'rut', productos: 'codigo' };

const comparar = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Un parámetro del pedido como texto, o null. params: URLSearchParams o un objeto; repetido, vale el primero.
function parametro(params, nombre) {
  let valor = null;
  if (params instanceof URLSearchParams) valor = params.get(nombre);
  else if (params && typeof params === 'object' && Object.hasOwn(params, nombre)) valor = params[nombre];
  if (Array.isArray(valor)) valor = valor[0];
  return typeof valor === 'string' || typeof valor === 'number' ? String(valor) : null;
}

// Un RUT como se guarda en el respaldo: sin puntos ni espacios, con la K en mayúscula.
const rutComparable = (valor) => (typeof valor === 'string' ? valor.replace(/[.\s]/g, '').toUpperCase() : null);

// La página pedida, corregida a la más cercana válida: sin número, 1; decimal, la redondeada; fuera de
// rango, la primera o la última.
function paginaPedida(params, paginas) {
  const crudo = parametro(params, 'pagina');
  const numero = crudo === null || crudo.trim() === '' ? 1 : Number(crudo);
  if (Number.isNaN(numero)) return 1;
  return Math.min(Math.max(Math.round(numero), 1), paginas);
}

// Una página de una lista ya ordenada.
function paginar(lista, params) {
  const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  const pagina = paginaPedida(params, paginas);
  return { filas: lista.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA), pagina, paginas, total: lista.length, porPagina: POR_PAGINA };
}

// Ordena una copia de la lista según orden y sentido del pedido; lo inválido vuelve al orden por omisión.
function ordenar(lista, tipo, params) {
  const ordenes = ORDENES[tipo];
  const pedido = parametro(params, 'orden');
  const campo = pedido !== null && Object.hasOwn(ordenes, pedido) ? pedido : Object.keys(ordenes)[0];
  const sentidoPedido = parametro(params, 'sentido');
  const sentido = sentidoPedido === 'asc' || sentidoPedido === 'desc' ? sentidoPedido : ordenes[campo].sentido;
  const { valor } = ordenes[campo];
  const clave = CLAVE_DE[tipo];
  const factor = sentido === 'asc' ? 1 : -1;
  const ordenada = lista.map((item) => [valor(item), item]).sort(([va, a], [vb, b]) => factor * comparar(va, vb) || comparar(texto(a[clave]), texto(b[clave])));
  return { filas: ordenada.map(([, item]) => item), orden: { campo, sentido } };
}

// Una caché con tope que descarta la entrada usada hace más tiempo. Un Map recuerda el orden en que se
// guardó cada clave: usar una la vuelve a poner al final, así la primera es siempre la más vieja. Si
// calcular falla, no se guarda nada. Con tope 0 no guarda: calcula cada vez.
function cacheConTope(tope) {
  const entradas = new Map();
  return {
    obtener(clave, calcular) {
      if (entradas.has(clave)) {
        const valor = entradas.get(clave);
        entradas.delete(clave);
        entradas.set(clave, valor);
        return valor;
      }
      const valor = calcular();
      if (tope > 0) {
        entradas.set(clave, valor);
        while (entradas.size > tope) entradas.delete(entradas.keys().next().value);
      }
      return valor;
    },
    get tamano() {
      return entradas.size;
    },
  };
}

// Lo calculado se comparte entre pedidos: se congela para que una pantalla que lo modificara por error
// falle en las pruebas en vez de cambiar lo que ve el pedido siguiente. Solo lo que se calculó acá; los
// objetos del índice (documentos, contrapartes, productos) se recorren pero no se tocan.
function congelar(valor, delIndice) {
  if (valor === null || typeof valor !== 'object' || delIndice.has(valor) || Object.isFrozen(valor)) return valor;
  Object.freeze(valor);
  for (const hijo of Object.values(valor)) congelar(hijo, delIndice);
  return valor;
}

// El día de hoy en la hora de esta máquina, AAAA-MM-DD. Solo si quien crea las consultas no lo da.
function hoyLocal() {
  const ahora = new Date();
  return `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}-${String(ahora.getDate()).padStart(2, '0')}`;
}

// El giro y la comuna de la empresa: los del documento más nuevo en que aparece (como emisor de una venta
// o receptor de una compra). El encabezado del ERP los muestra; el respaldo no los trae aparte.
function giroYComunaDe(ventas, compras, rut) {
  let elegido = null;
  for (const [documentos, lado] of [[ventas, 'emisor'], [compras, 'receptor']]) {
    for (const d of documentos) {
      const parte = d?.[lado];
      if (!parte || parte.rut !== rut || (!parte.giro && !parte.comuna)) continue;
      if (elegido === null || String(d.fecha_emision ?? '') > elegido.fecha) elegido = { fecha: String(d.fecha_emision ?? ''), parte };
    }
  }
  return { giro: elegido?.parte.giro ?? null, comuna: elegido?.parte.comuna ?? null };
}

// El índice de un juego de datos: los documentos con su contraparte, los mapas por id, RUT y código, las
// referencias en los dos sentidos y los agregados que no dependen del pedido. Se arma de una vez.
function armarIndice(leer, { catalogo: modoDelCatalogo, topeDeFichas }) {
  const json = Object.fromEntries(JSON_DEL_RESPALDO.map((nombre) => [nombre, leer(nombre)]));
  const itemsDe = (nombre) => (Array.isArray(json[nombre]?.items) ? json[nombre].items : []);
  const empresaDe = json.ventas?.empresa ?? json.compras?.empresa ?? null;
  const hayDatos = json.ventas !== null || json.compras !== null;

  const maestros = {};
  for (const [maestro, { libro, lado }] of Object.entries(CONTRAPARTES)) {
    const items = itemsDe(maestro);
    const porRut = new Map(items.filter((c) => typeof c?.rut === 'string').map((c) => [c.rut, c]));
    const agregados = porContraparte(itemsDe(libro), lado);
    // La lista: cada contraparte del maestro con lo que calculan los documentos, y las que solo aparecen en
    // los documentos (un maestro incompleto no las esconde).
    const filas = [...new Set([...porRut.keys(), ...agregados.keys()])].map((rut) => {
      const delMaestro = porRut.get(rut) ?? null;
      const calculado = agregados.get(rut) ?? { monto: 0, fuera: 0, documentos: 0, primero: null, ultimo: null, razon_social: null };
      return {
        ...(delMaestro ?? {}),
        rut,
        razon_social: delMaestro?.razon_social ?? calculado.razon_social,
        monto: calculado.monto,
        fuera: calculado.fuera,
        documentos: calculado.documentos,
        primero: calculado.primero,
        ultimo: calculado.ultimo,
      };
    });
    maestros[maestro] = { filas, porRut: new Map(filas.map((c) => [c.rut, c])) };
  }

  const libros = {};
  for (const [libro, { lado, maestro }] of Object.entries(DOCUMENTOS)) {
    const documentos = itemsDe(libro).map((d) => {
      const rut = d[lado]?.rut ?? null;
      return { ...d, contraparte: { rut, razon_social: maestros[maestro].porRut.get(rut)?.razon_social ?? d[lado]?.razon_social ?? null } };
    });
    libros[libro] = { documentos, lista: documentos.filter((d) => !esGuia(d)), porId: new Map(documentos.map((d) => [d.id, d])), ...referencias(documentos) };
  }
  // Las guías de las dos, cada una con el libro donde está su detalle (libro) y si se emitió o se recibió.
  const guias = Object.keys(DOCUMENTOS).flatMap((libro) => libros[libro].documentos.filter(esGuia).map((d) => ({ ...d, libro, lado: LADO_DE_GUIA[libro] })));
  libros.guias = { documentos: guias, lista: guias };

  const productos = itemsDe('productos');
  const vendidos = porProducto(itemsDe('ventas'));
  const filasDeProductos = productos.map((p) => ({ ...p, monto: vendidos.get(p.codigo)?.monto ?? 0, cantidad: vendidos.get(p.codigo)?.cantidad ?? 0 }));

  const indice = {
    hayDatos,
    empresa: empresaDe ? { rut: empresaDe.rut ?? null, razon_social: empresaDe.razon_social ?? null, ...giroYComunaDe(itemsDe('ventas'), itemsDe('compras'), empresaDe.rut) } : null,
    libros,
    maestros,
    productos: { filas: filasDeProductos, porCodigo: new Map(filasDeProductos.map((p) => [p.codigo, p])) },
    faltantes: itemsDe('faltantes'),
    catalogo: catalogoDe(productos, { modo: modoDelCatalogo }),
  };
  // Los objetos del índice (y los que vienen tal cual del almacén), que lo calculado solo referencia:
  // congelar no entra en ellos.
  indice.delIndice = new WeakSet([
    ...Object.values(libros).flatMap((l) => l.documentos.flatMap((d) => [d, d.contraparte])),
    ...Object.values(libros).map((l) => l.lista),
    ...Object.values(maestros).flatMap((m) => m.filas),
    ...filasDeProductos,
    indice.faltantes,
    ...indice.faltantes.filter((f) => f !== null && typeof f === 'object'),
    indice.catalogo,
    ...(indice.empresa ? [indice.empresa] : []),
  ]);
  // Lo calculado sobre este índice: el tablero por año y día, y las fichas, con tope.
  indice.resumenes = cacheConTope(TOPE_DE_RESUMENES);
  indice.fichas = cacheConTope(topeDeFichas);
  return indice;
}

// almacen: el de store.mjs (o cualquiera con leer y estado). Opciones:
//   hoy       'AAAA-MM-DD', o una función que lo devuelve; por omisión, la fecha de esta máquina
//   catalogo  'normalizado' o 'sin_normalizar', si quien llama lo sabe por el aviso (`respaldo.catalogo`);
//             sin él, se decide mirando productos.json (analytics.catalogoDe)
//   enlaceDeFicha  (cual, clave) → la dirección de una ficha o null, para los resultados del buscador;
//             app.mjs pasa la de sus fichas (search.mjs tiene una por omisión)
//   topeDeFichas  cuántas fichas calculadas se guardan (TOPE_DE_FICHAS); 0 no guarda ninguna
//   alCalcular  (que, clave) → nada; se llama cada vez que el tablero ('resumen') o una ficha ('ficha') se
//             calcula de verdad y no sale de lo guardado. Es para las pruebas que cuentan trabajo.
export function crearConsultas(almacen, { hoy = null, catalogo = null, enlaceDeFicha = undefined, topeDeFichas = TOPE_DE_FICHAS, alCalcular = null } = {}) {
  if (!Number.isInteger(topeDeFichas) || topeDeFichas < 0) throw new TypeError('crearConsultas: topeDeFichas debe ser un entero mayor o igual a 0.');
  if (alCalcular !== null && typeof alCalcular !== 'function') throw new TypeError('crearConsultas: alCalcular debe ser una función.');
  const hoyDe = () => (typeof hoy === 'function' ? hoy() : (hoy ?? hoyLocal()));
  const calculado = (que, clave) => alCalcular?.(que, clave);
  let guardado = null;

  // El índice del juego de datos actual. Con un almacén que dice su versión, se compara la versión; si no,
  // se compara qué objetos devuelve leer (el almacén los cambia al reemplazar o borrar).
  function indice() {
    if (typeof almacen.version === 'function') {
      const version = almacen.version();
      if (guardado?.version !== version) guardado = { version, indice: armarIndice(almacen.leer, { catalogo, topeDeFichas }) };
      return guardado.indice;
    }
    const leidos = JSON_DEL_RESPALDO.map((nombre) => almacen.leer(nombre));
    if (!guardado?.leidos?.every((json, i) => json === leidos[i])) {
      const cache = new Map(JSON_DEL_RESPALDO.map((nombre, i) => [nombre, leidos[i]]));
      guardado = { leidos, indice: armarIndice((nombre) => cache.get(nombre), { catalogo, topeDeFichas }) };
    }
    return guardado.indice;
  }

  // Cuántos hay de cada cosa, para el menú de todas las páginas.
  function conteos() {
    const i = indice();
    return {
      ventas: i.libros.ventas.lista.length,
      compras: i.libros.compras.lista.length,
      guias: i.libros.guias.lista.length,
      clientes: i.maestros.clientes.filas.length,
      proveedores: i.maestros.proveedores.filas.length,
      productos: i.productos.filas.length,
    };
  }

  // El tablero. anio: el del selector (un año sin documentos se ignora). null si no hay datos importados.
  // Se calcula una vez por año efectivo y por día (los vencimientos dependen de hoy); el estado del aviso
  // no es de los datos y se lee en cada pedido.
  function resumen({ anio = null } = {}) {
    const i = indice();
    if (!i.hayDatos) return null;
    const hoyDelPedido = hoyDe();
    // El año que de verdad usa el período: el pedido si tiene documentos, si no ninguno. Es la misma regla
    // de analytics.periodoDe, así un año inválido no ocupa lugar en lo guardado.
    i.anios ??= periodoDe([...i.libros.ventas.documentos, ...i.libros.compras.documentos], { hoy: hoyDelPedido }).anios;
    const efectivo = anio !== null && anio !== '' && i.anios.includes(Number(anio)) ? Number(anio) : null;
    const tablero = i.resumenes.obtener(JSON.stringify([efectivo, hoyDelPedido]), () => {
      calculado('resumen', efectivo);
      return congelar(calcularResumen(i, efectivo, hoyDelPedido), i.delIndice);
    });
    return { ...tablero, estado: almacen.estado() };
  }

  function calcularResumen(i, anio, hoyDelPedido) {
    const ventas = i.libros.ventas.documentos;
    const compras = i.libros.compras.documentos;
    const periodo = periodoDe([...ventas, ...compras], { anio, hoy: hoyDelPedido });
    const nombresDeClientes = new Map(i.maestros.clientes.filas.map((c) => [c.rut, c.razon_social]));
    const nombresDeProveedores = new Map(i.maestros.proveedores.filas.map((c) => [c.rut, c.razon_social]));
    const nombresDeProductos = new Map(i.productos.filas.map((p) => [p.codigo, p.nombre]));
    const fuera = fueraDeLasCifras([...ventas, ...compras], periodo);
    const cifras = cifrasDe({ ventas, compras }, periodo);
    // El mismo período un año antes, si los datos lo cubren: cuánto cambiaron ventas y compras.
    const anterior = periodoAnteriorDe([...ventas, ...compras], periodo);
    const cifrasAnteriores = anterior === null ? null : cifrasDe({ ventas, compras }, anterior);
    return {
      empresa: i.empresa,
      // Lo pone resumen en cada pedido; acá solo guarda su lugar entre las claves.
      estado: null,
      conteos: conteos(),
      periodo,
      cifras,
      comparacion: cifrasAnteriores === null
        ? null
        : { periodo: anterior, ventas: variacion(cifras.ventas, cifrasAnteriores.ventas), compras: variacion(cifras.compras, cifrasAnteriores.compras) },
      porMes: porMesDe({ ventas, compras }, periodo),
      mejoresClientes: mejoresClientesDe(ventas, periodo, { nombres: nombresDeClientes }),
      mejoresProveedores: mejoresProveedoresDe(compras, periodo, { nombres: nombresDeProveedores }),
      masVendidos: masVendidosDe(ventas, periodo, { nombres: nombresDeProductos }),
      otrasMonedas: fuera.otrasMonedas,
      fueraDeSuma: fuera.fueraDeSuma,
      faltantes: i.faltantes,
      catalogo: i.catalogo,
      // Las ventas a crédito de toda la historia, según su fecha de vencimiento respecto de hoy.
      vencimientos: vencimientosDe(ventas, hoyDelPedido),
      hoy: hoyDelPedido,
    };
  }

  // La importación, para Configuración: la empresa, cuántos hay de cada cosa y lo que el tablero no dice
  // (lo que no entra en las cifras en toda la historia, los documentos que el SII no entregó y cómo quedó
  // el catálogo). null si no hay datos importados.
  function importacion() {
    const i = indice();
    if (!i.hayDatos) return null;
    const fuera = fueraDeLasCifras([...i.libros.ventas.documentos, ...i.libros.compras.documentos]);
    return { empresa: i.empresa, conteos: conteos(), otrasMonedas: fuera.otrasMonedas, fueraDeSuma: fuera.fueraDeSuma, faltantes: i.faltantes, catalogo: i.catalogo };
  }

  // Ventas o compras, filtradas por tipo, contraparte y mes. Las opciones de cada filtro cuentan los
  // documentos que quedan con los OTROS filtros aplicados: con ese filtro sin elegir, sus conteos suman el
  // total. Un valor que la lista no tiene se ignora.
  function filtrarDocumentos(libro, params) {
    const documentos = indice().libros[libro].lista;
    // En ventas y compras se filtra por tipo; en las guías, que son de un solo tipo, por emitidas o recibidas.
    const primera = libro === 'guias'
      ? { lado: { de: (d) => d.lado, pedido: (v) => (Object.hasOwn(TEXTO_DEL_LADO, v.trim()) ? v.trim() : null) } }
      : { tipo: { de: (d) => String(d.tipo_dte), pedido: (v) => (/^\d+$/.test(v.trim()) ? String(Number(v)) : null) } };
    const dimensiones = {
      ...primera,
      contraparte: { de: (d) => d.contraparte.rut, pedido: rutComparable },
      mes: { de: (d) => mesDe(d.fecha_emision), pedido: (v) => mesDe(v.trim()) },
    };
    const nombres = Object.keys(dimensiones);
    const textos = Object.fromEntries(nombres.map((n) => [n, new Map()]));
    const existentes = Object.fromEntries(nombres.map((n) => [n, new Set()]));
    for (const d of documentos) {
      for (const n of nombres) existentes[n].add(dimensiones[n].de(d));
      if (textos.tipo && !textos.tipo.has(String(d.tipo_dte))) textos.tipo.set(String(d.tipo_dte), tipoDe(d.tipo_dte).nombre ?? d.tipo_dte_nombre ?? `Documento tipo ${d.tipo_dte}`);
      if (textos.lado && !textos.lado.has(d.lado)) textos.lado.set(d.lado, TEXTO_DEL_LADO[d.lado]);
      if (d.contraparte.rut !== null && !textos.contraparte.has(d.contraparte.rut)) textos.contraparte.set(d.contraparte.rut, d.contraparte.razon_social ?? d.contraparte.rut);
    }
    const activos = {};
    for (const n of nombres) {
      const crudo = parametro(params, n);
      const valor = crudo === null ? null : dimensiones[n].pedido(crudo);
      if (valor !== null && existentes[n].has(valor)) activos[n] = valor;
    }

    const conteos = Object.fromEntries(nombres.map((n) => [n, new Map()]));
    const filtrados = [];
    for (const d of documentos) {
      const claves = Object.fromEntries(nombres.map((n) => [n, dimensiones[n].de(d)]));
      const fallan = nombres.filter((n) => Object.hasOwn(activos, n) && claves[n] !== activos[n]);
      if (fallan.length === 0) filtrados.push(d);
      for (const n of nombres) {
        // Cuenta para el filtro n si pasa todos los demás.
        if (claves[n] !== null && (fallan.length === 0 || (fallan.length === 1 && fallan[0] === n))) conteos[n].set(claves[n], (conteos[n].get(claves[n]) ?? 0) + 1);
      }
    }
    for (const n of nombres) if (Object.hasOwn(activos, n) && !conteos[n].has(activos[n])) conteos[n].set(activos[n], 0);

    const opciones = {
      ...(conteos.tipo ? { tipo: [...conteos.tipo].sort(([a], [b]) => Number(a) - Number(b)).map(([valor, cuantos]) => ({ valor, texto: textos.tipo.get(valor), cuantos })) } : {}),
      ...(conteos.lado ? { lado: Object.keys(TEXTO_DEL_LADO).filter((v) => conteos.lado.has(v)).map((valor) => ({ valor, texto: TEXTO_DEL_LADO[valor], cuantos: conteos.lado.get(valor) })) } : {}),
      contraparte: [...conteos.contraparte]
        .map(([valor, cuantos]) => ({ valor, texto: textos.contraparte.get(valor), cuantos }))
        .sort((a, b) => b.cuantos - a.cuantos || comparar(textoComparable(a.texto), textoComparable(b.texto)) || comparar(a.valor, b.valor)),
      mes: [...conteos.mes].sort(([a], [b]) => comparar(b, a)).map(([valor, cuantos]) => ({ valor, texto: nombreDelMes(valor), cuantos })),
    };

    const { filas, orden } = ordenar(filtrados, 'documentos', params);
    return { filtrados, filas, orden, activos, opciones };
  }

  function listarDocumentos(libro, params) {
    const { filtrados, filas, orden, activos, opciones } = filtrarDocumentos(libro, params);
    const pagina = paginar(filas, params);
    let monto = 0;
    for (const d of filtrados) if (entraEnLaSuma(d)) monto += totalConSigno(d);
    return {
      ...pagina,
      filas: pagina.filas.map(filaDeDocumento),
      // fuera: cuántos de lo filtrado no entran en el monto; otrasMonedas y fueraDeSuma dicen por qué.
      pie: { monto, documentos: filtrados.length, ...fueraDeLaSuma(filtrados) },
      filtros: { activos, opciones },
      orden,
    };
  }

  // Clientes o proveedores con su estado respecto de hoy (analytics.estadoDeActividad), los días desde su
  // último documento y su participación en el total. Filas nuevas: las del índice no se tocan. Con el
  // filtro `estado`, cuyas opciones cuentan todas las contrapartes (suman el total).
  function filtrarContrapartes(maestro, params) {
    const hoyDelPedido = hoyDe();
    const todas = indice().maestros[maestro].filas;
    const total = todas.reduce((s, c) => s + (c.monto > 0 ? c.monto : 0), 0);
    const filas = todas.map((c) => ({
      ...c,
      estado: estadoDeActividad(c, hoyDelPedido),
      dias: diasEntre(c.ultimo, hoyDelPedido),
      participacion: total > 0 && c.monto > 0 ? c.monto / total : 0,
    }));
    const conteos = new Map(ESTADOS_DE_CONTRAPARTE.map((e) => [e, 0]));
    for (const c of filas) conteos.set(c.estado, conteos.get(c.estado) + 1);
    const pedido = parametro(params, 'estado');
    const activos = pedido !== null && conteos.get(pedido.trim()) > 0 ? { estado: pedido.trim() } : {};
    const filtrados = activos.estado ? filas.filter((c) => c.estado === activos.estado) : filas;
    const opciones = { estado: ESTADOS_DE_CONTRAPARTE.filter((e) => conteos.get(e) > 0).map((valor) => ({ valor, texto: TEXTO_DEL_ESTADO[maestro][valor], cuantos: conteos.get(valor) })) };
    // El resumen de arriba de la lista, siempre sobre todas: activos, nuevos en el año, cuánto suman los
    // cinco primeros e inactivos.
    const resumen = {
      total: filas.length,
      activos: conteos.get('activo'),
      enRiesgo: conteos.get('en_riesgo'),
      inactivos: conteos.get('inactivo'),
      sinMontos: conteos.get('sin_montos'),
      nuevos: filas.filter((c) => { const d = diasEntre(c.primero, hoyDelPedido); return d !== null && d >= 0 && d <= 365; }).length,
      top5: concentracion(filas.map((c) => c.monto)),
      // La mayor participación: la barra de cada fila se mide contra ella.
      mayor: filas.reduce((m, c) => Math.max(m, c.participacion), 0),
    };
    return { filtrados, ...ordenar(filtrados, 'contrapartes', params), activos, opciones, resumen, hoy: hoyDelPedido };
  }

  // Una lista de contrapartes, ordenada y paginada, con la suma en el pie. Lo del libro de esas
  // contrapartes que no entra en los montos se cuenta en el pie.
  function listarContrapartes(maestro, params) {
    const { filtrados, filas, orden, activos, opciones, resumen, hoy: referencia } = filtrarContrapartes(maestro, params);
    return {
      ...paginar(filas, params),
      pie: { monto: filtrados.reduce((suma, f) => suma + f.monto, 0), documentos: filtrados.reduce((suma, f) => suma + f.documentos, 0), ...fueraDeLaSuma(indice().libros[CONTRAPARTES[maestro].libro].documentos) },
      filtros: { activos, opciones },
      orden,
      resumen,
      hoy: referencia,
    };
  }

  // Lo vendido de cada producto en los últimos 12 meses con datos (el mismo período del tablero), una vez
  // por juego de datos y día.
  function seriesDeProductos() {
    const i = indice();
    const hoyDelPedido = hoyDe();
    if (i.series?.hoy !== hoyDelPedido) {
      const periodo = periodoDe([...i.libros.ventas.documentos, ...i.libros.compras.documentos], { hoy: hoyDelPedido });
      i.series = { hoy: hoyDelPedido, periodo: { desde: periodo.desde, hasta: periodo.hasta }, porCodigo: ventasPorMesDeProducto(i.libros.ventas.documentos, periodo) };
    }
    return i.series;
  }

  // Productos, con un filtro: el tipo (producto o servicio, como lo trae productos.json). Las opciones
  // cuentan todos los productos; un tipo que la lista no tiene se ignora.
  function filtrarProductos(params) {
    const todos = indice().productos.filas;
    const tipoDelProducto = (p) => (typeof p.tipo === 'string' && p.tipo !== '' ? p.tipo : null);
    const conteos = new Map();
    for (const p of todos) if (tipoDelProducto(p) !== null) conteos.set(tipoDelProducto(p), (conteos.get(tipoDelProducto(p)) ?? 0) + 1);
    const pedido = parametro(params, 'tipo');
    const activos = pedido !== null && conteos.has(pedido.trim()) ? { tipo: pedido.trim() } : {};
    // Cada producto con lo vendido mes a mes en el período y su participación en lo vendido. Filas nuevas.
    const { periodo, porCodigo } = seriesDeProductos();
    const total = todos.reduce((s, p) => s + (p.monto > 0 ? p.monto : 0), 0);
    const ceros = mesesDelPeriodo(periodo).map(() => 0);
    const enriquecidos = todos.map((p) => ({ ...p, serie: porCodigo.get(p.codigo) ?? ceros, participacion: total > 0 && p.monto > 0 ? p.monto / total : 0 }));
    const filtrados = Object.hasOwn(activos, 'tipo') ? enriquecidos.filter((p) => tipoDelProducto(p) === activos.tipo) : enriquecidos;
    const opciones = { tipo: [...conteos].sort(([a], [b]) => comparar(a, b)).map(([valor, cuantos]) => ({ valor, texto: TIPOS_DE_PRODUCTO[valor] ?? valor, cuantos })) };
    const vendidos = enriquecidos.filter((p) => p.serie.some((m) => m > 0)).length;
    const resumen = {
      total: enriquecidos.length,
      vendidos,
      sinVentas: enriquecidos.length - vendidos,
      top5: concentracion(enriquecidos.map((p) => p.monto)),
      mayor: enriquecidos.reduce((m, p) => Math.max(m, p.participacion), 0),
      periodo,
    };
    return { filtrados, ...ordenar(filtrados, 'productos', params), activos, opciones, resumen };
  }

  function listarProductos(params) {
    const { filtrados, filas, orden, activos, opciones, resumen } = filtrarProductos(params);
    return {
      ...paginar(filas, params),
      pie: { monto: filtrados.reduce((suma, p) => suma + p.monto, 0) },
      filtros: { activos, opciones },
      orden,
      resumen,
    };
  }

  // libro: ventas, compras, clientes, proveedores o productos (otro, null). params: URLSearchParams u objeto,
  // con pagina, orden, sentido y, en ventas y compras, tipo, contraparte y mes; en productos, tipo.
  function listar(libro, params = {}) {
    if (LISTAS_DE_DOCUMENTOS.includes(libro)) return listarDocumentos(libro, params);
    if (Object.hasOwn(CONTRAPARTES, libro)) return listarContrapartes(libro, params);
    if (libro === 'productos') return listarProductos(params);
    return null;
  }

  // Todas las filas de una lista con los mismos filtros y el mismo orden que listar, sin paginar: lo que
  // se exporta a CSV. Las filas son las mismas que trae listar. null si el libro no es una lista.
  function todas(libro, params = {}) {
    if (LISTAS_DE_DOCUMENTOS.includes(libro)) return filtrarDocumentos(libro, params).filas.map(filaDeDocumento);
    if (Object.hasOwn(CONTRAPARTES, libro)) return filtrarContrapartes(libro, params).filas;
    if (libro === 'productos') return filtrarProductos(params).filas;
    return null;
  }

  // Lo que calza con q en clientes, proveedores, productos, ventas y compras (search.mjs). El índice de la
  // búsqueda se arma la primera vez que se busca y vive con el de las consultas: se descarta con él cuando
  // el almacén cambia. Con nombres de contrapartes y productos ya resueltos, como en las listas.
  function buscar(q, { tope } = {}) {
    const i = indice();
    i.busqueda ??= armarIndiceDeBusqueda({
      clientes: i.maestros.clientes.filas,
      proveedores: i.maestros.proveedores.filas,
      productos: i.productos.filas,
      ventas: i.libros.ventas.documentos,
      compras: i.libros.compras.documentos,
    }, { enlace: enlaceDeFicha });
    return buscarEnIndice(i.busqueda, q, { tope });
  }

  // La ficha de un cliente o proveedor (clave: el RUT, con o sin puntos) o de un producto (clave: el
  // código). null si no está. params: la página de sus documentos o movimientos.
  function ficha(cual, clave, params = {}) {
    if (typeof clave !== 'string') return null;
    if (Object.hasOwn(CONTRAPARTES, cual)) return fichaDeContraparte(cual, rutComparable(clave), params);
    if (cual === 'productos') return fichaDeProducto(clave, params);
    return null;
  }

  // Las fichas se calculan una vez por ficha (y, las de contrapartes, por día: su período sin documentos
  // termina hoy) y se guardan con tope; cada pedido corta solo su página de documentos o movimientos.
  // Una clave que no está no se guarda: no hay nada que calcular.
  function fichaDeContraparte(cual, rut, params) {
    const i = indice();
    const contraparte = i.maestros[cual].porRut.get(rut);
    if (!contraparte) return null;
    const hoyDelPedido = hoyDe();
    const { documentos, ...resto } = i.fichas.obtener(JSON.stringify([cual, rut, hoyDelPedido]), () => {
      calculado('ficha', `${cual}/${rut}`);
      return congelar(calcularFichaDeContraparte(i, cual, contraparte, hoyDelPedido), i.delIndice);
    });
    return { contraparte: resto.contraparte, cifras: resto.cifras, actividad: resto.actividad, periodo: resto.periodo, porMes: resto.porMes, documentos: filasPaginadas(documentos, params), productos: resto.productos };
  }

  function calcularFichaDeContraparte(i, cual, contraparte, hoyDelPedido) {
    const { rut } = contraparte;
    const { libro } = CONTRAPARTES[cual];
    const suyos = i.libros[libro].documentos.filter((d) => d.contraparte.rut === rut);
    const periodo = periodoDe(suyos, { hoy: hoyDelPedido });
    const enPesos = suyos.filter(entraEnLaSuma);
    // Lo que compró o vendió: en ventas, por código de producto; las líneas de compra no traen código
    // (el respaldo trae el código solo en las de venta), así que se agrupan por nombre.
    const productos = new Map();
    for (const d of enPesos) {
      const signo = tipoDe(d.tipo_dte).signo;
      for (const linea of d.detalle ?? []) {
        const codigo = typeof linea.codigo_producto === 'string' && linea.codigo_producto !== '' ? linea.codigo_producto : null;
        const llave = codigo ?? `nombre:${textoComparable(linea.nombre)}`;
        if (!productos.has(llave)) productos.set(llave, { codigo, nombre: (codigo && i.productos.porCodigo.get(codigo)?.nombre) || linea.nombre || null, cantidad: 0, monto: 0 });
        const p = productos.get(llave);
        p.cantidad += signo * (Number.isFinite(linea.cantidad) ? linea.cantidad : 0);
        p.monto += signo * (Number.isFinite(linea.monto) ? linea.monto : 0);
      }
    }
    return {
      contraparte,
      // fuera es un monto (lo que no entra en las cifras, con su signo); documentosFuera, cuántos documentos
      // son: la ficha dice el segundo, porque un monto en dólares y en pesos mezclados no se puede leer.
      cifras: { monto: contraparte.monto, fuera: contraparte.fuera, documentosFuera: suyos.length - enPesos.length, documentos: contraparte.documentos, primero: contraparte.primero, ultimo: contraparte.ultimo },
      // Lo que dice cómo es la relación: su estado hoy, hace cuántos días fue el último documento, su parte
      // del total, el monto medio de lo que suma (sin las notas de crédito) y cada cuántos días hay uno.
      actividad: actividadDe(i, cual, contraparte, enPesos, hoyDelPedido),
      periodo,
      porMes: porMesDe({ [libro]: suyos }, periodo).map((m) => ({ mes: m.mes, monto: m[libro] })),
      // Del más nuevo al más antiguo; fichaDeContraparte los pagina como una lista.
      documentos: ordenar(suyos, 'documentos', {}).filas,
      productos: [...productos.values()].sort((a, b) => b.monto - a.monto || comparar(texto(a.codigo ?? a.nombre), texto(b.codigo ?? b.nombre))),
    };
  }

  function actividadDe(i, cual, contraparte, enPesos, hoyDelPedido) {
    const total = i.maestros[cual].filas.reduce((s, c) => s + (c.monto > 0 ? c.monto : 0), 0);
    const positivos = enPesos.filter((d) => tipoDe(d.tipo_dte).signo > 0);
    const sumaPositivos = positivos.reduce((s, d) => s + totalConSigno(d), 0);
    return {
      estado: estadoDeActividad(contraparte, hoyDelPedido),
      dias: diasEntre(contraparte.ultimo, hoyDelPedido),
      participacion: total > 0 && contraparte.monto > 0 ? contraparte.monto / total : 0,
      ticket: positivos.length > 0 ? Math.round(sumaPositivos / positivos.length) : null,
      frecuencia: frecuenciaEnDias(positivos.map((d) => d.fecha_emision)),
    };
  }

  function fichaDeProducto(codigo, params) {
    const i = indice();
    const producto = i.productos.porCodigo.get(codigo);
    if (!producto) return null;
    const { movimientos, ...resto } = i.fichas.obtener(JSON.stringify(['productos', codigo]), () => {
      calculado('ficha', `productos/${codigo}`);
      return congelar(calcularFichaDeProducto(i, codigo, producto), i.delIndice);
    });
    return { producto: resto.producto, cifras: resto.cifras, precios: resto.precios, rango: resto.rango, peso: resto.peso, alias: resto.alias, movimientos: paginar(movimientos, params), clientes: resto.clientes, catalogo: resto.catalogo };
  }

  function calcularFichaDeProducto(i, codigo, producto) {
    const movimientos = [];
    const precios = [];
    const clientes = new Map();
    for (const d of i.libros.ventas.documentos) {
      for (const linea of d.detalle ?? []) {
        if (linea.codigo_producto !== codigo) continue;
        const { signo, suma } = tipoDe(d.tipo_dte);
        const enSuma = suma && monedaDe(d) === 'CLP';
        const cantidad = Number.isFinite(linea.cantidad) ? linea.cantidad : 0;
        const monto = Number.isFinite(linea.monto) ? linea.monto : 0;
        movimientos.push({ libro: 'ventas', id: d.id, tipo_dte: d.tipo_dte, tipo_dte_nombre: d.tipo_dte_nombre ?? null, folio: d.folio, fecha_emision: d.fecha_emision, contraparte: d.contraparte, linea: linea.linea, cantidad, precio: linea.precio_unitario ?? null, moneda: monedaDe(d), monto, signo, enSuma });
        // Solo en pesos: la línea de precios no mezcla monedas.
        if (enSuma && signo > 0 && Number.isFinite(linea.precio_unitario)) precios.push({ fecha: d.fecha_emision, precio: linea.precio_unitario, documento: d.id, tipo: d.tipo_dte, folio: d.folio });
        if (enSuma && d.contraparte.rut !== null) {
          if (!clientes.has(d.contraparte.rut)) clientes.set(d.contraparte.rut, { rut: d.contraparte.rut, razon_social: d.contraparte.razon_social, cantidad: 0, monto: 0 });
          clientes.get(d.contraparte.rut).cantidad += signo * cantidad;
          clientes.get(d.contraparte.rut).monto += signo * monto;
        }
      }
    }
    movimientos.sort((a, b) => comparar(texto(b.fecha_emision), texto(a.fecha_emision)) || comparar(a.id, b.id) || comparar(a.linea, b.linea));
    precios.sort((a, b) => comparar(texto(a.fecha), texto(b.fecha)) || comparar(a.documento, b.documento));
    const fechas = movimientos.map((m) => m.fecha_emision).filter((f) => typeof f === 'string').sort();
    // El rango habitual de sus precios en pesos, y cuáles quedan fuera: un precio de $1 entre ventas de
    // $800 es un error de tipeo y no puede decidir el mínimo ni la escala del gráfico.
    const rango = rangoHabitual(precios.map((x) => x.precio));
    const atipicos = new Set(rango?.atipicos ?? []);
    precios.forEach((x, n) => (x.atipico = atipicos.has(n)));
    const totalVendido = i.productos.filas.reduce((s, x) => s + (x.monto > 0 ? x.monto : 0), 0);
    return {
      producto,
      cifras: { monto: producto.monto, cantidad: producto.cantidad, documentos: new Set(movimientos.map((m) => m.id)).size, primero: fechas[0] ?? null, ultimo: fechas.at(-1) ?? null },
      // Su parte de lo vendido y a cuántos clientes se vendió.
      peso: { participacion: totalVendido > 0 && producto.monto > 0 ? producto.monto / totalVendido : 0, clientes: clientes.size },
      rango: rango === null ? null : { minimo: rango.minimo, maximo: rango.maximo, atipicos: rango.atipicos.length },
      precios,
      alias: (Array.isArray(producto.alias) ? producto.alias : []).filter((a) => a !== producto.nombre),
      // Todos, del más nuevo al más antiguo; fichaDeProducto los pagina.
      movimientos,
      clientes: [...clientes.values()].sort((a, b) => b.monto - a.monto || comparar(a.rut, b.rut)),
      // Si el catálogo reunió nombres (la ficha dice «se unieron» solo entonces).
      catalogo: i.catalogo,
    };
  }

  // Los productos del catálogo por cada nombre exacto con que aparecen (el nombre y sus alias), tal cual,
  // sin normalizar: una línea de compra se reconoce solo si calza letra por letra. Se arma una vez por
  // índice, la primera vez que un documento lo pide.
  function porNombreExacto(i) {
    if (!i.porNombreExacto) {
      const mapa = new Map();
      for (const p of i.productos.filas) {
        for (const nombre of new Set([p.nombre, ...(Array.isArray(p.alias) ? p.alias : [])])) {
          if (typeof nombre !== 'string' || nombre === '') continue;
          mapa.set(nombre, [...(mapa.get(nombre) ?? []), p]);
        }
      }
      i.porNombreExacto = mapa;
    }
    return i.porNombreExacto;
  }

  // El producto del catálogo de una línea, o null. En ventas, por su código; en compras (sin código, regla
  // P4), solo si su nombre calza exacto con un nombre del catálogo y con uno solo: lo parecido no cuenta.
  function productoDeLinea(i, libro, linea) {
    if (libro === 'ventas') return (typeof linea?.codigo_producto === 'string' && i.productos.porCodigo.get(linea.codigo_producto)) || null;
    const candidatos = typeof linea?.nombre === 'string' ? (porNombreExacto(i).get(linea.nombre) ?? []) : [];
    return candidatos.length === 1 ? candidatos[0] : null;
  }

  // Un documento de ventas o compras por su id, con sus referencias en los dos sentidos. null si no está.
  // Trae además su contraparte como la ve la lista (o null si no tiene RUT) y, por línea, el producto del
  // catálogo que le corresponde (o null).
  function documento(libro, id) {
    if (!Object.hasOwn(DOCUMENTOS, libro) || typeof id !== 'string') return null;
    const i = indice();
    const { porId, refiereA, referidoPor } = i.libros[libro];
    const encontrado = porId.get(id);
    if (!encontrado) return null;
    const resumido = (otro) => ({ libro, id: otro.id, tipo: otro.tipo_dte, folio: otro.folio, fecha: otro.fecha_emision ?? null });
    const { maestro } = DOCUMENTOS[libro];
    const contraparte = i.maestros[maestro].porRut.get(encontrado.contraparte.rut) ?? null;
    return {
      documento: encontrado,
      referidoPor: (referidoPor.get(id) ?? []).map((otro) => resumido(porId.get(otro))),
      refiereA: refiereA.get(id).map((r) => ({ libro, ...r })),
      contraparte: contraparte && { cual: maestro, rut: contraparte.rut, razon_social: contraparte.razon_social, documentos: contraparte.documentos, primero: contraparte.primero, ultimo: contraparte.ultimo },
      lineas: (Array.isArray(encontrado.detalle) ? encontrado.detalle : []).map((linea) => {
        const p = productoDeLinea(i, libro, linea);
        return { linea: linea?.linea ?? null, producto: p && { codigo: p.codigo, nombre: p.nombre, precio: p.precio?.ultimo ?? null, moneda: p.monedas?.[0] ?? 'CLP' } };
      }),
    };
  }

  return { resumen, importacion, listar, todas, buscar, ficha, documento, conteos, indice, estado: () => almacen.estado() };
}

// Los nombres de los tipos de productos.json; otro tipo se muestra como viene.
const TIPOS_DE_PRODUCTO = { producto: 'Productos', servicio: 'Servicios' };

// Lo que de una lista de documentos no entra en los montos, y por qué. Cada documento cae en uno solo:
//   otrasMonedas  de un tipo que suma, en otra moneda: [{ moneda, documentos }]
//   fueraDeSuma   de un tipo que no suma (guías, facturas de compra, tipos desconocidos): [{ tipo, nombre, documentos }]
function fueraDeLaSuma(documentos) {
  const monedas = new Map();
  const tipos = new Map();
  for (const d of documentos) {
    if (!tipoDe(d.tipo_dte).suma) {
      const clave = String(d.tipo_dte);
      if (!tipos.has(clave)) tipos.set(clave, { tipo: d.tipo_dte, nombre: tipoDe(d.tipo_dte).nombre ?? d.tipo_dte_nombre ?? null, documentos: 0 });
      tipos.get(clave).documentos += 1;
    } else if (monedaDe(d) !== 'CLP') {
      if (!monedas.has(monedaDe(d))) monedas.set(monedaDe(d), { moneda: monedaDe(d), documentos: 0 });
      monedas.get(monedaDe(d)).documentos += 1;
    }
  }
  const otrasMonedas = [...monedas.values()].sort((a, b) => comparar(a.moneda, b.moneda));
  const fueraDeSuma = [...tipos.values()].sort((a, b) => comparar(Number(a.tipo), Number(b.tipo)) || comparar(String(a.tipo), String(b.tipo)));
  const fuera = [...otrasMonedas, ...fueraDeSuma].reduce((suma, f) => suma + f.documentos, 0);
  return { fuera, otrasMonedas, fueraDeSuma };
}

// Una fila de ventas o compras: el documento, con su contraparte ya resuelta, su total y si entra en la suma.
function filaDeDocumento(d) {
  const total = typeof d.totales?.total === 'number' ? d.totales.total : null;
  // totalConSigno: como cuenta en el neto (las notas de crédito, en negativo).
  // moneda: la que cuenta (analytics.monedaDe), así «PESO CL» se lee y se exporta como pesos.
  return { ...d, moneda: monedaDe(d), total, totalConSigno: total === null ? null : tipoDe(d.tipo_dte).signo * total, enSuma: entraEnLaSuma(d) };
}

// Una página de documentos de una ficha, con las filas como las de la lista.
function filasPaginadas(ordenados, params) {
  const pagina = paginar(ordenados, params);
  return { ...pagina, filas: pagina.filas.map(filaDeDocumento) };
}
