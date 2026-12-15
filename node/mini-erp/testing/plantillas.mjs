// La guarda G8 por dentro: lee el fuente de views/ y dice qué interpolación de una plantilla de HTML no
// pasa por `escapar`. Es solo para las pruebas (escape.test.mjs): no hace falta para integrar.
//
// Sin dependencias, como el resto del ejemplo: un tokenizador y un analizador de la parte de JavaScript que
// usan las vistas. Lo que no entiende lo dice con un error en vez de saltárselo: una guarda que se salta lo
// que no lee no cuida nada.
//
// La regla. Cada ${…} de una plantilla de HTML (una plantilla con < o > en su texto) tiene que ser:
//   (a) una llamada a una función que escapa: `escapar`, o `numero`, que solo devuelve cifras (lo prueba
//       escape.test.mjs), o una de views/ cuyos `return` son, todos, seguros (se deduce leyéndola);
//   (b) un trozo de HTML que armó una vista: un nombre que termina en Html. Ese nombre se revisa donde nace:
//       la variable donde se le asigna, y el parámetro en cada llamada a su función;
//   (c) un literal, una cuenta (un número o un booleano no pueden traer HTML) o una constante del módulo en
//       MAYÚSCULAS hecha solo de literales.
// Y lo que combina seguros es seguro: `a ? b : c`, `a || b`, `a + b`, una plantilla dentro de otra, una
// lista de seguros y `lista.map(f).join(…)` con un `f` cuyos `return` son seguros.
//
// Además, nadie arma HTML sin plantilla: un `+` o una lista con un literal que trae < o > también exige
// que todo lo demás sea seguro.

// --- Tokens ---------------------------------------------------------------------------------------------

// Después de estas palabras, una / abre una expresión regular; después de un nombre, es una división.
const ANTES_DE_REGEX = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
// Los signos, del más largo al más corto: se toma el más largo que calza.
const SIGNOS = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '**', '<<', '>>', '{', '}', '(', ')', '[', ']', ';', ',', '<', '>', '+', '-', '*', '/', '%', '&', '|', '^', '!', '~', '?', ':', '=', '.', '@', '#'];
const NOMBRE = /[\p{ID_Start}$_][\p{ID_Continue}$‌‍]*/uy;
const NUMERO = /(?:0[xXbBoO][\da-fA-F_]+|(?:\d[\d_]*)?\.?\d[\d_]*(?:[eE][+-]?\d+)?)n?/y;

export class ErrorDeLectura extends Error {}

// Los tokens de `fuente` desde `desde`. Con `enPlantilla`, para en la } que cierra el ${ y devuelve dónde.
// Cada token: { tipo: 'nombre' | 'numero' | 'cadena' | 'regex' | 'signo' | 'plantilla', valor, inicio }.
// Una plantilla trae sus textos y sus expresiones, cada una con sus propios tokens.
export function tokenizar(fuente, desde = 0, enPlantilla = false) {
  const tokens = [];
  let i = desde;
  let llaves = 0;
  const falla = (que) => {
    throw new ErrorDeLectura(`${que} en la posición ${i}`);
  };
  while (i < fuente.length) {
    const c = fuente[i];
    if (/\s/u.test(c)) {
      i++;
      continue;
    }
    if (fuente.startsWith('//', i)) {
      const fin = fuente.indexOf('\n', i);
      i = fin === -1 ? fuente.length : fin;
      continue;
    }
    if (fuente.startsWith('/*', i)) {
      const fin = fuente.indexOf('*/', i + 2);
      if (fin === -1) falla('un comentario sin cerrar');
      i = fin + 2;
      continue;
    }
    if (c === '`') {
      const plantilla = leerPlantilla(fuente, i);
      tokens.push(plantilla.token);
      i = plantilla.fin;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let valor = '';
      while (j < fuente.length && fuente[j] !== c) {
        if (fuente[j] === '\n') falla('una cadena sin cerrar');
        if (fuente[j] === '\\') {
          valor += fuente.slice(j, j + 2);
          j += 2;
        } else valor += fuente[j++];
      }
      if (j >= fuente.length) falla('una cadena sin cerrar');
      tokens.push({ tipo: 'cadena', valor, inicio: i });
      i = j + 1;
      continue;
    }
    NOMBRE.lastIndex = i;
    const nombre = NOMBRE.exec(fuente);
    if (nombre) {
      tokens.push({ tipo: 'nombre', valor: nombre[0], inicio: i });
      i += nombre[0].length;
      continue;
    }
    NUMERO.lastIndex = i;
    const numero = /[\d.]/.test(c) ? NUMERO.exec(fuente) : null;
    if (numero && /\d/.test(numero[0])) {
      tokens.push({ tipo: 'numero', valor: numero[0], inicio: i });
      i += numero[0].length;
      continue;
    }
    if (c === '/' && esperaValor(tokens.at(-1))) {
      let j = i + 1;
      let enClase = false;
      while (j < fuente.length && (enClase || fuente[j] !== '/')) {
        if (fuente[j] === '\n') falla('una expresión regular sin cerrar');
        if (fuente[j] === '\\') j++;
        else if (fuente[j] === '[') enClase = true;
        else if (fuente[j] === ']') enClase = false;
        j++;
      }
      j++;
      while (/[a-z]/.test(fuente[j] ?? '')) j++;
      tokens.push({ tipo: 'regex', valor: fuente.slice(i, j), inicio: i });
      i = j;
      continue;
    }
    // ?. seguido de una cifra es un ? y un número (a?.5:1).
    const signo = SIGNOS.find((s) => fuente.startsWith(s, i) && !(s === '?.' && /\d/.test(fuente[i + 2] ?? '')));
    if (!signo) falla(`un carácter que no se entiende (${JSON.stringify(c)})`);
    if (enPlantilla && signo === '}' && llaves === 0) return { tokens, fin: i + 1 };
    if (signo === '{') llaves++;
    if (signo === '}') llaves--;
    tokens.push({ tipo: 'signo', valor: signo, inicio: i });
    i += signo.length;
  }
  if (enPlantilla) falla('un ${ sin cerrar');
  return { tokens, fin: i };
}

// Si lo que sigue a `anterior` empieza un valor (y entonces una / abre una expresión regular).
function esperaValor(anterior) {
  if (!anterior) return true;
  if (anterior.tipo === 'signo') return ![')', ']', '}'].includes(anterior.valor);
  if (anterior.tipo === 'nombre') return ANTES_DE_REGEX.has(anterior.valor);
  return false;
}

function leerPlantilla(fuente, inicio) {
  const textos = [];
  const expresiones = [];
  let texto = '';
  let i = inicio + 1;
  while (i < fuente.length) {
    if (fuente[i] === '\\') {
      texto += fuente.slice(i, i + 2);
      i += 2;
    } else if (fuente[i] === '`') {
      textos.push(texto);
      return { token: { tipo: 'plantilla', textos, expresiones, inicio }, fin: i + 1 };
    } else if (fuente.startsWith('${', i)) {
      textos.push(texto);
      texto = '';
      const { tokens, fin } = tokenizar(fuente, i + 2, true);
      expresiones.push({ tokens, inicio: i + 2 });
      i = fin;
    } else texto += fuente[i++];
  }
  throw new ErrorDeLectura(`una plantilla sin cerrar en la posición ${inicio}`);
}

// --- Árbol ----------------------------------------------------------------------------------------------

// La precedencia de cada operador binario (más alto, más fuerte). La asignación y el ?: se leen aparte.
const BINARIOS = {
  '??': 4, '||': 4, '&&': 5, '|': 6, '^': 7, '&': 8,
  '==': 9, '!=': 9, '===': 9, '!==': 9,
  '<': 10, '>': 10, '<=': 10, '>=': 10, instanceof: 10, in: 10,
  '<<': 11, '>>': 11, '>>>': 11, '+': 12, '-': 12, '*': 13, '/': 13, '%': 13, '**': 14,
};
const ASIGNACIONES = new Set(['=', '+=', '-=', '*=', '/=', '%=', '**=', '<<=', '>>=', '>>>=', '&=', '|=', '^=', '&&=', '||=', '??=']);
const UNARIOS = new Set(['!', '-', '+', '~', 'typeof', 'void', 'delete', 'await']);

class Lector {
  constructor(tokens) {
    this.tokens = tokens;
    this.i = 0;
  }

  get actual() {
    return this.tokens[this.i];
  }

  es(valor, desplazamiento = 0) {
    const t = this.tokens[this.i + desplazamiento];
    return t !== undefined && (t.tipo === 'signo' || t.tipo === 'nombre') && t.valor === valor;
  }

  tomar(valor) {
    if (!this.es(valor)) this.falla(`se esperaba «${valor}»`);
    return this.tokens[this.i++];
  }

  quizas(valor) {
    if (!this.es(valor)) return false;
    this.i++;
    return true;
  }

  falla(que) {
    const t = this.actual;
    throw new ErrorDeLectura(`${que}${t ? `, y vino «${t.valor}»` : ' al final'}`, { cause: t?.inicio });
  }

  // --- Sentencias ---

  programa() {
    const cuerpo = [];
    while (this.actual) cuerpo.push(this.sentencia());
    return cuerpo;
  }

  bloque() {
    const inicio = this.tomar('{').inicio;
    const cuerpo = [];
    while (!this.es('}')) {
      if (!this.actual) this.falla('se esperaba «}»');
      cuerpo.push(this.sentencia());
    }
    this.i++;
    return { t: 'bloque', cuerpo, inicio };
  }

  sentencia() {
    const t = this.actual;
    const inicio = t.inicio;
    if (this.es(';')) {
      this.i++;
      return { t: 'vacia', inicio };
    }
    if (this.es('{')) return this.bloque();
    if (this.es('import') && !this.es('(', 1)) {
      // import … from '…': revisarVistas lee sus nombres de los tokens (los importados de otra vista).
      const desde = this.i;
      while (!this.es(';')) {
        if (!this.actual) this.falla('un import sin ;');
        this.i++;
      }
      this.i++;
      return { t: 'import', tokens: this.tokens.slice(desde, this.i), inicio };
    }
    if (this.es('export')) {
      this.i++;
      if (this.es('{') || this.es('*')) {
        while (!this.es(';')) {
          if (!this.actual) this.falla('un export sin ;');
          this.i++;
        }
        this.i++;
        return { t: 'vacia', inicio };
      }
      if (this.es('default')) this.falla('un export default');
      return { ...this.sentencia(), exportada: true };
    }
    if (this.es('async') && this.es('function', 1)) {
      this.i++;
      return this.sentencia();
    }
    if (this.es('function')) {
      const funcion = this.funcion();
      if (!funcion.nombre) this.falla('una función declarada sin nombre');
      return { t: 'declaracionDeFuncion', funcion, inicio };
    }
    if (this.es('const') || this.es('let') || this.es('var')) {
      const declaracion = this.declaracion();
      this.quizas(';');
      return declaracion;
    }
    if (this.es('return')) {
      this.i++;
      const valor = this.es(';') || this.es('}') ? null : this.expresion();
      this.quizas(';');
      return { t: 'return', valor, inicio };
    }
    if (this.es('throw')) {
      this.i++;
      const valor = this.expresion();
      this.quizas(';');
      return { t: 'throw', valor, inicio };
    }
    if (this.es('if')) {
      this.i++;
      this.tomar('(');
      const prueba = this.expresion();
      this.tomar(')');
      const si = this.sentencia();
      const no = this.quizas('else') ? this.sentencia() : null;
      return { t: 'if', prueba, si, no, inicio };
    }
    if (this.es('for')) {
      this.i++;
      this.tomar('(');
      let cabeza;
      if ((this.es('const') || this.es('let') || this.es('var')) && this.esForOf()) {
        this.i++;
        const patron = this.patron();
        this.i++; // of | in
        cabeza = { t: 'forOf', patron, sobre: this.expresion() };
      } else {
        const inicial = this.es(';') ? null : this.es('const') || this.es('let') || this.es('var') ? this.declaracion() : this.expresion();
        this.tomar(';');
        const prueba = this.es(';') ? null : this.expresion();
        this.tomar(';');
        const paso = this.es(')') ? null : this.expresion();
        cabeza = { t: 'forClasico', inicial, prueba, paso };
      }
      this.tomar(')');
      return { t: 'for', cabeza, cuerpo: this.sentencia(), inicio };
    }
    if (this.es('while')) {
      this.i++;
      this.tomar('(');
      const prueba = this.expresion();
      this.tomar(')');
      return { t: 'while', prueba, cuerpo: this.sentencia(), inicio };
    }
    if (this.es('try')) {
      this.i++;
      const intento = this.bloque();
      let parametro = null;
      let atrapa = null;
      if (this.quizas('catch')) {
        if (this.quizas('(')) {
          parametro = this.patron();
          this.tomar(')');
        }
        atrapa = this.bloque();
      }
      const finalmente = this.quizas('finally') ? this.bloque() : null;
      return { t: 'try', intento, parametro, atrapa, finalmente, inicio };
    }
    if (this.es('break') || this.es('continue')) {
      this.i++;
      this.quizas(';');
      return { t: 'vacia', inicio };
    }
    if (['switch', 'class', 'with', 'do'].includes(t.valor) && t.tipo === 'nombre') this.falla(`«${t.valor}», que la guarda no lee todavía`);
    const valor = this.expresion();
    this.quizas(';');
    return { t: 'expresion', valor, inicio };
  }

  // Si el for que empieza acá es un for (const x of …).
  esForOf() {
    let nivel = 0;
    for (let j = this.i + 1; j < this.tokens.length; j++) {
      const t = this.tokens[j];
      if (t.tipo === 'signo' && ['(', '[', '{'].includes(t.valor)) nivel++;
      else if (t.tipo === 'signo' && [')', ']', '}'].includes(t.valor)) nivel--;
      if (nivel === 0 && t.tipo === 'nombre' && (t.valor === 'of' || t.valor === 'in')) return true;
      if (nivel < 0 || (nivel === 0 && t.valor === ';') || (nivel === 0 && t.valor === '=')) return false;
    }
    return false;
  }

  declaracion() {
    const clase = this.actual.valor;
    const inicio = this.actual.inicio;
    this.i++;
    const declaradores = [];
    do {
      const patron = this.patron();
      const valor = this.quizas('=') ? this.asignacion() : null;
      declaradores.push({ patron, valor });
    } while (this.quizas(','));
    return { t: 'declaracion', clase, declaradores, inicio };
  }

  // Un patrón de enlace: un nombre, { … } o [ … ], cada parte con su valor por omisión.
  patron() {
    const t = this.actual;
    if (t?.tipo === 'nombre') {
      this.i++;
      return { t: 'nombre', nombre: t.valor, inicio: t.inicio };
    }
    if (this.quizas('{')) {
      const propiedades = [];
      while (!this.quizas('}')) {
        if (this.quizas('...')) propiedades.push({ resto: this.patron() });
        else {
          const clave = this.claveDePropiedad();
          let valor;
          if (this.quizas(':')) valor = this.patron();
          else {
            if (clave.computada) this.falla('una clave computada sin valor');
            valor = { t: 'nombre', nombre: clave.nombre, inicio: clave.inicio };
          }
          const omision = this.quizas('=') ? this.asignacion() : null;
          propiedades.push({ clave, valor, omision });
        }
        if (!this.es('}')) this.tomar(',');
      }
      return { t: 'patronObjeto', propiedades, inicio: t.inicio };
    }
    if (this.quizas('[')) {
      const elementos = [];
      while (!this.quizas(']')) {
        if (this.es(',')) elementos.push(null);
        else if (this.quizas('...')) elementos.push({ resto: this.patron() });
        else elementos.push({ valor: this.patron(), omision: this.quizas('=') ? this.asignacion() : null });
        if (!this.es(']')) this.tomar(',');
      }
      return { t: 'patronLista', elementos, inicio: t.inicio };
    }
    return this.falla('se esperaba un nombre o un patrón');
  }

  claveDePropiedad() {
    const t = this.actual;
    if (this.quizas('[')) {
      const expresion = this.asignacion();
      this.tomar(']');
      return { computada: expresion, inicio: t.inicio };
    }
    if (t && ['nombre', 'cadena', 'numero'].includes(t.tipo)) {
      this.i++;
      return { nombre: t.valor, inicio: t.inicio };
    }
    return this.falla('se esperaba la clave de una propiedad');
  }

  // function [nombre](parámetros) { … }
  funcion() {
    const inicio = this.tomar('function').inicio;
    this.quizas('*');
    const nombre = this.actual?.tipo === 'nombre' && !this.es('(') ? this.tokens[this.i++].valor : null;
    return { t: 'funcion', nombre, parametros: this.parametros(), cuerpo: this.bloque(), inicio };
  }

  parametros() {
    this.tomar('(');
    const lista = [];
    while (!this.quizas(')')) {
      if (this.quizas('...')) lista.push({ resto: this.patron() });
      else lista.push({ valor: this.patron(), omision: this.quizas('=') ? this.asignacion() : null });
      if (!this.es(')')) this.tomar(',');
    }
    return lista;
  }

  // --- Expresiones ---

  expresion() {
    const primera = this.asignacion();
    if (!this.es(',')) return primera;
    const lista = [primera];
    while (this.quizas(',')) lista.push(this.asignacion());
    return { t: 'secuencia', lista, inicio: primera.inicio };
  }

  asignacion() {
    if (this.esFlecha()) return this.flecha();
    const izquierda = this.condicional();
    const t = this.actual;
    if (t?.tipo === 'signo' && ASIGNACIONES.has(t.valor)) {
      this.i++;
      return { t: 'asignacion', operador: t.valor, destino: izquierda, valor: this.asignacion(), inicio: izquierda.inicio };
    }
    return izquierda;
  }

  // Si lo que sigue es una función flecha: x => …, (…) => … o async (…) => ….
  esFlecha() {
    let j = this.i;
    if (this.tokens[j]?.valor === 'async' && this.tokens[j + 1] && (this.tokens[j + 1].valor === '(' || this.tokens[j + 1].tipo === 'nombre')) j++;
    const t = this.tokens[j];
    if (t?.tipo === 'nombre') return this.tokens[j + 1]?.valor === '=>';
    if (t?.valor !== '(' || t.tipo !== 'signo') return false;
    let nivel = 0;
    for (; j < this.tokens.length; j++) {
      const u = this.tokens[j];
      if (u.tipo !== 'signo') continue;
      if (['(', '[', '{'].includes(u.valor)) nivel++;
      else if ([')', ']', '}'].includes(u.valor) && --nivel === 0) return this.tokens[j + 1]?.valor === '=>';
    }
    return false;
  }

  flecha() {
    const inicio = this.actual.inicio;
    if (this.es('async')) this.i++;
    const parametros = this.es('(') ? this.parametros() : [{ valor: this.patron(), omision: null }];
    this.tomar('=>');
    const cuerpo = this.es('{') ? this.bloque() : this.asignacion();
    return { t: 'funcion', nombre: null, parametros, cuerpo, flecha: true, inicio };
  }

  condicional() {
    const prueba = this.binario(0);
    if (!this.quizas('?')) return prueba;
    const si = this.asignacion();
    this.tomar(':');
    const no = this.asignacion();
    return { t: 'condicional', prueba, si, no, inicio: prueba.inicio };
  }

  binario(minimo) {
    let izquierda = this.unario();
    for (;;) {
      const t = this.actual;
      const precedencia = t && (t.tipo === 'signo' || t.tipo === 'nombre') ? BINARIOS[t.valor] : undefined;
      if (precedencia === undefined || precedencia <= minimo) return izquierda;
      this.i++;
      // ** asocia a la derecha; el resto, a la izquierda.
      const derecha = this.binario(t.valor === '**' ? precedencia - 1 : precedencia);
      izquierda = { t: 'binario', operador: t.valor, izquierda, derecha, inicio: izquierda.inicio };
    }
  }

  unario() {
    const t = this.actual;
    if (t && (t.tipo === 'signo' || t.tipo === 'nombre') && UNARIOS.has(t.valor)) {
      this.i++;
      return { t: 'unario', operador: t.valor, argumento: this.unario(), inicio: t.inicio };
    }
    if (this.es('++') || this.es('--')) {
      this.i++;
      return { t: 'actualizacion', argumento: this.unario(), inicio: t.inicio };
    }
    return this.sufijos(this.primario());
  }

  sufijos(nodo) {
    for (;;) {
      if (this.es('.') || (this.es('?.') && this.tokens[this.i + 1]?.tipo === 'nombre')) {
        const opcional = this.actual.valor === '?.';
        this.i++;
        const nombre = this.actual;
        if (nombre?.tipo !== 'nombre') this.falla('se esperaba el nombre de una propiedad');
        this.i++;
        nodo = { t: 'miembro', objeto: nodo, propiedad: nombre.valor, opcional, inicio: nodo.inicio };
      } else if (this.es('[') || (this.es('?.') && this.es('[', 1))) {
        if (this.es('?.')) this.i++;
        this.i++;
        const propiedad = this.expresion();
        this.tomar(']');
        nodo = { t: 'miembro', objeto: nodo, computada: propiedad, inicio: nodo.inicio };
      } else if (this.es('(') || (this.es('?.') && this.es('(', 1))) {
        if (this.es('?.')) this.i++;
        nodo = { t: 'llamada', funcion: nodo, argumentos: this.argumentos(), inicio: nodo.inicio };
      } else if (this.actual?.tipo === 'plantilla') {
        nodo = { t: 'etiquetada', etiqueta: nodo, plantilla: this.primario(), inicio: nodo.inicio };
      } else if (this.es('++') || this.es('--')) {
        this.i++;
        nodo = { t: 'actualizacion', argumento: nodo, inicio: nodo.inicio };
      } else return nodo;
    }
  }

  argumentos() {
    this.tomar('(');
    const lista = [];
    while (!this.quizas(')')) {
      lista.push(this.quizas('...') ? { t: 'expandir', argumento: this.asignacion() } : this.asignacion());
      if (!this.es(')')) this.tomar(',');
    }
    return lista;
  }

  primario() {
    const t = this.actual;
    if (!t) return this.falla('se esperaba un valor');
    if (t.tipo === 'cadena' || t.tipo === 'numero' || t.tipo === 'regex') {
      this.i++;
      return { t: 'literal', tipo: t.tipo, valor: t.valor, inicio: t.inicio };
    }
    if (t.tipo === 'plantilla') {
      this.i++;
      const expresiones = t.expresiones.map((e) => {
        const lector = new Lector(e.tokens);
        if (e.tokens.length === 0) lector.falla('un ${} vacío');
        const nodo = lector.expresion();
        if (lector.actual) lector.falla('sobra algo dentro de ${…}');
        return nodo;
      });
      return { t: 'plantilla', textos: t.textos, expresiones, inicio: t.inicio };
    }
    if (t.tipo === 'nombre') {
      if (t.valor === 'function') return this.funcion();
      if (t.valor === 'new') {
        this.i++;
        let constructor = this.primario();
        while (this.es('.')) {
          this.i++;
          constructor = { t: 'miembro', objeto: constructor, propiedad: this.tokens[this.i++].valor, inicio: constructor.inicio };
        }
        const argumentos = this.es('(') ? this.argumentos() : [];
        return { t: 'nuevo', constructor, argumentos, inicio: t.inicio };
      }
      if (['true', 'false', 'null', 'this'].includes(t.valor)) {
        this.i++;
        return { t: 'literal', tipo: 'palabra', valor: t.valor, inicio: t.inicio };
      }
      this.i++;
      return { t: 'nombre', nombre: t.valor, inicio: t.inicio };
    }
    if (this.quizas('(')) {
      const dentro = this.expresion();
      this.tomar(')');
      return dentro;
    }
    if (this.quizas('[')) {
      const elementos = [];
      while (!this.quizas(']')) {
        if (this.es(',')) elementos.push({ t: 'literal', tipo: 'palabra', valor: 'undefined', inicio: this.actual.inicio });
        else elementos.push(this.quizas('...') ? { t: 'expandir', argumento: this.asignacion() } : this.asignacion());
        if (!this.es(']')) this.tomar(',');
      }
      return { t: 'lista', elementos, inicio: t.inicio };
    }
    if (this.quizas('{')) {
      const propiedades = [];
      while (!this.quizas('}')) {
        if (this.quizas('...')) propiedades.push({ expandir: this.asignacion() });
        else {
          const clave = this.claveDePropiedad();
          if (this.es('(')) {
            const inicio = this.actual.inicio;
            propiedades.push({ clave, valor: { t: 'funcion', nombre: clave.nombre ?? null, parametros: this.parametros(), cuerpo: this.bloque(), inicio } });
          } else if (this.quizas(':')) propiedades.push({ clave, valor: this.asignacion() });
          else {
            if (clave.computada || !/^[\p{ID_Start}$_]/u.test(clave.nombre)) this.falla('una propiedad abreviada que no es un nombre');
            propiedades.push({ clave, valor: { t: 'nombre', nombre: clave.nombre, inicio: clave.inicio } });
          }
        }
        if (!this.es('}')) this.tomar(',');
      }
      return { t: 'objeto', propiedades, inicio: t.inicio };
    }
    return this.falla('se esperaba un valor');
  }
}

// El árbol de un módulo entero. Lanza ErrorDeLectura con la línea si algo no se entiende.
export function leerModulo(fuente) {
  try {
    const lector = new Lector(tokenizar(fuente).tokens);
    return lector.programa();
  } catch (error) {
    if (error instanceof ErrorDeLectura) {
      const posicion = typeof error.cause === 'number' ? error.cause : Number(/posición (\d+)/.exec(error.message)?.[1] ?? 0);
      throw new ErrorDeLectura(`línea ${lineaDe(fuente, posicion)}: ${error.message}`);
    }
    throw error;
  }
}

const lineaDe = (fuente, posicion) => fuente.slice(0, posicion).split('\n').length;

// --- Recorrer el árbol ----------------------------------------------------------------------------------

// Cada nodo hijo de `nodo` (expresiones, sentencias, patrones y valores por omisión).
function* hijos(nodo) {
  if (nodo === null || typeof nodo !== 'object') return;
  if (Array.isArray(nodo)) {
    for (const n of nodo) yield* hijos(n);
    return;
  }
  if (typeof nodo.t === 'string') {
    yield nodo;
    return;
  }
  // Partes sin tipo propio: { clave, valor }, { resto }, { expandir }, cabezas de for.
  for (const valor of Object.values(nodo)) yield* hijos(valor);
}

// Los `return` de una función, sin entrar en las funciones que tiene adentro.
function* returnsDe(funcion) {
  if (funcion.cuerpo.t !== 'bloque') {
    yield funcion.cuerpo;
    return;
  }
  const pila = [funcion.cuerpo];
  while (pila.length > 0) {
    const nodo = pila.pop();
    if (nodo.t === 'return') yield nodo.valor ?? { t: 'literal', tipo: 'palabra', valor: 'undefined', inicio: nodo.inicio };
    for (const clave of Object.keys(nodo)) {
      if (clave === 't' || clave === 'inicio') continue;
      for (const hijo of hijos(nodo[clave])) if (hijo.t !== 'funcion') pila.push(hijo);
    }
  }
}

// Los nombres que enlaza un patrón, con la clave de la que salen si es { clave: nombre }.
function* enlacesDe(patron, clave = null) {
  if (patron.t === 'nombre') yield { nombre: patron.nombre, clave, inicio: patron.inicio };
  else if (patron.t === 'patronObjeto') {
    for (const p of patron.propiedades) {
      if (p.resto) yield* enlacesDe(p.resto, '…');
      else yield* enlacesDe(p.valor, p.clave.computada ? '[…]' : p.clave.nombre);
    }
  } else if (patron.t === 'patronLista') {
    for (const e of patron.elementos) if (e) yield* enlacesDe(e.resto ?? e.valor, '[…]');
  }
}

// Los árboles ya leídos, por fuente: las pruebas revisan cientos de veces las mismas vistas con un solo
// cambio. Nadie modifica un árbol después de leerlo.
const ARBOLES = new Map();
function arbolDe(fuente) {
  if (!ARBOLES.has(fuente)) ARBOLES.set(fuente, leerModulo(fuente));
  return ARBOLES.get(fuente);
}

// --- La guarda ------------------------------------------------------------------------------------------

// Las funciones que escapan, aunque su fuente no lo muestre a la vista: escape.test.mjs prueba que lo hacen.
// Son las de views/layout.mjs; la guarda no deja que otra tome su nombre.
export const ESCAPADORES = new Set(['escapar', 'numero']);
// Lo que devuelve siempre un número o un booleano.
const SOLO_NUMEROS = new Set(['Number', 'Boolean', 'parseInt', 'parseFloat', 'isNaN', 'isFinite']);
const PALABRAS_SEGURAS = new Set(['undefined', 'NaN', 'Infinity']);
const ARITMETICOS = new Set(['-', '*', '/', '%', '**', '<<', '>>', '>>>', '&', '|', '^', '==', '!=', '===', '!==', '<', '>', '<=', '>=', 'instanceof', 'in']);
// Lo que devuelve elementos de la misma lista: si eran seguros, siguen siéndolo.
const DE_LISTA = new Set(['filter', 'slice', 'reverse', 'toReversed', 'toSorted', 'sort']);
// Lo que mete elementos en una lista, y desde qué argumento.
const METEN = { push: 0, unshift: 0, splice: 2, fill: 0, with: 1 };
export const esHtml = (nombre) => /Html$/.test(nombre);
const esConstante = (nombre) => /^[A-Z][A-Z0-9_]*$/.test(nombre);
// Una plantilla de HTML: su texto trae < o >. Un literal con < o > es un trozo de HTML.
const conEtiqueta = (texto) => /[<>]/.test(texto);
const esTrozoDeHtml = (nodo) => (nodo.t === 'literal' && nodo.tipo === 'cadena' && conEtiqueta(nodo.valor)) || (nodo.t === 'plantilla' && nodo.textos.some(conEtiqueta));

// Si el ${…} número k de una plantilla de HTML es el valor de un atributo sin comillas (<a href=${x}>).
// escapar() cambia < > & " ' pero no los espacios: ahí un dato con «x onfocus=…» sumaría un atributo. Se
// recorre el texto de la plantilla hasta ese punto (lo interpolado antes cuenta como texto sin comillas, que es
// lo que deja escapar) viendo si se está dentro de una etiqueta y de unas comillas. Una plantilla que trae un
// > antes que cualquier < empieza dentro de una etiqueta (` data-x="…">`).
function valorSinComillas(textos, k) {
  const antes = textos.slice(0, k + 1).join('x');
  const toda = textos.join('x');
  const primerCierre = toda.indexOf('>');
  let enEtiqueta = primerCierre !== -1 && (toda.indexOf('<') === -1 || primerCierre < toda.indexOf('<'));
  let comilla = null;
  for (const c of antes) {
    if (comilla) {
      if (c === comilla) comilla = null;
    } else if (enEtiqueta) {
      if (c === '"' || c === "'") comilla = c;
      else if (c === '>') enEtiqueta = false;
    } else if (c === '<') enEtiqueta = true;
  }
  return enEtiqueta && comilla === null && /=\s*$/.test(antes);
}

// Revisa los módulos de views/: { 'views/x.mjs': fuente }. Devuelve { problemas, seguras, parametrosHtml,
// interpolaciones }: cada problema es { archivo, linea, motivo }, y una lista vacía es que todo pasa por
// escapar. `seguras` son las funciones que la guarda dedujo seguras y `parametrosHtml` las que reciben HTML,
// como 'views/x.mjs#nombre'; `interpolaciones`, cuántos ${…} de HTML revisó.
export function revisarVistas(fuentes) {
  const modulos = Object.entries(fuentes).map(([archivo, fuente]) => ({ archivo, fuente, arbol: arbolDe(fuente) }));
  const porArchivo = new Map(modulos.map((m) => [m.archivo, m]));
  const problemas = [];
  const anotar = (modulo, nodo, motivo) => problemas.push({ archivo: modulo.archivo, linea: lineaDe(modulo.fuente, nodo.inicio ?? 0), motivo });
  const agregar = (mapa, clave, valor) => mapa.set(clave, [...(mapa.get(clave) ?? []), valor]);

  // Lo que declara cada módulo, en cualquier nivel: sus funciones con nombre, sus constantes en mayúsculas
  // y los demás nombres (parámetros, variables, lo que se recorre). Un nombre declarado más de una vez en un
  // módulo cuenta como seguro solo si todas sus declaraciones lo son; y si en el mismo módulo es también otra
  // cosa (un parámetro, una variable), una llamada con ese nombre no se sabe qué llama: no es segura.
  for (const modulo of modulos) {
    modulo.funciones = new Map();
    modulo.constantes = new Map();
    modulo.otros = new Set();
    modulo.importados = new Map(); // nombre local → { archivo, nombre }
    for (const nodo of todos(modulo.arbol)) {
      if (nodo.t === 'declaracionDeFuncion') agregar(modulo.funciones, nodo.funcion.nombre, nodo.funcion);
      if (nodo.t === 'declaracion') {
        for (const { patron, valor } of nodo.declaradores) {
          if (patron.t === 'nombre' && valor?.t === 'funcion') agregar(modulo.funciones, patron.nombre, valor);
          else {
            for (const enlace of enlacesDe(patron)) {
              modulo.otros.add(enlace.nombre);
              if (patron.t === 'nombre' && esConstante(enlace.nombre)) agregar(modulo.constantes, enlace.nombre, nodo.clase === 'const' ? valor : null);
            }
          }
        }
      }
      if (nodo.t === 'funcion') for (const p of nodo.parametros) for (const enlace of enlacesDe(p.resto ?? p.valor)) modulo.otros.add(enlace.nombre);
      if (nodo.t === 'for' && nodo.cabeza.t === 'forOf') for (const enlace of enlacesDe(nodo.cabeza.patron)) modulo.otros.add(enlace.nombre);
      if (nodo.t === 'try' && nodo.parametro) for (const enlace of enlacesDe(nodo.parametro)) modulo.otros.add(enlace.nombre);
    }
    for (const nodo of modulo.arbol) {
      if (nodo.t !== 'import') continue;
      const origen = nodo.tokens.findLast((t) => t.tipo === 'cadena')?.valor ?? '';
      const archivo = origen.startsWith('./') ? `views/${origen.slice(2)}` : origen;
      for (const [, nombre, local] of nodo.tokens.map((t) => t.valor).join(' ').matchAll(/([\p{ID_Start}$_][\p{ID_Continue}$]*)(?:\s+as\s+([\p{ID_Start}$_][\p{ID_Continue}$]*))?/gu)) {
        if (['import', 'from', 'as'].includes(nombre)) continue;
        modulo.importados.set(local ?? nombre, { archivo, nombre });
      }
    }
  }

  // Las declaraciones de una función tal como se ve desde `modulo`: las suyas, o las del módulo de views/ del
  // que la importa. null si no es una función de views/ o si el nombre es también otra cosa.
  function declaracionesDe(modulo, nombre) {
    if (modulo.otros.has(nombre)) return null;
    if (modulo.funciones.has(nombre)) return { clave: `${modulo.archivo}#${nombre}`, declaraciones: modulo.funciones.get(nombre) };
    const importado = modulo.importados.get(nombre);
    const origen = importado && porArchivo.get(importado.archivo);
    if (!origen || origen.otros.has(importado.nombre) || !origen.funciones.has(importado.nombre)) return null;
    return { clave: `${origen.archivo}#${importado.nombre}`, declaraciones: origen.funciones.get(importado.nombre) };
  }
  // Si `nombre`, visto desde `modulo`, es un escapador: el de layout.mjs, declarado allá o importado de allá.
  const esEscapador = (modulo, nombre) => ESCAPADORES.has(nombre) && declaracionesDe(modulo, nombre)?.clave === `views/layout.mjs#${nombre}`;

  // Una constante en mayúsculas es segura si es const y está hecha solo de literales (una lista, un objeto
  // o una plantilla de ellos): leer cualquier parte suya da un literal.
  const literalHondo = (nodo) => {
    if (!nodo) return false;
    if (nodo.t === 'literal') return true;
    if (nodo.t === 'unario' && ['-', '+'].includes(nodo.operador)) return nodo.argumento.t === 'literal' && nodo.argumento.tipo === 'numero';
    if (nodo.t === 'lista') return nodo.elementos.every(literalHondo);
    if (nodo.t === 'objeto') return nodo.propiedades.every((p) => !p.expandir && !p.clave.computada && literalHondo(p.valor));
    if (nodo.t === 'plantilla') return nodo.expresiones.every(literalHondo);
    return false;
  };
  function constanteSegura(modulo, nombre) {
    if (!esConstante(nombre)) return false;
    let declaradas = modulo.constantes.get(nombre);
    if (!declaradas && !modulo.otros.has(nombre)) {
      const importado = modulo.importados.get(nombre);
      declaradas = importado && porArchivo.get(importado.archivo)?.constantes.get(importado.nombre);
    }
    return Boolean(declaradas) && declaradas.every(literalHondo);
  }

  function funcionSegura(modulo, nombre) {
    if (esEscapador(modulo, nombre)) return true;
    const visto = declaracionesDe(modulo, nombre);
    return visto !== null && seguras.has(visto.clave);
  }

  // Las funciones seguras: todo lo que devuelven es seguro. Se deducen de a poco hasta que no cambia nada
  // (una función que llama a otra lo es cuando la otra ya lo es).
  const seguras = new Set();
  for (let cambio = true; cambio; ) {
    cambio = false;
    for (const modulo of modulos) {
      for (const [nombre, declaraciones] of modulo.funciones) {
        const clave = `${modulo.archivo}#${nombre}`;
        if (seguras.has(clave) || ESCAPADORES.has(nombre)) continue;
        if (declaraciones.every((funcion) => [...returnsDe(funcion)].every((r) => motivo(modulo, r) === null))) {
          seguras.add(clave);
          cambio = true;
        }
      }
    }
  }
  

  // Por qué `nodo` (en `modulo`) puede traer HTML que no armó una vista, o null si es seguro.
  function motivo(modulo, nodo) {
    switch (nodo.t) {
      case 'literal':
        return null;
      case 'plantilla':
        return primero(nodo.expresiones.map((e) => motivo(modulo, e)));
      case 'nombre':
        if (esHtml(nodo.nombre) || PALABRAS_SEGURAS.has(nodo.nombre) || constanteSegura(modulo, nodo.nombre)) return null;
        return `«${nodo.nombre}» puede traer un dato: páselo por escapar(), o nómbrelo …Html si es HTML que armó una vista`;
      case 'miembro': {
        let raiz = nodo;
        while (raiz.t === 'miembro') raiz = raiz.objeto;
        if (raiz.t === 'nombre' && constanteSegura(modulo, raiz.nombre)) return null;
        return `«${texto(nodo)}» puede traer un dato: páselo por escapar()`;
      }
      case 'condicional':
        return primero([motivo(modulo, nodo.si), motivo(modulo, nodo.no)]);
      case 'binario':
        if (ARITMETICOS.has(nodo.operador)) return null;
        return primero([motivo(modulo, nodo.izquierda), motivo(modulo, nodo.derecha)]);
      case 'unario':
        return nodo.operador === 'await' || nodo.operador === 'delete' ? `«${nodo.operador} …» no se sabe qué trae` : null;
      case 'secuencia':
        return motivo(modulo, nodo.lista.at(-1));
      case 'lista':
        return primero(nodo.elementos.map((e) => (e.t === 'expandir' ? motivoDeLista(modulo, e.argumento) : motivo(modulo, e))));
      case 'llamada':
        return motivoDeLlamada(modulo, nodo);
      default:
        return `«${texto(nodo)}» no se sabe qué trae: páselo por escapar()`;
    }
  }

  function motivoDeLlamada(modulo, nodo) {
    const { funcion, argumentos } = nodo;
    if (funcion.t === 'nombre') {
      if (funcionSegura(modulo, funcion.nombre) || (SOLO_NUMEROS.has(funcion.nombre) && !modulo.otros.has(funcion.nombre))) return null;
      if (funcion.nombre === 'String' && argumentos.length === 1 && argumentos[0].t !== 'expandir') return motivo(modulo, argumentos[0]);
      return `${funcion.nombre}() puede devolver un dato sin escapar: envuelva la llamada en escapar()`;
    }
    if (funcion.t === 'miembro' && !funcion.computada) {
      if (funcion.objeto.t === 'nombre' && funcion.objeto.nombre === 'Math' && !modulo.otros.has('Math')) return null;
      if (funcion.propiedad === 'join') return primero([motivoDeLista(modulo, funcion.objeto), argumentos[0] ? motivo(modulo, argumentos[0]) : null]);
      if (['map', 'flatMap', ...DE_LISTA].includes(funcion.propiedad)) return motivoDeLista(modulo, nodo);
    }
    return `«${texto(nodo)}» puede devolver un dato sin escapar: envuélvalo en escapar()`;
  }

  // Por qué una lista puede traer un elemento que no es seguro, o null si todos lo son.
  function motivoDeLista(modulo, nodo) {
    if (nodo.t === 'nombre' && esHtml(nodo.nombre)) return null;
    if (nodo.t === 'lista') return motivo(modulo, nodo);
    if (nodo.t === 'llamada' && nodo.funcion.t === 'miembro' && !nodo.funcion.computada) {
      const { propiedad, objeto } = nodo.funcion;
      if (propiedad === 'map' || propiedad === 'flatMap') return motivoDeFuncion(modulo, nodo.argumentos[0]);
      if (DE_LISTA.has(propiedad)) return motivoDeLista(modulo, objeto);
    }
    return `«${texto(nodo)}» es una lista que no armó una vista: nómbrela …Html o arme cada elemento con escapar()`;
  }

  // Una función pasada a map: segura si todos sus return lo son.
  function motivoDeFuncion(modulo, nodo) {
    if (!nodo || nodo.t === 'expandir') return 'un map() sin una función que se vea';
    if (nodo.t === 'nombre' && funcionSegura(modulo, nodo.nombre)) return null;
    if (nodo.t === 'funcion') return primero([...returnsDe(nodo)].map((r) => motivo(modulo, r)));
    return `«${texto(nodo)}» no se sabe qué devuelve`;
  }

  const parametrosHtml = new Map(); // 'views/x.mjs#nombre' → [{ posicion, clave }]
  let interpolaciones = 0;
  for (const modulo of modulos) {
    for (const nodo of todos(modulo.arbol)) {
      // 1. Cada ${…} de cada plantilla de HTML. Y cada trozo de HTML armado con +, con una lista o con replace.
      if (nodo.t === 'plantilla' && nodo.textos.some(conEtiqueta)) {
        for (const [k, expresion] of nodo.expresiones.entries()) {
          interpolaciones++;
          const m = motivo(modulo, expresion);
          if (m) anotar(modulo, expresion, `\${${texto(expresion)}}: ${m}`);
          if (valorSinComillas(nodo.textos, k)) anotar(modulo, expresion, `\${${texto(expresion)}}: es el valor de un atributo sin comillas; escapar() no cambia los espacios, así que un dato podría sumar atributos: póngalo entre comillas`);
        }
      }
      if (nodo.t === 'binario' && nodo.operador === '+' && (esTrozoDeHtml(nodo.izquierda) || esTrozoDeHtml(nodo.derecha))) {
        const m = motivo(modulo, nodo);
        if (m) anotar(modulo, nodo, `HTML armado con +: ${m}`);
      }
      if (nodo.t === 'asignacion' && nodo.operador === '+=' && esTrozoDeHtml(nodo.valor)) {
        const m = motivo(modulo, nodo.destino) ?? motivo(modulo, nodo.valor);
        if (m) anotar(modulo, nodo, `HTML armado con +=: ${m}`);
      }
      if (nodo.t === 'lista' && nodo.elementos.some((e) => e.t !== 'expandir' && esTrozoDeHtml(e))) {
        const m = motivo(modulo, nodo);
        if (m) anotar(modulo, nodo, `una lista con trozos de HTML: ${m}`);
      }
      if (nodo.t === 'llamada' && nodo.funcion.t === 'miembro' && !nodo.funcion.computada) {
        const { propiedad, objeto } = nodo.funcion;
        const metidos = propiedad === 'concat' ? nodo.argumentos : ['replace', 'replaceAll'].includes(propiedad) ? nodo.argumentos.slice(1) : [];
        if (metidos.some(esTrozoDeHtml)) anotar(modulo, nodo, `«${texto(nodo)}» mete HTML en un texto: arme el HTML con una plantilla y escapar()`);
        // 2a. Una lista …Html solo recibe elementos seguros.
        if (objeto.t === 'nombre' && esHtml(objeto.nombre) && Object.hasOwn(METEN, propiedad)) {
          for (const argumento of nodo.argumentos.slice(METEN[propiedad])) {
            const m = argumento.t === 'expandir' ? motivoDeLista(modulo, argumento.argumento) : motivo(modulo, argumento);
            if (m) anotar(modulo, argumento, `«${objeto.nombre}» se llama …Html, pero ${propiedad}() le mete algo que ${m}`);
          }
        }
      }

      // 2b. Un nombre …Html nace seguro: cada valor que se le da lo es.
      if (nodo.t === 'declaracion') {
        for (const { patron, valor } of nodo.declaradores) {
          for (const enlace of enlacesDe(patron)) {
            if (!esHtml(enlace.nombre)) continue;
            if (patron.t !== 'nombre') anotar(modulo, enlace, `«${enlace.nombre}» sale de desarmar un valor: no se sabe si es HTML que armó una vista`);
            else if (valor && valor.t !== 'funcion') {
              const m = motivo(modulo, valor);
              if (m) anotar(modulo, valor, `«${enlace.nombre}» se llama …Html, pero ${m}`);
            }
          }
        }
      }
      if (nodo.t === 'asignacion') {
        const destino = nodo.destino;
        if (destino.t === 'nombre' && esHtml(destino.nombre) && !['-=', '*=', '/=', '%=', '**='].includes(nodo.operador)) {
          const m = motivo(modulo, nodo.valor);
          if (m) anotar(modulo, nodo.valor, `«${destino.nombre}» se llama …Html, pero ${m}`);
        }
        if (destino.t === 'miembro' && ((destino.objeto.t === 'nombre' && esHtml(destino.objeto.nombre)) || esHtml(destino.propiedad ?? ''))) {
          const m = motivo(modulo, nodo.valor);
          if (m) anotar(modulo, nodo.valor, `«${texto(destino)}» es parte de un …Html, pero ${m}`);
        }
        if (destino.t !== 'nombre' && destino.t !== 'miembro') for (const enlace of enlacesDe(destino.t === 'objeto' || destino.t === 'lista' ? aPatron(destino) : destino)) if (esHtml(enlace.nombre)) anotar(modulo, enlace, `«${enlace.nombre}» sale de desarmar un valor`);
      }
      if (nodo.t === 'for' && nodo.cabeza.t === 'forOf') {
        for (const enlace of enlacesDe(nodo.cabeza.patron)) if (esHtml(enlace.nombre)) anotar(modulo, enlace, `«${enlace.nombre}» sale de recorrer un valor: no se sabe si es HTML que armó una vista`);
      }
      if (nodo.t === 'try' && nodo.parametro) {
        for (const enlace of enlacesDe(nodo.parametro)) if (esHtml(enlace.nombre)) anotar(modulo, enlace, `«${enlace.nombre}»: un error no es HTML que armó una vista`);
      }
      if (nodo.t === 'objeto') {
        for (const p of nodo.propiedades) {
          if (!p.expandir && p.clave.nombre && esHtml(p.clave.nombre) && p.valor.t !== 'funcion') {
            const m = motivo(modulo, p.valor);
            if (m) anotar(modulo, p.valor, `la propiedad «${p.clave.nombre}» se llama …Html, pero ${m}`);
          }
        }
      }
      // 2c. Un parámetro …Html: se anota para revisar cada llamada (paso 3).
      if (nodo.t === 'funcion') {
        const nombre = nombreDeFuncion(modulo.arbol, nodo);
        nodo.parametros.forEach((parametro, posicion) => {
          for (const enlace of enlacesDe(parametro.resto ?? parametro.valor)) {
            if (!esHtml(enlace.nombre)) continue;
            if (!nombre) anotar(modulo, enlace, `«${enlace.nombre}» es parámetro de una función sin nombre: no se puede revisar quién la llama`);
            else if (parametro.resto || parametro.valor.t === 'patronLista' || enlace.clave === '[…]') anotar(modulo, enlace, `«${enlace.nombre}»: un …Html no sale de desarmar una lista`);
            else if (enlace.clave === '…') anotar(modulo, enlace, `«${enlace.nombre}»: un …Html no sale de un resto`);
            else agregar(parametrosHtml, `${modulo.archivo}#${nombre}`, { posicion, clave: parametro.valor.t === 'patronObjeto' ? enlace.clave : null });
          }
          const omisiones = [
            ...(parametro.omision && parametro.valor?.t === 'nombre' ? [[parametro.valor.nombre, parametro.omision]] : []),
            ...(parametro.valor?.t === 'patronObjeto' ? parametro.valor.propiedades.filter((p) => p.omision && p.valor.t === 'nombre').map((p) => [p.valor.nombre, p.omision]) : []),
          ];
          for (const [enlazado, omision] of omisiones) {
            if (!esHtml(enlazado)) continue;
            const m = motivo(modulo, omision);
            if (m) anotar(modulo, omision, `«${enlazado}» se llama …Html, pero su valor por omisión: ${m}`);
          }
        });
      }
    }
  }

  // 3. Quien llama a una función con parámetros …Html le pasa, en ese lugar, algo seguro. La función no se
  // pasa como valor: así cada llamada se ve.
  for (const modulo of modulos) {
    const llamadas = new Set();
    for (const nodo of todos(modulo.arbol)) {
      if (nodo.t !== 'llamada' || nodo.funcion.t !== 'nombre') continue;
      llamadas.add(nodo.funcion);
      const clave = declaracionesDe(modulo, nodo.funcion.nombre)?.clave;
      for (const { posicion, clave: propiedad } of parametrosHtml.get(clave) ?? []) {
        const nombre = nodo.funcion.nombre;
        if (nodo.argumentos.slice(0, posicion + 1).some((a) => a.t === 'expandir')) {
          anotar(modulo, nodo, `${nombre}(…): con ...lista no se ve qué llega a su parámetro …Html`);
          continue;
        }
        const argumento = nodo.argumentos[posicion];
        if (!argumento) continue;
        if (propiedad === null) {
          const m = motivo(modulo, argumento);
          if (m) anotar(modulo, argumento, `${nombre}(…) espera HTML en el argumento ${posicion + 1}: ${m}`);
        } else if (argumento.t !== 'objeto') {
          anotar(modulo, argumento, `${nombre}(…) espera un objeto escrito ahí mismo ({ ${propiedad}: … }), para revisar «${propiedad}»`);
        } else {
          for (const p of argumento.propiedades) {
            if (p.expandir) anotar(modulo, argumento, `${nombre}(…): con ...objeto no se ve qué llega a «${propiedad}»`);
            else if (p.clave.computada) anotar(modulo, argumento, `${nombre}(…): una clave computada puede ser «${propiedad}»`);
            else if (p.clave.nombre === propiedad) {
              const m = motivo(modulo, p.valor);
              if (m) anotar(modulo, p.valor, `${nombre}(…) espera HTML en «${propiedad}»: ${m}`);
            }
          }
        }
      }
    }
    // Los nombres que se declaran (const tabla = …) no son usos.
    const declarados = new Set(todos(modulo.arbol).filter((n) => n.t === 'declaracion').flatMap((n) => n.declaradores.map((d) => d.patron)));
    for (const nodo of todos(modulo.arbol)) {
      if (nodo.t !== 'nombre' || llamadas.has(nodo) || declarados.has(nodo)) continue;
      const clave = declaracionesDe(modulo, nodo.nombre)?.clave;
      if (parametrosHtml.has(clave)) anotar(modulo, nodo, `«${nodo.nombre}» recibe HTML: se llama, no se pasa como valor (así se revisa cada llamada)`);
    }
  }

  for (const modulo of modulos) {
    // 4. Una función que se llama …Html devuelve solo cosas seguras.
    for (const [nombre, declaraciones] of modulo.funciones) {
      if (esHtml(nombre) && !seguras.has(`${modulo.archivo}#${nombre}`)) anotar(modulo, declaraciones[0], `${nombre}() se llama …Html, pero no todo lo que devuelve es seguro`);
    }
    // 5. Un escapador es el de layout.mjs: nadie más declara uno, ni lo importa de otro lado, ni lo tapa.
    for (const nombre of ESCAPADORES) {
      if (modulo.archivo !== 'views/layout.mjs' && modulo.funciones.has(nombre)) anotar(modulo, modulo.funciones.get(nombre)[0], `${nombre}() se declara fuera de layout.mjs: la guarda confía en el de layout.mjs`);
      if (modulo.otros.has(nombre)) anotar(modulo, { inicio: 0 }, `«${nombre}» se usa como nombre de otra cosa: la guarda confía en el escapador de layout.mjs`);
      const importado = modulo.importados.get(nombre);
      if (importado && (importado.archivo !== 'views/layout.mjs' || importado.nombre !== nombre)) anotar(modulo, { inicio: 0 }, `${nombre} se importa de ${importado.archivo}: la guarda confía en el de layout.mjs`);
    }
  }

  return { problemas, seguras, parametrosHtml: new Set(parametrosHtml.keys()), interpolaciones };
}

// Una expresión { a, b: c } o [a, b] a la izquierda de un = , leída como patrón (para sus nombres).
function aPatron(nodo) {
  if (nodo.t === 'nombre') return nodo;
  if (nodo.t === 'objeto') return { t: 'patronObjeto', propiedades: nodo.propiedades.filter((p) => !p.expandir).map((p) => ({ clave: p.clave, valor: aPatron(p.valor.t === 'asignacion' ? p.valor.destino : p.valor) })) };
  if (nodo.t === 'lista') return { t: 'patronLista', elementos: nodo.elementos.filter((e) => e.t !== 'expandir').map((e) => ({ valor: aPatron(e.t === 'asignacion' ? e.destino : e) })) };
  return { t: 'otro' };
}

// Todos los nodos de un árbol, en una lista que se arma una vez por árbol.
const NODOS = new WeakMap();
function todos(arbol) {
  if (!NODOS.has(arbol)) {
    const lista = [];
    const pila = [...arbol].reverse();
    while (pila.length > 0) {
      const nodo = pila.pop();
      lista.push(nodo);
      const hijosDelNodo = [];
      for (const clave of Object.keys(nodo)) if (clave !== 't' && clave !== 'inicio') hijosDelNodo.push(...hijos(nodo[clave]));
      pila.push(...hijosDelNodo.reverse());
    }
    NODOS.set(arbol, lista);
  }
  return NODOS.get(arbol);
}

// El nombre con que se llama una función: el suyo, o el de la constante a la que se asigna.
const NOMBRES = new WeakMap();
function nombreDeFuncion(arbol, funcion) {
  if (funcion.nombre) return funcion.nombre;
  if (!NOMBRES.has(arbol)) {
    const nombres = new Map();
    for (const nodo of todos(arbol)) {
      if (nodo.t === 'declaracion') for (const d of nodo.declaradores) if (d.valor?.t === 'funcion' && d.patron.t === 'nombre') nombres.set(d.valor, d.patron.nombre);
    }
    NOMBRES.set(arbol, nombres);
  }
  return NOMBRES.get(arbol).get(funcion) ?? null;
}

const primero = (motivos) => motivos.find((m) => m !== null) ?? null;

// Un nodo como texto corto, para los mensajes.
function texto(nodo) {
  switch (nodo.t) {
    case 'nombre':
      return nodo.nombre;
    case 'literal':
      return nodo.tipo === 'cadena' ? `'${nodo.valor}'` : nodo.valor;
    case 'miembro':
      return nodo.computada ? `${texto(nodo.objeto)}[${texto(nodo.computada)}]` : `${texto(nodo.objeto)}${nodo.opcional ? '?.' : '.'}${nodo.propiedad}`;
    case 'llamada':
      return `${texto(nodo.funcion)}(${nodo.argumentos.length ? '…' : ''})`;
    case 'plantilla':
      return '`…`';
    default:
      return `(${nodo.t})`;
  }
}

// --- public/: los scripts del navegador -------------------------------------------------------------------

// Lo que convierte texto en HTML o en código en el navegador. En public/ no se usa nunca, ni con un literal:
// el DOM se arma con createElement y textContent.
export const SUMIDEROS = ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'createContextualFragment', 'parseFromString', 'setHTMLUnsafe', 'parseHTMLUnsafe', 'srcdoc', 'eval', 'Function', 'DOMParser', 'execScript'];

// Los usos de un sumidero en un script: como nombre (a.innerHTML, eval(…)), como cadena (a['innerHTML']),
// document.write(…)/writeln, un setTimeout o setInterval con texto, y setAttribute de un on…, srcdoc o style.
export function revisarScript(fuente) {
  const problemas = [];
  const { tokens } = tokenizar(fuente);
  const planos = [];
  const aplanar = (lista) => {
    for (const t of lista) {
      planos.push(t);
      if (t.tipo === 'plantilla') for (const e of t.expresiones) aplanar(e.tokens);
    }
  };
  aplanar(tokens);
  const anotar = (t, motivo) => problemas.push({ linea: lineaDe(fuente, t.inicio), motivo });
  planos.forEach((t, i) => {
    const siguiente = planos[i + 1];
    const anterior = planos[i - 1];
    if ((t.tipo === 'nombre' || t.tipo === 'cadena') && SUMIDEROS.includes(t.valor)) anotar(t, `${t.valor}: el DOM se arma con createElement y textContent`);
    if (t.tipo === 'plantilla' && SUMIDEROS.some((s) => t.textos.join('').includes(s))) anotar(t, 'el nombre de un sumidero dentro de una plantilla');
    // Un atributo que se va a poner con setAttribute (crear('a', { onclick: … })) tampoco es un manejador.
    if ((t.tipo === 'nombre' || t.tipo === 'cadena') && siguiente?.valor === ':' && /^(?:on[a-z]+|style|srcdoc)$/i.test(t.valor)) anotar(t, `«${t.valor}:» como atributo: un manejador o un estilo en línea`);
    if (t.tipo === 'nombre' && (t.valor === 'write' || t.valor === 'writeln') && anterior?.valor === '.') anotar(t, `document.${t.valor}: el DOM se arma con createElement y textContent`);
    if (t.tipo === 'nombre' && (t.valor === 'setTimeout' || t.valor === 'setInterval') && siguiente?.valor === '(' && ['cadena', 'plantilla'].includes(planos[i + 2]?.tipo)) anotar(t, `${t.valor} con un texto es un eval`);
    if (t.tipo === 'nombre' && t.valor === 'setAttribute' && siguiente?.valor === '(') {
      const nombre = planos[i + 2];
      if (nombre?.tipo === 'cadena' && /^(?:on|srcdoc$|style$)/i.test(nombre.valor)) anotar(t, `setAttribute('${nombre.valor}', …): un manejador o un estilo en línea`);
    }
  });
  return problemas;
}
