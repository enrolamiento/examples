// Lo que el navegador le suma a las páginas del Mini ERP: el buscador ⌘K, las cifras que cuentan hasta
// su valor, el cartel de llegada que no se repite, los botones de copiar, la confirmación antes de borrar
// y los desplegables de filtros de las listas. Es mejora progresiva: sin este script todo funciona igual
// (el buscador es un formulario que lleva a /buscar, las cifras ya están escritas en el HTML, el
// formulario de borrar envía, los desplegables abren y sus opciones son enlaces). Si al navegador le falta algo (fetch, <dialog>,
// el portapapeles), la mejora que lo necesita no se aplica, y las demás sí.
//
// Es un script clásico con defer, envuelto en una función: así no deja nombres globales que choquen
// con los de journey.js, que comparte la página. Nunca arma HTML con texto: todo dato entra como nodo
// de texto, aunque el servidor ya lo haya escapado.

(function () {
  'use strict';

  if (typeof document !== 'object' || !document || !document.body) return;

  const ESPERA_AL_TECLEAR = 120;
  const DURACION_DEL_CONTEO = 600;
  const DURACION_DEL_COPIADO = 1500;

  function crear(etiqueta, atributos, texto) {
    const elemento = document.createElement(etiqueta);
    for (const [nombre, valor] of Object.entries(atributos ?? {})) elemento.setAttribute(nombre, valor);
    if (texto !== undefined) elemento.textContent = texto;
    return elemento;
  }

  const sePuedeUsarDialogo = (dialogo) => typeof dialogo?.showModal === 'function' && typeof dialogo.close === 'function';

  // Dónde estaba el foco, para devolverlo al cerrar un diálogo.
  const devolverFoco = (elemento) => {
    if (elemento && typeof elemento.focus === 'function') elemento.focus();
  };

  // Una región aria-live para lo que pasa sin cambiar de página (copiar). La página trae una con
  // data-anuncio; si no, se crea.
  function anunciar(texto) {
    let region = document.querySelector('[data-anuncio]');
    if (!region) {
      region = crear('p', { class: 'solo-lectores', 'aria-live': 'polite', 'data-anuncio': '' });
      document.body.append(region);
    }
    region.textContent = texto;
  }

  // Un texto con el tramo [inicio, fin) dentro de un <mark>, como nodos de texto. Un tramo que no
  // calza con el texto se ignora: se muestra el texto entero, sin marca.
  function conMarca(padre, valor, tramo) {
    const texto = valor === null || valor === undefined ? '' : String(valor);
    const valido =
      Array.isArray(tramo) && tramo.length === 2 && Number.isInteger(tramo[0]) && Number.isInteger(tramo[1]) && tramo[0] >= 0 && tramo[0] < tramo[1] && tramo[1] <= texto.length;
    if (!valido) {
      padre.append(document.createTextNode(texto));
      return;
    }
    const marca = document.createElement('mark');
    marca.textContent = texto.slice(tramo[0], tramo[1]);
    padre.append(document.createTextNode(texto.slice(0, tramo[0])), marca, document.createTextNode(texto.slice(tramo[1])));
  }

  // Solo enlaces del propio ERP: una ruta que empieza con una barra, y no con dos.
  // Una ruta del propio ERP: empieza con una sola barra. «//x» y «/\x» los navegadores los leen como otro sitio,
  // y un control o un espacio después de la barra puede terminar igual.
  const rutaPropia = (href) => (typeof href === 'string' && /^\/(?![/\\\s\u0000-\u001f])/.test(href) ? href : null);

  // Mientras se escribe en un campo, «/» es una barra, no el atajo del buscador.
  const escribiendo = (elemento) => Boolean(elemento) && (elemento.isContentEditable === true || ['INPUT', 'TEXTAREA', 'SELECT'].includes(String(elemento.tagName ?? '').toUpperCase()));

  // ---- El buscador: el formulario del encabezado, mejorado a un <dialog> con resultados al teclear.
  function iniciarBuscador() {
    const formulario = document.querySelector('[data-buscador]');
    if (!formulario || typeof fetch !== 'function') return;
    const dialogo = document.createElement('dialog');
    if (!sePuedeUsarDialogo(dialogo)) return;

    const accion = formulario.getAttribute('action') || '/buscar';
    const campoDelEncabezado = formulario.querySelector('input[name="q"]');

    dialogo.className = 'buscador-dialogo';
    dialogo.setAttribute('aria-label', 'Buscar');
    // Un formulario de verdad: Enter sin un resultado elegido lleva a la página de resultados.
    const formularioDelDialogo = crear('form', { role: 'search', action: accion, method: 'get', class: 'buscador-dialogo-campo' });
    const campo = crear('input', {
      id: 'buscador-dialogo-q',
      name: 'q',
      type: 'search',
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: 'Nombre, RUT con o sin puntos, folio o producto',
      role: 'combobox',
      'aria-expanded': 'false',
      'aria-autocomplete': 'list',
      'aria-controls': 'buscador-dialogo-lista',
    });
    const cerrar = crear('button', { type: 'button', class: 'buscador-dialogo-cerrar', 'aria-label': 'Esc: cerrar el buscador' }, 'Esc');
    formularioDelDialogo.append(crear('label', { for: 'buscador-dialogo-q', class: 'solo-lectores' }, 'Buscar clientes, proveedores, productos o documentos'), campo, cerrar);
    const lista = crear('div', { id: 'buscador-dialogo-lista', role: 'listbox', 'aria-label': 'Resultados', class: 'buscador-dialogo-lista' });
    const estado = crear('p', { role: 'status', class: 'buscador-dialogo-estado' });
    dialogo.append(formularioDelDialogo, lista, estado);
    document.body.append(dialogo);

    let opciones = [];
    let activa = -1;
    let espera = null;
    // Cada pedido lleva un número; solo pinta el último. Una respuesta lenta de «ro» no pisa la de «rob».
    let pedido = 0;
    let controlador = null;
    let pendiente = false;
    let anterior = null;

    function olvidarPedidos() {
      clearTimeout(espera);
      espera = null;
      pedido += 1;
      if (controlador) controlador.abort();
      controlador = null;
      pendiente = false;
      return pedido;
    }

    function activar(indice) {
      if (opciones[activa]) opciones[activa].setAttribute('aria-selected', 'false');
      activa = indice;
      const opcion = opciones[activa];
      if (!opcion) {
        campo.removeAttribute('aria-activedescendant');
        return;
      }
      opcion.setAttribute('aria-selected', 'true');
      campo.setAttribute('aria-activedescendant', opcion.id);
      if (typeof opcion.scrollIntoView === 'function') opcion.scrollIntoView({ block: 'nearest' });
    }

    function limpiar(texto) {
      lista.replaceChildren();
      opciones = [];
      activar(-1);
      campo.setAttribute('aria-expanded', 'false');
      estado.textContent = texto;
    }

    function opcionDe(resultado) {
      const href = rutaPropia(resultado?.href);
      if (!href) return null;
      const opcion = crear('a', { id: `buscador-opcion-${opciones.length}`, href, role: 'option', 'aria-selected': 'false', tabindex: '-1', class: 'buscador-opcion' });
      const texto = crear('span', { class: 'buscador-opcion-texto' });
      conMarca(texto, resultado.texto, resultado.coincidencia);
      const detalle = crear('span', { class: 'buscador-opcion-detalle' });
      conMarca(detalle, resultado.detalle, resultado.coincidenciaDetalle);
      opcion.append(texto, detalle);
      opciones.push(opcion);
      return opcion;
    }

    function pintar(datos, q) {
      limpiar('');
      const grupos = Array.isArray(datos?.grupos) ? datos.grupos : [];
      grupos.forEach((grupo, i) => {
        const caja = crear('div', { role: 'group', 'aria-labelledby': `buscador-grupo-${i}`, class: 'buscador-grupo' });
        caja.append(crear('p', { id: `buscador-grupo-${i}`, class: 'buscador-grupo-titulo' }, String(grupo?.titulo ?? '')));
        let alguna = false;
        for (const resultado of Array.isArray(grupo?.resultados) ? grupo.resultados : []) {
          const opcion = opcionDe(resultado);
          if (opcion) {
            caja.append(opcion);
            alguna = true;
          }
        }
        if (alguna) lista.append(caja);
      });
      // Sin nada que abrir y sin nada que calzó. Si calzó algo sin ficha (no se enlaza), la página de
      // resultados lo muestra: se ofrece «Ver todos».
      const total = Number.isInteger(datos?.total) ? datos.total : opciones.length;
      if (opciones.length === 0 && total === 0) {
        estado.textContent = `Nada con «${q}». Busca por nombre, RUT con o sin puntos, folio o producto.`;
        return;
      }
      // Al final, la página con todo: el diálogo muestra pocos por grupo.
      const todos = crear('a', { id: `buscador-opcion-${opciones.length}`, href: `${accion}?q=${encodeURIComponent(q)}`, role: 'option', 'aria-selected': 'false', tabindex: '-1', class: 'buscador-opcion buscador-opcion-todos' }, `Ver todos los resultados de «${q}»`);
      opciones.push(todos);
      lista.append(todos);
      campo.setAttribute('aria-expanded', 'true');
      estado.textContent = `${total === 1 ? '1 resultado' : `${total} resultados`}. Flechas para elegir y Enter para abrir.`;
      activar(0);
    }

    function buscarAhora(q) {
      const numero = olvidarPedidos();
      pendiente = true;
      estado.textContent = 'Buscando…';
      const ajustes = { headers: { accept: 'application/json' } };
      if (typeof AbortController === 'function') {
        controlador = new AbortController();
        ajustes.signal = controlador.signal;
      }
      Promise.resolve()
        .then(() => fetch(`${accion}?q=${encodeURIComponent(q)}&formato=json`, ajustes))
        .then((respuesta) => (respuesta?.ok ? respuesta.json() : Promise.reject(new Error('El buscador no respondió.'))))
        .then(
          (datos) => {
            if (numero !== pedido) return;
            pendiente = false;
            pintar(datos, q);
          },
          () => {
            if (numero !== pedido) return;
            pendiente = false;
            limpiar('No se pudo buscar. Presiona Enter para ver los resultados en una página.');
          },
        );
    }

    function abrir() {
      if (dialogo.open) {
        campo.focus();
        return;
      }
      anterior = document.activeElement;
      const escrito = campoDelEncabezado?.value ?? '';
      if (escrito.trim()) campo.value = escrito;
      dialogo.showModal();
      campo.focus();
      if (campo.value.trim()) buscarAhora(campo.value.trim());
      else limpiar('Escribe un nombre, un RUT, un folio o un producto.');
    }

    function ir(href) {
      if (typeof location === 'object' && location && typeof location.assign === 'function') location.assign(href);
    }

    document.addEventListener('keydown', (evento) => {
      if (evento.defaultPrevented || evento.isComposing) return;
      const tecla = String(evento.key ?? '');
      if (tecla.toLowerCase() === 'k' && (evento.metaKey || evento.ctrlKey) && !evento.altKey && !evento.shiftKey) {
        evento.preventDefault();
        abrir();
      } else if (tecla === '/' && !evento.metaKey && !evento.ctrlKey && !evento.altKey && !dialogo.open && !escribiendo(evento.target)) {
        evento.preventDefault();
        abrir();
      }
    });

    // Un clic en el campo del encabezado abre el diálogo; con el teclado, el campo sigue siendo un campo.
    if (campoDelEncabezado) campoDelEncabezado.addEventListener('click', abrir);

    campo.addEventListener('input', () => {
      const q = campo.value.trim();
      olvidarPedidos();
      if (!q) {
        limpiar('Escribe un nombre, un RUT, un folio o un producto.');
        return;
      }
      pendiente = true;
      espera = setTimeout(() => buscarAhora(q), ESPERA_AL_TECLEAR);
    });

    campo.addEventListener('keydown', (evento) => {
      if (evento.key === 'ArrowDown' || evento.key === 'ArrowUp') {
        if (opciones.length === 0) return;
        evento.preventDefault();
        const paso = evento.key === 'ArrowDown' ? 1 : -1;
        activar((activa + paso + opciones.length) % opciones.length);
      } else if (evento.key === 'Enter' && !pendiente && opciones[activa]) {
        // Con una búsqueda en camino, los resultados de la pantalla son de otra consulta: Enter
        // envía el formulario y lleva a la página de resultados de lo escrito.
        evento.preventDefault();
        ir(opciones[activa].getAttribute('href'));
      }
    });

    cerrar.addEventListener('click', () => dialogo.close());
    // Un clic en el fondo (fuera de la caja) cierra; Esc lo cierra el propio <dialog>.
    dialogo.addEventListener('click', (evento) => {
      if (evento.target === dialogo) dialogo.close();
    });
    dialogo.addEventListener('close', () => {
      olvidarPedidos();
      devolverFoco(anterior);
      anterior = null;
    });
  }

  // ---- Las cifras que cuentan. El valor real está en un .solo-lectores; el que cuenta es un
  // gemelo aria-hidden con data-contar. Cuenta una vez, y no cuenta con movimiento reducido.
  const conMiles = (numero) => String(numero).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  function iniciarContadores() {
    if (typeof document.querySelectorAll !== 'function') return;
    const elementos = [...document.querySelectorAll('[data-contar]')];
    if (elementos.length === 0 || typeof requestAnimationFrame !== 'function' || typeof matchMedia !== 'function') return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    for (const elemento of elementos) {
      if (elemento.dataset.contado) continue;
      elemento.dataset.contado = 'si';
      const final = Number(elemento.dataset.contar);
      const escrito = String(elemento.textContent ?? '');
      // El número se toma del texto ya escrito: lo de antes y lo de después (el $, el signo, la
      // unidad) se dejan como están, y se cuenta solo la magnitud.
      const primero = escrito.search(/\d/);
      let ultimo = -1;
      for (let i = escrito.length - 1; i >= 0; i -= 1) {
        if (escrito[i] >= '0' && escrito[i] <= '9') {
          ultimo = i;
          break;
        }
      }
      if (!Number.isSafeInteger(final) || primero < 0) continue;
      const antes = escrito.slice(0, primero);
      const despues = escrito.slice(ultimo + 1);
      const magnitud = Math.abs(final);
      let inicio = null;
      const cuadro = (ahora) => {
        if (inicio === null) inicio = ahora;
        const avance = Math.min(1, (ahora - inicio) / DURACION_DEL_CONTEO);
        if (avance >= 1) {
          elemento.textContent = escrito;
          return;
        }
        // Rápido al principio y lento al llegar, como las transiciones del CSS.
        elemento.textContent = `${antes}${conMiles(Math.round(magnitud * (1 - (1 - avance) ** 3)))}${despues}`;
        requestAnimationFrame(cuadro);
      };
      elemento.textContent = `${antes}0${despues}`;
      requestAnimationFrame(cuadro);
    }
  }

  // ---- Copiar. Los botones vienen ocultos del servidor (sin JS no hacen nada) y se muestran si
  // hay portapapeles. Al copiar dicen «Copiado» un momento y lo anuncian.
  function iniciarCopiar() {
    if (typeof document.querySelectorAll !== 'function') return;
    const botones = [...document.querySelectorAll('[data-copiar]')];
    const portapapeles = typeof navigator === 'object' && navigator ? navigator.clipboard : null;
    if (botones.length === 0 || typeof portapapeles?.writeText !== 'function') return;

    for (const boton of botones) {
      const rotulo = boton.textContent;
      let vuelta = null;
      boton.hidden = false;
      boton.addEventListener('click', () => {
        const texto = boton.dataset.copiar ?? '';
        Promise.resolve()
          .then(() => portapapeles.writeText(texto))
          .then(
            () => {
              boton.textContent = 'Copiado';
              boton.classList.add('copiado');
              anunciar(`Copiado: ${texto}`);
              clearTimeout(vuelta);
              vuelta = setTimeout(() => {
                boton.textContent = rotulo;
                boton.classList.remove('copiado');
              }, DURACION_DEL_COPIADO);
            },
            () => anunciar('No se pudo copiar. Selecciónalo y cópialo a mano.'),
          );
      });
    }
  }

  // ---- Confirmar antes de enviar: form[data-confirmar="¿…?"] pregunta en un <dialog>. Sin
  // <dialog>, o sin este script, el formulario envía como siempre.
  function iniciarConfirmar() {
    if (typeof document.querySelectorAll !== 'function') return;
    for (const formulario of document.querySelectorAll('form[data-confirmar]')) {
      let dialogo = null;
      let anterior = null;
      let confirmado = false;

      const armar = () => {
        const nuevo = document.createElement('dialog');
        if (!sePuedeUsarDialogo(nuevo)) return null;
        nuevo.className = 'confirmacion';
        nuevo.setAttribute('role', 'alertdialog');
        nuevo.setAttribute('aria-label', 'Confirmar');
        const pregunta = crear('p', { class: 'confirmacion-texto' }, formulario.dataset.confirmar ?? '');
        const enviar = [...formulario.querySelectorAll('button')].find((b) => !['button', 'reset'].includes(b.getAttribute('type')));
        const rotulo = formulario.dataset.confirmarBoton || enviar?.textContent?.trim() || 'Confirmar';
        const cancelar = crear('button', { type: 'button', class: 'boton', autofocus: '' }, 'Cancelar');
        const aceptar = crear('button', { type: 'button', class: 'boton boton-peligro' }, rotulo);
        const acciones = crear('div', { class: 'confirmacion-acciones' });
        acciones.append(cancelar, aceptar);
        nuevo.append(pregunta, acciones);
        cancelar.addEventListener('click', () => nuevo.close());
        aceptar.addEventListener('click', () => {
          confirmado = true;
          nuevo.close();
          if (typeof formulario.requestSubmit === 'function') formulario.requestSubmit();
          else formulario.submit();
          confirmado = false;
        });
        nuevo.addEventListener('close', () => {
          if (!confirmado) devolverFoco(anterior);
        });
        document.body.append(nuevo);
        return nuevo;
      };

      formulario.addEventListener('submit', (evento) => {
        if (confirmado) return;
        dialogo ??= armar();
        if (!dialogo) return;
        evento.preventDefault();
        anterior = evento.submitter ?? document.activeElement;
        dialogo.showModal();
      });
    }
  }

  // ---- El cartel de llegada. Sale solo con ?llego=1, la dirección a la que va el recorrido al llegar.
  // Ya en pantalla, la dirección pierde el llego=1 sin recargar: recargar, o volver atrás desde otra página,
  // pide el inicio sin cartel. El cartel visto sigue en pantalla hasta que se cierra o se sale.
  // Sin history.replaceState la dirección queda como está, y el cartel igual se cierra con su enlace.
  const sinLlego = () => {
    const { pathname, search, hash } = typeof location === 'object' && location ? location : {};
    // Sin URLSearchParams, o sin una ruta propia, el inicio a secas: el cartel sale solo en el inicio.
    if (typeof URLSearchParams !== 'function' || rutaPropia(pathname) === null) return '/';
    // Lo demás de la dirección (el ?anio= de las cifras, un #) se queda: recargar muestra lo mismo, sin el cartel.
    const parametros = new URLSearchParams(typeof search === 'string' ? search : '');
    parametros.delete('llego');
    const resto = parametros.toString();
    return `${pathname}${resto ? `?${resto}` : ''}${typeof hash === 'string' ? hash : ''}`;
  };

  function iniciarLlegada() {
    if (typeof document.querySelector !== 'function') return;
    const cartel = document.querySelector('[data-llegada]');
    if (!cartel) return;
    if (typeof history === 'object' && history && typeof history.replaceState === 'function') {
      // Un navegador que no deja cambiar la dirección (un documento sin origen) no rompe lo demás.
      try {
        history.replaceState(history.state, '', sinLlego());
      } catch {}
    }
    // Si el navegador devuelve esta misma página desde su caché (bfcache, al volver atrás), el cartel
    // seguiría ahí aunque la dirección ya no lo pida: se oculta.
    if (typeof addEventListener === 'function') {
      addEventListener('pageshow', (evento) => {
        if (evento?.persisted) cartel.hidden = true;
      });
    }
  }

  // ---- Los filtros desplegables de las listas (un <details> con enlaces; sin JavaScript ya funcionan).
  // Acá: uno abierto a la vez; se cierra con Esc (el foco vuelve al botón) o con un clic afuera; al abrir
  // se ve la opción elegida; y si son muchas, un campo para buscar entre ellas, sin tildes ni mayúsculas.
  const OPCIONES_PARA_BUSCAR = 12;
  const sinTildes = (texto) => String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function iniciarDesplegables() {
    const desplegables = [...document.querySelectorAll('details[data-desplegable]')];
    if (desplegables.length === 0) return;
    for (const desplegable of desplegables) {
      const boton = desplegable.querySelector('summary');
      const panel = desplegable.querySelector('.desplegable-panel');
      const lista = panel?.querySelector('.filtro-opciones');
      if (!boton || !panel || !lista) continue;
      const items = [...lista.querySelectorAll('li')];
      let campo = null;
      if (items.length > OPCIONES_PARA_BUSCAR) {
        const titulo = document.getElementById(desplegable.closest('[aria-labelledby]')?.getAttribute('aria-labelledby') ?? '')?.textContent ?? '';
        campo = document.createElement('input');
        campo.type = 'search';
        campo.className = 'desplegable-buscar';
        campo.placeholder = 'Buscar';
        campo.autocomplete = 'off';
        campo.setAttribute('aria-label', `Buscar ${titulo.trim().toLowerCase()}`);
        const nada = document.createElement('p');
        nada.className = 'desplegable-nada';
        nada.textContent = 'Ninguna opción con ese texto.';
        nada.hidden = true;
        nada.setAttribute('role', 'status');
        panel.prepend(campo);
        panel.append(nada);
        campo.addEventListener('input', () => {
          const buscado = sinTildes(campo.value).trim();
          let visibles = 0;
          for (const item of items) {
            const coincide = buscado === '' || sinTildes(item.textContent).includes(buscado);
            item.hidden = !coincide;
            if (coincide) visibles += 1;
          }
          nada.hidden = visibles > 0;
        });
        campo.addEventListener('keydown', (evento) => {
          if (evento.key === 'ArrowDown' || evento.key === 'Enter') {
            const primero = items.find((item) => !item.hidden)?.querySelector('a');
            if (!primero) return;
            evento.preventDefault();
            if (evento.key === 'Enter') primero.click();
            else primero.focus();
          }
        });
      }
      desplegable.addEventListener('toggle', () => {
        if (!desplegable.open) return;
        for (const otro of desplegables) if (otro !== desplegable) otro.open = false;
        const elegida = lista.querySelector('[aria-current="true"]');
        if (elegida) lista.scrollTop = Math.max(0, elegida.offsetTop - lista.offsetTop - lista.clientHeight / 2);
        if (campo && !matchMedia('(pointer: coarse)').matches) campo.focus();
      });
      // Las flechas recorren las opciones visibles.
      lista.addEventListener('keydown', (evento) => {
        if (evento.key !== 'ArrowDown' && evento.key !== 'ArrowUp') return;
        const enlaces = items.filter((item) => !item.hidden).map((item) => item.querySelector('a'));
        const i = enlaces.indexOf(document.activeElement);
        if (i === -1) return;
        evento.preventDefault();
        const siguiente = enlaces[i + (evento.key === 'ArrowDown' ? 1 : -1)];
        if (siguiente) siguiente.focus();
        else if (evento.key === 'ArrowUp' && campo) campo.focus();
      });
      desplegable.addEventListener('keydown', (evento) => {
        if (evento.key !== 'Escape' || !desplegable.open) return;
        evento.preventDefault();
        desplegable.open = false;
        boton.focus();
      });
    }
    document.addEventListener('click', (evento) => {
      for (const desplegable of desplegables) {
        if (desplegable.open && !desplegable.contains(evento.target)) desplegable.open = false;
      }
    });
  }

  iniciarBuscador();
  iniciarLlegada();
  iniciarDesplegables();
  iniciarContadores();
  iniciarCopiar();
  iniciarConfirmar();
})();
