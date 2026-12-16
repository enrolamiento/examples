// El recorrido: monta el widget con la marca del ERP y, al terminar, muestra la espera de los datos.
// Es un script clásico, no un módulo: `Enrolamiento` lo dejó global el script del widget.
//
// Lo que este archivo pinta es solo la presentación del ERP alrededor del widget: el esqueleto mientras
// carga, el avance de la copia, la espera del aviso y la salida de «Simular el aviso». Lo que el widget
// dice adentro de su recuadro (sus pasos, sus mensajes) es del widget y no se repite acá.

// La marca llega en atributos data- del <body>, no en un script en línea: la CSP no lo dejaría correr.
const marca = { nombre: document.body.dataset.marcaNombre, color: document.body.dataset.marcaColor };

const seccionWidget = document.querySelector('#widget');
const cargando = document.querySelector('#cargando');
const esperando = document.querySelector('#esperando');
const cajaDeError = document.querySelector('#recorrido-error');
const textoDeError = document.querySelector('#recorrido-error-texto');
const acciones = document.querySelector('#esperando-acciones');
const bloqueAvance = document.querySelector('#avance');
const textoAvance = document.querySelector('#avance-texto');
const barraAvance = document.querySelector('#avance-barra');

function mostrarError(texto) {
  textoDeError.textContent = texto;
  cajaDeError.hidden = false;
}

// Le pide una sesión al servidor del ERP. La APIKey vive ahí; acá llega solo el client_secret.
async function pedirSesion(ruta) {
  const respuesta = await fetch(ruta, { method: 'POST' });
  const cuerpo = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) throw new Error(cuerpo.mensaje ?? `El servidor respondió ${respuesta.status}.`);
  return cuerpo.client_secret;
}

let portabilidad;
let turno = 0;

async function empezar() {
  // Si llega otro «Reintentar» mientras se espera la sesión, este pedido queda viejo y no monta nada.
  const miTurno = ++turno;
  cajaDeError.hidden = true;
  esperando.hidden = true;
  bloqueAvance.hidden = true;
  seccionWidget.hidden = false;
  cargando.hidden = false;
  // Sin el script del widget no hay recorrido: se dice en vez de quedar en «Preparando la sesión…».
  if (typeof Enrolamiento !== 'function') {
    cargando.hidden = true;
    seccionWidget.hidden = true;
    mostrarError('No pudimos abrir la activación. Revisa tu conexión o tu bloqueador de contenido, y recarga la página.');
    // Para quien integra.
    console.info('No cargó el script del widget (enrolamiento.js): revise ENROLAMIENTO_WIDGET en el .env.');
    return;
  }
  let clientSecret;
  try {
    clientSecret = await pedirSesion('/sesion');
  } catch (error) {
    if (miTurno === turno) {
      // Sin sesión, el recuadro del widget quedaría vacío: se oculta hasta «Reintentar».
      cargando.hidden = true;
      seccionWidget.hidden = true;
      mostrarError(`No pudimos abrir la activación. ${error.message}`);
    }
    return;
  }
  if (miTurno !== turno) return;

  portabilidad?.unmount();
  // Solo las claves básicas de la apariencia: funcionan igual con o sin marca blanca. El logo se
  // publica en el portal; el widget no lo toma de acá.
  portabilidad = Enrolamiento().portabilidad({
    clientSecret,
    locale: 'es-CL',
    appearance: { nombre: marca.nombre, variables: { colorPrimary: marca.color } },
  });

  // Los oyentes se registran antes de montar: un client_secret mal formado avisa por `error` un
  // instante después de mount, y un oyente que llega tarde no lo ve.
  portabilidad.on('ready', () => {
    cargando.hidden = true;
  });
  // No es el fin del recorrido: también llega por un rechazo que la empresa corrige en el widget, y
  // el widget le muestra el mensaje. Acá queda anotado para quien depura.
  portabilidad.on('error', (e) => console.info(`El widget avisó un error: ${e.codigo}`));
  // Sirve para la pantalla. Lo que el ERP activa, lo activa el webhook certificacion.finalizada.
  portabilidad.on('completed', () => {
    // Quien terminó con el teclado tiene el foco en el widget, que se oculta: el foco se iría a la nada y el
    // próximo Tab empezaría desde arriba de la página. Pasa al título de la espera, que se lee y sigue en orden.
    const conElFoco = typeof seccionWidget.contains === 'function' && seccionWidget.contains(document.activeElement);
    seccionWidget.hidden = true;
    bloqueAvance.hidden = true;
    esperando.hidden = false;
    if (conElFoco && typeof tituloEspera.focus === 'function') {
      tituloEspera.tabIndex = -1;
      tituloEspera.focus();
    }
    esperarAviso();
  });
  // La sesión vence a los 60 minutos: se pide otra para la misma empresa, sin reiniciar el guion, y el
  // widget sigue sin recargarse.
  portabilidad.on('session_expired', async () => {
    try {
      portabilidad.update({ clientSecret: await pedirSesion('/sesion?seguir=1') });
    } catch (error) {
      mostrarError(`No pudimos continuar la activación. ${error.message}`);
    }
  });

  // Opcional: el avance de la copia de los documentos, para mostrarlo también fuera del widget. Un
  // cargador que no conoce el evento nunca lo dispara, y el bloque queda oculto.
  portabilidad.on('progress', (e) => {
    // Después de completed, un avance atrasado no vuelve a mostrar el bloque.
    if (esperando.hidden) pintarAvance(e?.avance);
  });

  portabilidad.mount('#portabilidad');
}

// --- El avance de la copia ---------------------------------------------------------------------
// Mientras el widget dice «Respaldando tu información», la copia de los documentos desde el SII
// puede durar más de una hora. El evento `progress` trae { etapa, listados, completos,
// proximo_intento }, y llega de afuera: lo que no tiene la forma esperada no se pinta.

const ETAPAS = ['buscando', 'copiando', 'revisando', 'reintentando'];
const esCantidad = (n) => Number.isInteger(n) && n >= 0;

// El avance en palabras, o null si no tiene la forma esperada. Una función pura, para probarla sin
// navegador. Sin porcentaje ni tiempo estimado: la copia depende del SII.
function leerAvance(avance, ahora = Date.now()) {
  if (typeof avance !== 'object' || avance === null || !ETAPAS.includes(avance.etapa)) return null;
  const { etapa, listados, completos, proximo_intento: proximo } = avance;
  // Los dos números llegan juntos, o los dos en null mientras no se sabe cuántos documentos son.
  const hayNumeros = listados !== null || completos !== null;
  if (hayNumeros && !(esCantidad(listados) && esCantidad(completos) && completos <= listados)) return null;
  const hora = proximo === null ? null : new Date(proximo);
  if (hora !== null && (typeof proximo !== 'string' || Number.isNaN(hora.getTime()))) return null;

  const conteo = hayNumeros ? `${completos.toLocaleString('es-CL')} de ${listados.toLocaleString('es-CL')}` : null;
  let texto;
  if (etapa === 'buscando') texto = 'Buscando los documentos en el SII…';
  else if (etapa === 'copiando') texto = conteo ? `Copiando documentos desde el SII: ${conteo}` : 'Copiando documentos desde el SII';
  else if (etapa === 'revisando') texto = conteo ? `Revisando los documentos: ${conteo}` : 'Revisando los documentos';
  else {
    texto = `${conteo ? `${conteo}. ` : ''}Algunos documentos no bajaron; se reintenta solo.`;
    // La hora del navegador. Una hora ya pasada no se muestra: el intento ya salió.
    if (hora !== null && hora.getTime() > ahora) {
      const hhmm = [hora.getHours(), hora.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
      texto += ` Próximo intento a las ${hhmm}.`;
    }
  }
  // En buscando, o sin números, la barra queda indeterminada: sin value, el navegador la anima.
  const barra = etapa !== 'buscando' && hayNumeros && listados > 0 ? { valor: completos, maximo: listados } : null;
  return { texto, barra };
}

function pintarAvance(avance) {
  const leido = leerAvance(avance);
  if (leido === null) return;
  textoAvance.textContent = leido.texto;
  if (leido.barra) {
    barraAvance.max = leido.barra.maximo;
    barraAvance.value = leido.barra.valor;
  } else {
    barraAvance.removeAttribute('value');
  }
  bloqueAvance.hidden = false;
}

// --- Esperando el aviso ------------------------------------------------------------------------
// La página consulta GET /estado cada 2 segundos y pinta en qué va el aviso: esperando, importando, error
// o listo. Al llegar, la marca verde y, un momento después, el inicio.
// En modo prueba, el estado trae también la salida de «Simular el aviso», que el servidor corre como
// proceso hijo con argumentos fijos. Lo que escribe el CLI se pinta como texto, nunca como HTML.

const PUERTO = location.port || '80';
// El comando que corre el servidor, tal cual. El script mini-erp:aviso es el mismo, en el puerto 3000.
const COMANDO = `enrolamiento webhooks enviar certificacion.finalizada --url http://localhost:${PUERTO}/webhooks/certificacion`;
const A_MANO =
  PUERTO === '3000'
    ? 'npm run mini-erp:aviso'
    : `node --env-file=.env node_modules/enrolamiento/dist/cli.js webhooks enviar certificacion.finalizada --url http://localhost:${PUERTO}/webhooks/certificacion`;

// Al llegar, el inicio. Se va un momento después de pintar la marca verde, para que se vea; el enlace
// sirve a quien no quiere esperar.
const PAUSA_AL_LLEGAR = 1200;
// El inicio con el cartel «Tus datos ya están aquí». La misma dirección para el enlace y para la ida sola: el
// servidor muestra el cartel solo con llego=1, y ui.js se lo quita a la dirección para que no se repita.
const INICIO_AL_LLEGAR = '/?llego=1';
// Las líneas del CLI entran de a una, con esta pausa. Con movimiento reducido entran todas juntas.
const PAUSA_ENTRE_LINEAS = 90;
// Si se juntan más líneas que esto, entran todas de una: la pantalla no se queda atrás del comando.
const TOPE_DE_LA_COLA = 24;
const sinMovimiento = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const tituloEspera = document.querySelector('#esperando h2');
const puntoEspera = document.querySelector('#esperando-punto');
const detalleEspera = document.querySelector('#esperando-detalle');

// El título y el color del punto en cada fase. Una fase que no está en la tabla se pinta como esperando.
const TITULO_DE_FASE = {
  esperando: 'Estamos trayendo tus datos',
  importando: 'Estamos cargando tus datos…',
  error: 'No pudimos traer tus datos',
  listo: `Tus datos ya están en ${marca.nombre}`,
};

let consulta = null;
let panel = null;
// Una consulta que llega después de otra más nueva no pinta nada: mostraría un estado viejo.
let ultimaConsulta = 0;

// Un elemento con su clase y su texto. textContent: lo que trae el servidor nunca se lee como HTML.
function crear(etiqueta, clase, texto) {
  const elemento = document.createElement(etiqueta);
  if (clase) elemento.className = clase;
  if (texto !== undefined) elemento.textContent = texto;
  return elemento;
}

function linea(textoAntes, comando) {
  const parrafo = crear('p', 'tenue', textoAntes);
  parrafo.append(crear('code', null, comando));
  return parrafo;
}

function pintarFase(fase) {
  const conocida = Object.hasOwn(TITULO_DE_FASE, fase) ? fase : 'esperando';
  tituloEspera.textContent = TITULO_DE_FASE[conocida];
  puntoEspera.dataset.fase = conocida;
}

function pintarDetalle(texto, esError) {
  // Vacío, el CSS lo oculta: el párrafo sigue en la página para que el lector de pantalla oiga lo que llega.
  detalleEspera.textContent = texto ?? '';
  detalleEspera.classList.toggle('recorrido-detalle-error', esError);
}

// Arma el panel una vez. `simulable` es el modo prueba: el estado trae la simulación. En modo real no hay
// nada que pulsar: los datos llegan solos.
function armarPanel(simulable) {
  panel = {};
  if (!simulable) return;
  const raiz = crear('div', 'simular recorrido-simular');
  const fila = crear('div', 'recorrido-simular-fila');
  const boton = crear('button', 'boton boton-primario', 'Simular el aviso');
  boton.type = 'button';
  boton.addEventListener('click', simularAviso);
  fila.append(boton, crear('code', 'recorrido-a-mano', A_MANO));

  // La salida del CLI: una cabecera con en qué va el comando y las líneas, de a una, siguiendo el final.
  const cli = crear('div', 'recorrido-cli');
  cli.hidden = true;
  const cabecera = crear('div', 'recorrido-cli-cabecera');
  const estadoCli = crear('span', 'recorrido-cli-estado');
  cabecera.append(crear('span', null, 'Salida del CLI'), estadoCli);
  const salida = crear('pre', 'recorrido-cli-salida');
  // Se puede desplazar con el teclado: una caja con barra de desplazamiento tiene que poder recibir el foco.
  salida.tabIndex = 0;
  salida.setAttribute('aria-label', 'Salida del CLI');
  const codigo = crear('code');
  salida.append(codigo);
  cli.append(cabecera, salida);

  const mensaje = crear('p', 'simular-mensaje');
  mensaje.setAttribute('role', 'status');
  raiz.append(
    crear('p', 'recorrido-simular-titulo', 'Solo en modo prueba, para quien integra'),
    linea('Los datos llegan con un aviso firmado de Enrolamiento, no con esta pantalla. En la prueba lo manda usted, con el botón o con el comando en otra terminal. El aviso: ', 'certificacion.finalizada'),
    fila,
    linea('El botón le pide al servidor del ERP que corra el CLI del SDK, que firma el aviso con su secreto y deja el respaldo de ejemplo para descargar: ', COMANDO),
    cli,
    mensaje,
  );
  Object.assign(panel, { boton, cli, estadoCli, salida, codigo, mensaje });
  acciones.replaceChildren(raiz);
}

// --- La salida del CLI, de a una línea ------------------------------------------------------------
// El servidor manda la salida entera en cada consulta. Se agregan solo las líneas nuevas; si lo mostrado ya
// no es el comienzo de lo que llega (otra corrida, o el servidor recortó las primeras), se rehace.

let mostradas = [];
let cola = [];
let reloj = null;

// Si quien lee está al final, se lo sigue; si subió a leer algo, no se le mueve la salida.
const estaAlFinal = (caja) => caja.scrollHeight - caja.scrollTop - caja.clientHeight < 32;

function agregarLinea(texto) {
  const seguir = estaAlFinal(panel.salida);
  panel.codigo.append(crear('span', 'recorrido-linea', texto));
  if (seguir) panel.salida.scrollTop = panel.salida.scrollHeight;
}

function soltarLinea() {
  reloj = null;
  if (cola.length === 0) return;
  agregarLinea(cola.shift());
  if (cola.length > 0) reloj = setTimeout(soltarLinea, PAUSA_ENTRE_LINEAS);
}

function vaciarSalida() {
  clearTimeout(reloj);
  reloj = null;
  cola = [];
  mostradas = [];
  panel.codigo.replaceChildren();
}

function pintarLineas(lineas) {
  const sigue = lineas.length >= mostradas.length && mostradas.every((texto, i) => texto === lineas[i]);
  const nuevas = sigue ? lineas.slice(mostradas.length) : lineas;
  // Al rehacer, todo entra de una: no se repite de a poco lo que ya se había leído.
  const deUna = !sigue || sinMovimiento;
  if (!sigue) vaciarSalida();
  mostradas = [...lineas];
  if (deUna) {
    for (const texto of nuevas) agregarLinea(texto);
    return;
  }
  cola.push(...nuevas);
  if (cola.length > TOPE_DE_LA_COLA) {
    clearTimeout(reloj);
    reloj = null;
    while (cola.length > 0) agregarLinea(cola.shift());
    return;
  }
  if (reloj === null) soltarLinea();
}

// En qué va el comando, para la cabecera de la salida y el mensaje anunciable: corriendo, bien o mal.
function resultadoDe({ corriendo, termino, codigo }) {
  if (corriendo) return { estado: 'corriendo', cabecera: 'corriendo…', mensaje: 'Corriendo el comando…' };
  if (!termino) return { estado: '', cabecera: '', mensaje: '' };
  if (codigo === 0) {
    return { estado: 'bien', cabecera: 'terminó · código 0', mensaje: 'El comando terminó bien: el receptor aceptó el aviso y descargó el respaldo.' };
  }
  if (codigo === null) return { estado: 'mal', cabecera: 'no terminó', mensaje: 'El comando no terminó. Revise la salida y vuelva a intentarlo.' };
  return {
    estado: 'mal',
    cabecera: `terminó · código ${codigo}`,
    mensaje: `El comando terminó con el código ${codigo}. Revise la salida y vuelva a intentarlo.`,
  };
}

function pintarSimulacion(simulacion) {
  const { corriendo, lineas } = simulacion;
  const resultado = resultadoDe(simulacion);
  panel.boton.disabled = corriendo;
  // Si falló, el mismo botón lo vuelve a correr.
  if (resultado.estado === 'mal') panel.boton.textContent = 'Reintentar';
  pintarLineas(lineas);
  panel.cli.hidden = lineas.length === 0 && !corriendo;
  panel.estadoCli.textContent = resultado.cabecera;
  panel.estadoCli.dataset.estado = resultado.estado;
  panel.mensaje.textContent = resultado.mensaje;
  panel.mensaje.dataset.estado = resultado.estado;
}

// Llegó: la marca verde, el enlace y, un momento después, el inicio con el cartel de llegada.
function llegar(estado) {
  clearInterval(consulta);
  pintarFase('listo');
  pintarDetalle(estado.mensaje, false);
  const ver = crear('a', 'boton recorrido-ver', 'Ver mis datos');
  ver.href = INICIO_AL_LLEGAR;
  acciones.append(ver);
  setTimeout(() => location.assign(INICIO_AL_LLEGAR), PAUSA_AL_LLEGAR);
}

async function consultarEstado() {
  const miConsulta = ++ultimaConsulta;
  let estado;
  try {
    const respuesta = await fetch('/estado?para=pantalla', { cache: 'no-store' });
    if (!respuesta.ok) throw new Error(String(respuesta.status));
    estado = await respuesta.json();
  } catch {
    if (miConsulta !== ultimaConsulta) return;
    pintarDetalle('No pudimos revisar en qué van tus datos. Lo intentamos de nuevo en unos segundos.', true);
    return;
  }
  if (miConsulta !== ultimaConsulta) return;
  if (estado.fase === 'listo') {
    llegar(estado);
    return;
  }
  if (!panel) armarPanel(estado.simulacion !== undefined);
  pintarFase(estado.fase);
  pintarDetalle(estado.mensaje, estado.fase === 'error');
  if (estado.simulacion && panel.boton) pintarSimulacion(estado.simulacion);
}

function esperarAviso() {
  if (consulta !== null) return;
  consultarEstado();
  consulta = setInterval(consultarEstado, 2000);
}

async function simularAviso() {
  panel.boton.disabled = true;
  // Otra corrida: la salida anterior se va, y la nueva entra de a una.
  vaciarSalida();
  panel.mensaje.textContent = 'Corriendo el comando…';
  panel.mensaje.dataset.estado = 'corriendo';
  try {
    const respuesta = await fetch('/simular', { method: 'POST' });
    // 409: ya hay uno corriendo. La consulta muestra su salida igual.
    if (respuesta.status !== 202 && respuesta.status !== 409) {
      fallarSimulacion(`El servidor respondió ${respuesta.status} al simular el aviso.`);
      return;
    }
  } catch {
    fallarSimulacion('No se pudo hablar con el servidor del ERP. ¿Sigue corriendo?');
    return;
  }
  consultarEstado();
}

function fallarSimulacion(texto) {
  panel.mensaje.textContent = texto;
  panel.mensaje.dataset.estado = 'mal';
  panel.boton.textContent = 'Reintentar';
  panel.boton.disabled = false;
}

document.querySelector('#reintentar').addEventListener('click', empezar);
empezar();
