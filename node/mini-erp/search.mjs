// El buscador del Mini ERP: un índice de lo que se puede encontrar (clientes, proveedores, productos y
// documentos) y la búsqueda sobre él. Puro: recibe las listas ya leídas y no toca el disco, el reloj
// ni el almacén. Lo arma queries.mjs una vez por importación; /buscar y el diálogo de ui.js lo usan.
//
// La consulta nunca se convierte en una expresión regular: se compara como texto con indexOf, así un
// «.*», un «(» o un «\» son lo que parecen y no pueden colgar el proceso.

// Lo más largo que se mira de una consulta. Una consulta más larga no encuentra nada que la corta no
// encuentre, y así una de 100.000 caracteres cuesta lo mismo que una normal.
export const LARGO_MAXIMO = 200;
export const TOPE_POR_OMISION = 5;
const TOPE_MAXIMO = 50;

const GRUPOS = [
  { grupo: 'clientes', titulo: 'Clientes' },
  { grupo: 'proveedores', titulo: 'Proveedores' },
  { grupo: 'productos', titulo: 'Productos' },
  { grupo: 'ventas', titulo: 'Ventas' },
  { grupo: 'compras', titulo: 'Compras' },
];

const MARCAS_DIACRITICAS = /\p{M}/u;
const ESPACIO = /\s/u;
const DIGITO = /[0-9]/;
const ES_DIGITO_VERIFICADOR = /[0-9kK]/;

// Un texto en la forma en que se compara, y de qué carácter del original salió cada carácter de la
// forma normal (para marcar la coincidencia sobre el texto que se muestra).
//
// Minúsculas y sin tildes («Ñandú» → «nandu»). El punto y el guion entre dígitos se quitan, para que
// un RUT con o sin puntos y guion, y un número con separador de miles, se escriban igual
// («22.222.222-2» → «222222222», «11.111.111-K» → «11111111k»). Los espacios seguidos cuentan como uno
// y los de los bordes no cuentan.
function normalConMapa(valor) {
  const original = valor === null || valor === undefined ? '' : String(valor);
  let normal = '';
  const mapa = [];
  let espacioPendiente = false;
  for (let i = 0; i < original.length; i += 1) {
    const caracter = original[i];
    if ((caracter === '.' || caracter === '-') && DIGITO.test(original[i - 1] ?? '') && ES_DIGITO_VERIFICADOR.test(original[i + 1] ?? '')) continue;
    if (ESPACIO.test(caracter)) {
      espacioPendiente = normal.length > 0;
      continue;
    }
    // Una letra puede descomponerse en varias (é → e + tilde): todas apuntan al mismo carácter.
    const partes = caracter.normalize('NFD').toLowerCase();
    for (const parte of partes) {
      if (MARCAS_DIACRITICAS.test(parte)) continue;
      if (espacioPendiente) {
        normal += ' ';
        mapa.push(i);
        espacioPendiente = false;
      }
      normal += parte;
      mapa.push(i);
    }
  }
  return { original, normal, mapa };
}

export const normalizar = (texto) => normalConMapa(texto).normal;

// Lo que llegue (la lista del JSON, el JSON entero con items, o nada) a una lista.
const listaDe = (valor) => (Array.isArray(valor) ? valor : Array.isArray(valor?.items) ? valor.items : []);
const texto = (valor) => (valor === null || valor === undefined ? '' : String(valor));
const cuantos = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;
// AAAA-MM-DD a DD-MM-AAAA cortando el texto: sin Date, sin zona horaria. Otra forma se muestra tal cual.
const fechaCorta = (valor) => {
  const fecha = texto(valor);
  return /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? `${fecha.slice(8, 10)}-${fecha.slice(5, 7)}-${fecha.slice(0, 4)}` : fecha;
};

// Un campo donde se busca. `donde` dice en qué parte del resultado se marca: 'texto', 'detalle', o
// 'alias' (un nombre que no se muestra hasta que coincide; entonces pasa al detalle).
const campo = (donde, valor) => ({ donde, ...normalConMapa(valor) });

// La dirección de la ficha de un cliente, un proveedor o un producto, o null si esa clave no tiene ficha.
// Por omisión, la clave codificada; el ERP le pasa la regla de sus fichas (views/records.mjs, hrefDeFicha),
// así el buscador no enlaza a una ficha que app.mjs respondería con 404 (un código con / o ..).
const enlacePorOmision = (cual, clave) => `/${cual}/${encodeURIComponent(clave)}`;

function entradaDeContraparte(c, cual, enlace) {
  const rut = texto(c.rut);
  const documentos = Number.isInteger(c.cantidad_documentos) ? ` · ${cuantos(c.cantidad_documentos, 'documento', 'documentos')}` : '';
  return {
    texto: texto(c.razon_social) || rut,
    detalle: `${rut}${documentos}`,
    href: enlace(cual, rut),
    campos: [campo('texto', texto(c.razon_social) || rut), campo('detalle', `${rut}${documentos}`)],
  };
}

function entradaDeProducto(p, enlace) {
  const nombre = texto(p.nombre);
  const codigo = texto(p.codigo);
  const alias = listaDe(p.alias).map(texto).filter((a) => a && a !== nombre);
  return {
    texto: nombre || codigo,
    detalle: codigo,
    href: enlace('productos', codigo),
    campos: [campo('texto', nombre || codigo), campo('detalle', codigo), ...alias.map((a) => ({ ...campo('alias', a), alias: a }))],
  };
}

function entradaDeDocumento(d, ruta, lado) {
  const nombre = texto(d.tipo_dte_nombre) || `Documento tipo ${texto(d.tipo_dte)}`;
  const titulo = `${nombre} N° ${texto(d.folio)}`;
  const parte = d?.[lado] ?? {};
  const detalle = [texto(parte.razon_social), fechaCorta(d.fecha_emision)].filter(Boolean).join(' · ');
  return {
    texto: titulo,
    detalle,
    href: `${ruta}/${encodeURIComponent(texto(d.id))}`,
    campos: [campo('texto', titulo), campo('detalle', detalle)],
  };
}

// Lo más nuevo primero, como las listas: con muchos documentos que calzan, se ven los recientes.
const masNuevoPrimero = (items) =>
  [...items].sort((a, b) => texto(b?.fecha_emision).localeCompare(texto(a?.fecha_emision)) || (Number(b?.folio) || 0) - (Number(a?.folio) || 0));

// Solo lo que tiene la clave de su página (RUT, código o id): sin ella, el resultado no lleva a ningún lado.
const conClave = (valor, clave) => listaDe(valor).filter((item) => item !== null && typeof item === 'object' && texto(item[clave]) !== '');

// El índice: por grupo, cada cosa que se puede encontrar con su texto ya normalizado. Se arma una vez.
// datos: { clientes, proveedores, productos, ventas, compras }, cada uno la lista de items o el JSON.
// enlace: (cual, clave) → la dirección de la ficha, o null si no tiene; sin ficha, el resultado se
// encuentra igual y va sin enlace.
export function armarIndiceDeBusqueda(datos = {}, { enlace = enlacePorOmision } = {}) {
  const entradas = {
    clientes: conClave(datos.clientes, 'rut').map((c) => entradaDeContraparte(c, 'clientes', enlace)),
    proveedores: conClave(datos.proveedores, 'rut').map((c) => entradaDeContraparte(c, 'proveedores', enlace)),
    productos: conClave(datos.productos, 'codigo').map((p) => entradaDeProducto(p, enlace)),
    ventas: masNuevoPrimero(conClave(datos.ventas, 'id')).map((d) => entradaDeDocumento(d, '/ventas', 'receptor')),
    compras: masNuevoPrimero(conClave(datos.compras, 'id')).map((d) => entradaDeDocumento(d, '/compras', 'emisor')),
  };
  return { grupos: GRUPOS.map(({ grupo, titulo }) => ({ grupo, titulo, entradas: entradas[grupo] })) };
}

// Dónde empieza una palabra: al principio o después de algo que no es letra ni dígito.
const LETRA_O_DIGITO = /[\p{L}\p{N}]/u;
const empiezaPalabra = (normal, en) => en === 0 || !LETRA_O_DIGITO.test(normal[en - 1]);

// Cómo calza una consulta con un campo: la frase entera (mejor si al principio, o al principio de una
// palabra), o todas sus palabras en cualquier orden. Devuelve el puntaje (más bajo es mejor) y el
// tramo del original a marcar, o null.
function calce(consulta, palabras, c) {
  const en = c.normal.indexOf(consulta);
  if (en >= 0) {
    const puntaje = c.normal === consulta ? 0 : en === 0 ? 1 : empiezaPalabra(c.normal, en) ? 2 : 3;
    return { puntaje, tramo: tramoOriginal(c, en, en + consulta.length) };
  }
  if (palabras.length < 2 || !palabras.every((p) => c.normal.includes(p))) return null;
  const primera = c.normal.indexOf(palabras[0]);
  return { puntaje: 4, tramo: tramoOriginal(c, primera, primera + palabras[0].length) };
}

// Del tramo [inicio, fin) de la forma normal al tramo del texto original.
const tramoOriginal = (c, inicio, fin) => [c.mapa[inicio], c.mapa[fin - 1] + 1];

// Lo que se muestra de una entrada que calzó: el detalle de un producto encontrado por un alias lo
// nombra, con el tramo marcado.
function resultado(entrada, mejor) {
  const base = { texto: entrada.texto, detalle: entrada.detalle, href: entrada.href, coincidencia: null, coincidenciaDetalle: null };
  if (mejor.campo.donde === 'texto') return { ...base, coincidencia: mejor.tramo };
  if (mejor.campo.donde === 'detalle') return { ...base, coincidenciaDetalle: mejor.tramo };
  const prefijo = `${entrada.detalle ? `${entrada.detalle} · ` : ''}también «`;
  return {
    ...base,
    detalle: `${prefijo}${mejor.campo.alias}»`,
    coincidenciaDetalle: [prefijo.length + mejor.tramo[0], prefijo.length + mejor.tramo[1]],
  };
}

const topeValido = (tope) => {
  const numero = Math.trunc(Number(tope));
  return Number.isFinite(numero) && numero >= 1 ? Math.min(numero, TOPE_MAXIMO) : TOPE_POR_OMISION;
};

// Busca q en el índice. Devuelve { q, grupos:[{ grupo, titulo, total, resultados:[{ texto, detalle,
// href, coincidencia, coincidenciaDetalle }] }], total }. `coincidencia` es el tramo [inicio, fin) del
// texto que calzó, o null si calzó el detalle (y entonces lo dice `coincidenciaDetalle`). Solo vienen
// los grupos con algo; `total` cuenta todo lo que calzó, aunque el tope deje ver menos.
export function buscar(indice, q, { tope = TOPE_POR_OMISION } = {}) {
  const consultaOriginal = texto(q).trim().slice(0, LARGO_MAXIMO);
  const consulta = normalizar(consultaOriginal);
  const respuesta = { q: consultaOriginal, grupos: [], total: 0 };
  if (!consulta || !Array.isArray(indice?.grupos)) return respuesta;
  const palabras = [...new Set(consulta.split(' ').filter(Boolean))];
  const maximo = topeValido(tope);

  for (const { grupo, titulo, entradas } of indice.grupos) {
    const calzan = [];
    entradas.forEach((entrada, orden) => {
      let mejor = null;
      for (const c of entrada.campos) {
        const encontrado = calce(consulta, palabras, c);
        if (encontrado && (!mejor || encontrado.puntaje < mejor.puntaje)) mejor = { ...encontrado, campo: c };
      }
      if (mejor) calzan.push({ entrada, mejor, orden });
    });
    if (calzan.length === 0) continue;
    // Lo que calza mejor primero; a igual calce, el orden del índice (estable).
    calzan.sort((a, b) => a.mejor.puntaje - b.mejor.puntaje || a.orden - b.orden);
    respuesta.grupos.push({ grupo, titulo, total: calzan.length, resultados: calzan.slice(0, maximo).map(({ entrada, mejor }) => resultado(entrada, mejor)) });
    respuesta.total += calzan.length;
  }
  return respuesta;
}
