// Un DOM de mentira, lo justo para correr public/ui.js en node:vm sin navegador (el patrón de
// journey.test.mjs, con más piezas). Árbol de elementos y textos, atributos, dataset, classList,
// eventos que suben hasta el documento, foco, <dialog> con showModal y close, y querySelector con
// selectores simples (etiqueta, #id, .clase, [atributo], [atributo="valor"], y listas con coma).
//
// No interpreta HTML: no hay innerHTML. Si ui.js lo usara, la prueba fallaría, que es lo que se quiere.

const camelAGuion = (nombre) => nombre.replace(/[A-Z]/g, (letra) => `-${letra.toLowerCase()}`);

class Texto {
  constructor(dato) {
    this.nodeType = 3;
    this.data = String(dato);
    this.parentNode = null;
  }
  get textContent() {
    return this.data;
  }
  set textContent(valor) {
    this.data = String(valor);
  }
}

// Un selector simple a una función que dice si un elemento lo cumple.
function compilar(selector) {
  const alternativas = selector.split(',').map((parte) => parte.trim());
  const pruebas = alternativas.map((parte) => {
    const tag = /^[a-z][a-z0-9-]*/i.exec(parte)?.[0]?.toUpperCase();
    const id = /#([\w-]+)/.exec(parte)?.[1];
    const clases = [...parte.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
    const atributos = [...parte.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)].map((m) => ({ nombre: m[1], valor: m[2] }));
    return (el) =>
      (!tag || el.tagName === tag) &&
      (!id || el.getAttribute('id') === id) &&
      clases.every((c) => el.classList.contains(c)) &&
      atributos.every(({ nombre, valor }) => el.hasAttribute(nombre) && (valor === undefined || el.getAttribute(nombre) === valor));
  });
  return (el) => pruebas.some((prueba) => prueba(el));
}

class Elemento {
  constructor(documento, etiqueta) {
    this.ownerDocument = documento;
    this.nodeType = 1;
    this.tagName = etiqueta.toUpperCase();
    this.atributos = new Map();
    this.childNodes = [];
    this.parentNode = null;
    this.escuchas = new Map();
    this.isContentEditable = false;
    this.value = '';
    const yo = this;
    this.dataset = new Proxy(
      {},
      {
        get: (_, nombre) => (typeof nombre === 'string' ? (yo.getAttribute(`data-${camelAGuion(nombre)}`) ?? undefined) : undefined),
        set: (_, nombre, valor) => {
          yo.setAttribute(`data-${camelAGuion(nombre)}`, valor);
          return true;
        },
        deleteProperty: (_, nombre) => {
          yo.removeAttribute(`data-${camelAGuion(nombre)}`);
          return true;
        },
      },
    );
    this.classList = {
      lista: () => (yo.getAttribute('class') ?? '').split(/\s+/).filter(Boolean),
      contains: (c) => yo.classList.lista().includes(c),
      add: (...cs) => yo.setAttribute('class', [...new Set([...yo.classList.lista(), ...cs])].join(' ')),
      remove: (...cs) => yo.setAttribute('class', yo.classList.lista().filter((c) => !cs.includes(c)).join(' ')),
      toggle: (c, forzar) => {
        const poner = forzar ?? !yo.classList.contains(c);
        if (poner) yo.classList.add(c);
        else yo.classList.remove(c);
        return poner;
      },
    };
    if (this.tagName === 'DIALOG' && !documento.sinDialogo) {
      this.showModal = () => {
        if (this.open) throw new Error('InvalidStateError: el diálogo ya está abierto');
        this.setAttribute('open', '');
      };
      this.close = () => {
        if (!this.open) return;
        this.removeAttribute('open');
        this.dispatchEvent({ type: 'close' });
      };
    }
    if (this.tagName === 'FORM') {
      this.enviados = 0;
      // requestSubmit dispara submit y, si nadie lo detiene, cuenta un envío; submit envía sin evento.
      this.requestSubmit = () => {
        const evento = this.dispatchEvent({ type: 'submit' });
        if (!evento.defaultPrevented) this.enviados += 1;
      };
      this.submit = () => {
        this.enviados += 1;
      };
    }
  }

  get open() {
    return this.hasAttribute('open');
  }
  get id() {
    return this.getAttribute('id') ?? '';
  }
  set id(valor) {
    this.setAttribute('id', valor);
  }
  get className() {
    return this.getAttribute('class') ?? '';
  }
  set className(valor) {
    this.setAttribute('class', valor);
  }
  get hidden() {
    return this.hasAttribute('hidden');
  }
  set hidden(valor) {
    if (valor) this.setAttribute('hidden', '');
    else this.removeAttribute('hidden');
  }
  get children() {
    return this.childNodes.filter((n) => n.nodeType === 1);
  }

  setAttribute(nombre, valor) {
    this.atributos.set(nombre, String(valor));
  }
  getAttribute(nombre) {
    return this.atributos.has(nombre) ? this.atributos.get(nombre) : null;
  }
  hasAttribute(nombre) {
    return this.atributos.has(nombre);
  }
  removeAttribute(nombre) {
    this.atributos.delete(nombre);
  }

  get textContent() {
    return this.childNodes.map((n) => n.textContent).join('');
  }
  set textContent(valor) {
    this.replaceChildren(new Texto(valor ?? ''));
  }

  append(...nodos) {
    for (const nodo of nodos) {
      const hijo = typeof nodo === 'string' ? new Texto(nodo) : nodo;
      if (hijo.parentNode) hijo.parentNode.childNodes = hijo.parentNode.childNodes.filter((n) => n !== hijo);
      hijo.parentNode = this;
      this.childNodes.push(hijo);
    }
  }
  replaceChildren(...nodos) {
    for (const n of this.childNodes) n.parentNode = null;
    this.childNodes = [];
    this.append(...nodos);
  }

  // Los descendientes, en orden de documento.
  *descendientes() {
    for (const hijo of this.children) {
      yield hijo;
      yield* hijo.descendientes();
    }
  }
  querySelectorAll(selector) {
    const cumple = compilar(selector);
    return [...this.descendientes()].filter(cumple);
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  addEventListener(tipo, oyente) {
    if (!this.escuchas.has(tipo)) this.escuchas.set(tipo, []);
    this.escuchas.get(tipo).push(oyente);
  }
  removeEventListener(tipo, oyente) {
    this.escuchas.set(
      tipo,
      (this.escuchas.get(tipo) ?? []).filter((o) => o !== oyente),
    );
  }
  // Dispara un evento que sube por los padres hasta el documento. Devuelve el evento.
  dispatchEvent(datos) {
    const evento = {
      defaultPrevented: false,
      target: this,
      preventDefault() {
        this.defaultPrevented = true;
      },
      ...datos,
    };
    let ultimo = this;
    for (let nodo = this; nodo; nodo = nodo.parentNode) {
      for (const oyente of nodo.escuchas.get(evento.type) ?? []) oyente.call(nodo, evento);
      ultimo = nodo;
    }
    // Llega al documento solo si el elemento está en la página.
    if (ultimo === this.ownerDocument.body) {
      for (const oyente of this.ownerDocument.escuchas.get(evento.type) ?? []) oyente.call(this.ownerDocument, evento);
    }
    return evento;
  }

  focus() {
    this.ownerDocument.activeElement = this;
  }
  click() {
    return this.dispatchEvent({ type: 'click' });
  }
  scrollIntoView() {}
}

// El documento: un <body>, la fábrica de nodos, los oyentes del documento y el foco.
export function crearDocumento({ sinDialogo = false } = {}) {
  const documento = {
    sinDialogo,
    escuchas: new Map(),
    createElement: (etiqueta) => new Elemento(documento, etiqueta),
    createTextNode: (dato) => new Texto(dato),
    addEventListener(tipo, oyente) {
      if (!this.escuchas.has(tipo)) this.escuchas.set(tipo, []);
      this.escuchas.get(tipo).push(oyente);
    },
    removeEventListener() {},
    querySelector: (selector) => documento.body.querySelector(selector),
    querySelectorAll: (selector) => documento.body.querySelectorAll(selector),
    // Arma un elemento con atributos e hijos, para que la prueba escriba la página.
    crear(etiqueta, atributos = {}, ...hijos) {
      const elemento = new Elemento(documento, etiqueta);
      for (const [nombre, valor] of Object.entries(atributos)) elemento.setAttribute(nombre, valor);
      elemento.append(...hijos);
      return elemento;
    },
  };
  documento.body = new Elemento(documento, 'body');
  documento.activeElement = documento.body;
  return documento;
}

// Una tecla, con el destino y los modificadores; sube hasta el documento.
export const tecla = (destino, key, modificadores = {}) => destino.dispatchEvent({ type: 'keydown', key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...modificadores });
