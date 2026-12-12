// «Portabilidad en vivo»: lo que el modo alojado le pide a la API con la llave de la prueba.
//
// Solo lo usa hosted.mjs. Quien integra en su sistema no necesita nada de esto: crea la sesión con su
// usuario y su APIKey (server.mjs) y nunca ve una llave de la prueba.
//
//   POST /trial/v1/canje                { pase }     → la llave, a dónde llegan los avisos y con qué secreto
//   GET  /trial/v1/estado               con la llave → cuántas empresas quedan y cuáles están en curso
//   POST /v1/portabilidad/sesiones      con la llave → la sesión del widget para una empresa real
//
// La llave va en la cabecera X-Enrolamiento-Trial, nunca junto al usuario y la APIKey. Ni la llave ni el pase
// se escriben en un log.

const ESPERA_MS = 30_000;
const FORMA_DEL_PASE = /^pase_[A-Za-z0-9_-]{43}$/;
const FORMA_DE_LA_LLAVE = /^trial_[A-Za-z0-9_-]{43}$/;
const LOCALES = ['127.0.0.1', 'localhost'];

// Por qué la API no creó la sesión, según X-Enrolamiento-Trial-Motivo.
const MOTIVOS = {
  apagado: 'La prueba no está disponible en este momento.',
  sin_trial: 'Su prueba ya no está abierta. Vuelva a entrar desde el portal de Enrolamiento.',
  sin_lugar: 'Ya usó las empresas de la prueba. Puede seguir con las que ya empezó.',
  solo_reales: 'La prueba es solo con empresas reales.',
};

export class ErrorDelTrial extends Error {
  constructor(status, codigo, mensaje) {
    super(mensaje);
    this.name = 'ErrorDelTrial';
    // Lo que ve el navegador: un código y un texto, nunca lo que respondió la API.
    this.paraElNavegador = { status, cuerpo: { error: codigo, mensaje } };
  }
}

// La API configurada: https, o esta máquina (las pruebas). Nunca con usuario o contraseña en la dirección.
export function apiPermitida(urlBase) {
  let url;
  try {
    url = new URL(urlBase);
  } catch {
    return false;
  }
  if (url.username !== '' || url.password !== '') return false;
  return url.protocol === 'https:' || (url.protocol === 'http:' && LOCALES.includes(url.hostname));
}

async function pedir(urlBase, ruta, opciones) {
  if (!apiPermitida(urlBase)) throw new ErrorDelTrial(500, 'API_MAL_CONFIGURADA', 'La dirección de la API no es https.');
  try {
    // Sin seguir redirecciones: la llave no se le manda a otro host.
    return await fetch(new URL(ruta, urlBase), { ...opciones, redirect: 'manual', signal: AbortSignal.timeout(ESPERA_MS) });
  } catch {
    throw new ErrorDelTrial(502, 'API_SIN_RESPUESTA', 'No pudimos hablar con Enrolamiento. Intente de nuevo en unos minutos.');
  }
}

async function cuerpoJson(respuesta) {
  try {
    const cuerpo = await respuesta.json();
    return cuerpo !== null && typeof cuerpo === 'object' ? cuerpo : null;
  } catch {
    return null;
  }
}

// Cambia el pase por la llave. null si el pase no sirve (no tiene la forma, venció, ya se usó).
export async function canjear(urlBase, pase) {
  if (typeof pase !== 'string' || !FORMA_DEL_PASE.test(pase)) return null;
  const respuesta = await pedir(urlBase, '/trial/v1/canje', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ pase }),
  });
  if (respuesta.status !== 200) {
    await respuesta.body?.cancel().catch(() => {});
    if (respuesta.status === 401) return null;
    throw new ErrorDelTrial(502, 'CANJE_FALLIDO', 'No pudimos abrir su prueba. Vuelva a entrar desde el portal de Enrolamiento.');
  }
  const cuerpo = await cuerpoJson(respuesta);
  if (cuerpo === null || typeof cuerpo.llave !== 'string' || !FORMA_DE_LA_LLAVE.test(cuerpo.llave)) {
    throw new ErrorDelTrial(502, 'CANJE_FALLIDO', 'No pudimos abrir su prueba. Vuelva a entrar desde el portal de Enrolamiento.');
  }
  return { llave: cuerpo.llave, webhooks: leerWebhooks(cuerpo.webhooks), estado: leerEstado(cuerpo) };
}

// El estado de la prueba, o null si la llave ya no sirve.
export async function estado(urlBase, llave) {
  const respuesta = await pedir(urlBase, '/trial/v1/estado', { headers: { 'X-Enrolamiento-Trial': llave, Accept: 'application/json' } });
  if (respuesta.status !== 200) {
    await respuesta.body?.cancel().catch(() => {});
    return null;
  }
  return leerEstado(await cuerpoJson(respuesta));
}

// Quién crea las sesiones del widget en el modo alojado: lo mismo que enrolamiento.portabilidad.sesiones,
// con la llave de la prueba en vez del usuario y la APIKey. Siempre una sesión real.
export function sesionesDelTrial({ urlBase, llave }) {
  return {
    async crear({ rut }) {
      const respuesta = await pedir(urlBase, '/v1/portabilidad/sesiones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Enrolamiento-Trial': llave },
        body: JSON.stringify({ rut, prueba: false }),
      });
      if (respuesta.status === 200 || respuesta.status === 201) {
        const cuerpo = await cuerpoJson(respuesta);
        if (typeof cuerpo?.client_secret === 'string') return { client_secret: cuerpo.client_secret };
        throw new ErrorDelTrial(502, 'SESION_FALLIDA', 'Enrolamiento no entregó la sesión. Intente de nuevo.');
      }
      await respuesta.body?.cancel().catch(() => {});
      if (respuesta.status === 401) throw new ErrorDelTrial(401, 'ENTRE_DE_NUEVO', MOTIVOS.sin_trial);
      const motivo = respuesta.headers.get('x-enrolamiento-trial-motivo')?.trim() ?? '';
      if (respuesta.status === 403 && Object.hasOwn(MOTIVOS, motivo)) throw new ErrorDelTrial(403, motivo.toUpperCase(), MOTIVOS[motivo]);
      throw new ErrorDelTrial(502, 'SESION_FALLIDA', 'Enrolamiento no creó la sesión. Intente de nuevo en unos minutos.');
    },
  };
}

// { url, secreto }, o null si el canje no los trajo (la prueba sirve igual, sin avisos).
function leerWebhooks(webhooks) {
  if (webhooks === null || typeof webhooks !== 'object') return null;
  return typeof webhooks.url === 'string' && typeof webhooks.secreto === 'string' && webhooks.secreto !== '' ? { url: webhooks.url, secreto: webhooks.secreto } : null;
}

// Solo lo que se muestra: números y, de cada empresa, su RUT y su estado.
function leerEstado(cuerpo) {
  const entero = (valor) => (Number.isInteger(valor) && valor >= 0 && valor <= 100 ? valor : 0);
  const empresas = Array.isArray(cuerpo?.empresas) ? cuerpo.empresas : [];
  return {
    maximo: entero(cuerpo?.maximo),
    quedan: entero(cuerpo?.quedan),
    empresas: empresas
      .filter((e) => e !== null && typeof e === 'object' && typeof e.rut === 'string' && /^\d{7,8}-[0-9K]$/.test(e.rut))
      .map((e) => ({ rut: e.rut, estado: e.estado === 'confirmada' ? 'confirmada' : 'reservada' })),
  };
}
