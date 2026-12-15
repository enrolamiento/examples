// Los recorridos del Mini ERP en un navegador de verdad: Chromium y WebKit, en escritorio y en un
// teléfono de 390 px. Cada recorrido levanta su propio ERP en este proceso (testing/site.mjs, con el almacén en
// una carpeta temporal) y carga el widget desde un widget falso de esta misma máquina (testing/widget-falso.mjs):
// nada sale a la red.
//
// Un recorrido falla ante cualquier error de consola (una violación de CSP lo es), un error de la página o un
// pedido a otro origen que no sea el del ERP o el del widget falso. Las únicas excepciones de consola son los
// status >= 400 que el recorrido pide a propósito (una sesión que falla, una página que no existe), y
// `control_de_csp` es al revés: tiene que haber violaciones.
//
//   cd node/mini-erp/e2e && npm ci --ignore-scripts && npx playwright install chromium webkit
//   npm run recorridos
//   NAVEGADORES=chromium PANTALLAS=telefono RECORRIDOS=listas,telefono npm run recorridos
//   DETALLE=1 npm run recorridos         (también lo que pasa, no solo lo que falla)
//
// WebKit pide bibliotecas del sistema que no todas las distribuciones traen (en CI las instala --with-deps). Sin
// ellas, en el contenedor de Playwright de la misma versión, sin red, desde la raíz del repositorio:
//   podman run --rm --network=none --ipc=host --security-opt label=disable -v "$PWD:/repo" \
//     -w /repo/node/mini-erp/e2e mcr.microsoft.com/playwright:v1.64.0-noble node correr.mjs
//
// Las capturas van a capturas/ (ignorada por git), una por navegador, pantalla y recorrido, más las que cada
// recorrido saca a mitad de camino. No se comparan píxel a píxel: son para mirarlas.

import { chromium, webkit } from 'playwright';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { levantarSitio } from '../testing/site.mjs';
import { levantarWidgetFalso } from '../testing/widget-falso.mjs';
import { RECORRIDOS } from './recorridos.mjs';

const MOTORES = { chromium, webkit };
const PANTALLAS = {
  escritorio: { viewport: { width: 1280, height: 900 } },
  telefono: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};
const lista = (variable, porOmision) => (process.env[variable] ?? porOmision).split(',').map((s) => s.trim()).filter(Boolean);
const NAVEGADORES = lista('NAVEGADORES', 'chromium,webkit');
const ELEGIDAS = lista('PANTALLAS', 'escritorio,telefono');
const SOLO = process.env.RECORRIDOS ? lista('RECORRIDOS', '') : null;
const DETALLE = process.env.DETALLE === '1';
const CAPTURAS = new URL('./capturas/', import.meta.url);

for (const [que, nombres, validos] of [
  ['NAVEGADORES', NAVEGADORES, Object.keys(MOTORES)],
  ['PANTALLAS', ELEGIDAS, Object.keys(PANTALLAS)],
  ['RECORRIDOS', SOLO ?? [], RECORRIDOS.map((r) => r.nombre)],
]) {
  const desconocidos = nombres.filter((n) => !validos.includes(n));
  if (desconocidos.length > 0 || (que !== 'RECORRIDOS' && nombres.length === 0)) {
    console.error(`FALLA ${que}: ${desconocidos.length ? `no existe ${desconocidos.join(', ')}` : 'está vacía'} (se puede: ${validos.join(', ')})`);
    process.exit(1);
  }
}

// axe-core, para la revisión automática de accesibilidad. Se evalúa en la página con page.evaluate, que la CSP
// no bloquea: un <script> agregado sí lo estaría.
const AXE = await readFile(new URL('./node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
// Las faltas que hacen fallar un recorrido. Las moderadas y menores se listan, sin fallar.
const GRAVES = ['serious', 'critical'];

await rm(CAPTURAS, { recursive: true, force: true });
await mkdir(CAPTURAS, { recursive: true });
const widget = await levantarWidgetFalso();
const fallas = [];

// El foco: qué elemento lo tiene, si se ve (un contorno o una sombra, dentro de la ventana) y si viene después
// del anterior en el documento. Dentro del iframe del widget mira el documento del widget.
async function leerFoco(page) {
  const leer = () => {
    const el = document.activeElement;
    if (!el || el === document.body) return { nada: true };
    const estilo = getComputedStyle(el);
    const caja = el.getBoundingClientRect();
    const contorno = estilo.outlineStyle !== 'none' && parseFloat(estilo.outlineWidth) >= 2;
    const sombra = estilo.boxShadow !== 'none';
    const anterior = window.__focoAnterior;
    const enOrden = !anterior || !anterior.isConnected || anterior === el || Boolean(anterior.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    window.__focoAnterior = el;
    const enVista = caja.width > 0 && caja.height > 0 && caja.bottom > 0 && caja.right > 0 && caja.top < innerHeight && caja.left < innerWidth;
    // Un iframe (el widget, o el visor de PDF del navegador) dibuja su propio foco adentro: acá se mira que
    // esté a la vista y en orden.
    if (el.tagName === 'IFRAME') return { iframe: el.src, descripcion: `iframe ${el.getAttribute('title') ?? ''}`, visible: true, enVista, enOrden };
    const texto = (el.getAttribute('aria-label') || el.textContent || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    return {
      descripcion: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} «${texto}»`,
      id: el.id,
      texto,
      href: el.getAttribute('href'),
      visible: el.matches(':focus-visible') && (contorno || sombra),
      enVista,
      enOrden,
    };
  };
  const foco = await page.evaluate(leer);
  if (!foco.iframe?.startsWith(`${widget.url}/`)) return foco;
  const marco = page.frames().find((f) => f !== page.mainFrame() && f.url().startsWith(widget.url) && !f.isDetached());
  if (!marco) return foco;
  const adentro = await marco.evaluate(leer);
  return adentro.nada ? foco : { ...adentro, enElWidget: true };
}

async function recorrer(nombreNav, browser, pantalla, rec) {
  const etiqueta = `[${nombreNav} · ${pantalla}] ${rec.nombre}`;
  const propias = [];
  const ok = (condicion, mensaje) => {
    if (!condicion) propias.push(mensaje);
    if (DETALLE || !condicion) console.log(`${etiqueta} ${condicion ? 'OK   ' : 'FALLA'} ${mensaje}`);
    return condicion;
  };
  const igual = (real, esperado, mensaje) => ok(JSON.stringify(real) === JSON.stringify(esperado), `${mensaje} (${JSON.stringify(real)}${JSON.stringify(real) === JSON.stringify(esperado) ? '' : `, se esperaba ${JSON.stringify(esperado)}`})`);

  const sitios = [];
  const levantar = async (opciones = {}) => {
    const sitio = await levantarSitio({ widget: widget.url, ...opciones });
    sitios.push(sitio);
    return sitio;
  };
  const pedidosAlWidget = widget.pedidos.length;
  const sitio = await levantar(rec.sitio?.() ?? {});

  const ctx = await browser.newContext({
    ...PANTALLAS[pantalla],
    locale: 'es-CL',
    // Explícito: la preferencia de la máquina que corre los recorridos no se cuela.
    reducedMotion: rec.movimiento ?? 'no-preference',
    javaScriptEnabled: rec.javascript !== false,
    acceptDownloads: true,
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10_000);
  const violaciones = [];
  const errores = [];
  const solicitudes = [];
  const avisos = [];
  const transicionesSaltadas = [];
  page.on('console', (m) => {
    const texto = m.text();
    const url = m.location()?.url ?? '';
    if (/Content[- ]Security[- ]Policy|Refused to/i.test(texto)) return violaciones.push(texto);
    if (m.type() === 'warning') avisos.push(texto);
    if (m.type() !== 'error') return;
    // El navegador anota cada respuesta >= 400; las que el recorrido pidió a propósito no son un error de la página.
    const status = /status of (\d{3})/.exec(texto)?.[1];
    if (status && (rec.statusEsperados ?? []).some(([s, ruta]) => String(s) === status && ruta.test(url))) return;
    errores.push(`${texto} (${url})`);
  });
  page.on('pageerror', (e) => {
    // Chromium rechaza por su cuenta la transición automática entre páginas (@view-transition) cuando la
    // salta: otra navegación encima, la página ya se mostró o la ventana cambió de tamaño. Ningún script de la
    // página puede atender esa promesa (se probó con un oyente de pageswap y pagereveal inyectado antes que todo),
    // y la navegación termina bien: no es un error del ERP. Se cuenta aparte.
    if (/^InvalidStateError: Transition was aborted because of invalid state\./.test(String(e))) return transicionesSaltadas.push(String(e));
    errores.push(`pageerror en ${new URL(page.url()).pathname}: ${String(e)}`);
  });
  page.on('request', (r) => solicitudes.push(r.url()));
  if (rec.javascript !== false) {
    // Cada violación de CSP llega acá aunque la página navegue, también desde el iframe del widget.
    await page.exposeFunction('__violacionCsp', (v) => violaciones.push(v));
    await page.addInitScript(() => {
      // Con el elemento que la causó (para un atributo style, el evento llega a él): sin eso, una violación
      // que provoca el navegador al dibujar algo no dice qué fue.
      document.addEventListener('securitypolicyviolation', (e) => {
        const quien = e.target instanceof Element ? `<${e.target.tagName.toLowerCase()}${e.target.id ? `#${e.target.id}` : ''}${e.target.className && typeof e.target.className === 'string' ? `.${e.target.className.trim().split(/\s+/).join('.')}` : ''}>` : String(e.target?.nodeName ?? '');
        window.__violacionCsp(`${e.violatedDirective} ${e.blockedURI} ${e.sample} en ${quien} (${location.pathname})`);
      });
    });
  }

  // En WebKit, page.screenshot inyecta un <style> que la CSP bloquea: esas violaciones son de la captura, no
  // de la página, y se descartan.
  const capturar = async (sufijo) => {
    const antes = violaciones.length;
    await page.screenshot({ path: new URL(`${nombreNav}-${pantalla}-${rec.nombre}${sufijo ? `-${sufijo}` : ''}.png`, CAPTURAS).pathname, fullPage: true }).catch(() => {});
    await page.waitForTimeout(150);
    const nuevas = violaciones.splice(antes);
    violaciones.push(...nuevas.filter((v) => !/stylesheet|style-src/.test(v)));
  };

  const t = {
    page,
    ctx,
    sitio,
    widget,
    navegador: nombreNav,
    pantalla,
    telefono: pantalla === 'telefono',
    ok,
    igual,
    levantar,
    capturar,
    violaciones: () => violaciones,
    avisos: () => avisos,
    ir: (ruta, donde = sitio) => page.goto(`${donde.url}${ruta}`),
    // La ruta (con su query) de la página que se ve.
    ruta: () => {
      const url = new URL(page.url());
      return `${url.pathname}${url.search}`;
    },
    esperarRuta: (ruta) => page.waitForURL((url) => `${url.pathname}${url.search}` === ruta),
    // El iframe del widget falso, ya montado.
    marco: () => page.frameLocator('#portabilidad iframe'),
    foco: () => leerFoco(page),
    // Tab hasta que el foco cumpla `hasta`, revisando en cada paso que se vea y que vaya en el orden del documento.
    async tabular(hasta, { maximo = 80, atras = false } = {}) {
      for (let i = 0; i < maximo; i += 1) {
        await page.keyboard.press(atras ? 'Shift+Tab' : 'Tab');
        let foco = await leerFoco(page);
        if (foco.nada) continue;
        // Lo que entra con una transición (como «Saltar al contenido») se mira cuando terminó de entrar. Se
        // espera a sus animaciones y no un tiempo fijo: el reloj de WebKit sin pantalla a veces arranca tarde.
        if (!(foco.visible && foco.enVista)) {
          await page.evaluate(() =>
            Promise.race([Promise.all((document.activeElement?.getAnimations() ?? []).map((a) => a.finished)), new Promise((listo) => setTimeout(listo, 2000))]),
          );
          foco = { ...(await leerFoco(page)), enOrden: foco.enOrden };
        }
        ok(foco.visible && foco.enVista, `el foco se ve: ${foco.descripcion}${foco.visible && foco.enVista ? "" : ` (${foco.visible ? "" : "sin contorno"}${foco.enVista ? "" : " fuera de la vista"})`}`);
        if (!atras && !foco.enElWidget) ok(foco.enOrden, `el foco sigue el orden del documento: ${foco.descripcion}`);
        if (hasta(foco)) return foco;
      }
      throw new Error(`${maximo} veces Tab y el foco no llegó a donde se buscaba`);
    },
    // axe-core sobre la página como está. Falla con una falta grave; las demás se anotan.
    async axe(nombre) {
      await page.evaluate(AXE);
      const resultado = await page.evaluate(() =>
        // El iframe es del widget, no del ERP: se revisa en su propio proyecto.
        window.axe.run(document, { iframes: false, resultTypes: ['violations'] }),
      );
      const graves = resultado.violations.filter((v) => GRAVES.includes(v.impact));
      const leves = resultado.violations.filter((v) => !GRAVES.includes(v.impact));
      const describir = (v) => `${v.id} (${v.impact}, ${v.nodes.length}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`;
      ok(graves.length === 0, `accesibilidad en ${nombre}: sin faltas graves${graves.length ? `: ${graves.map(describir).join('; ')}` : ''}`);
      if (leves.length && DETALLE) console.log(`${etiqueta} nota  accesibilidad en ${nombre}: ${leves.map(describir).join('; ')}`);
      return resultado;
    },
  };

  try {
    await rec.correr(t);
  } catch (e) {
    // Dónde se cortó, en recorridos.mjs: con un timeout, el mensaje solo no dice qué se esperaba.
    const donde = /recorridos\.mjs:\d+/.exec(String(e.stack))?.[0];
    ok(false, `se cortó${donde ? ` en ${donde}` : ''}: ${String(e.message ?? e).split('\n')[0]}`);
  }

  // Lo que vale para todos los recorridos.
  if (!rec.esperaViolaciones) ok(violaciones.length === 0, `sin violaciones de CSP (${violaciones.length})${violaciones.length ? `: ${violaciones.join(' | ').slice(0, 400)}` : ''}`);
  ok(errores.length === 0, `sin errores de consola ni de la página (${errores.length})${errores.length ? `: ${errores.join(' | ').slice(0, 600)}` : ''}`);
  const propios = [...sitios.map((s) => s.url), widget.url].map((u) => `${u}/`);
  const externos = solicitudes.filter((u) => !propios.some((p) => u.startsWith(p)) && !/^(data|blob|about):/.test(u));
  ok(externos.length === 0, `sin pedidos a otro origen${externos.length ? `: ${[...new Set(externos)].join(', ')}` : ''}`);
  const alWidget = widget.pedidos.slice(pedidosAlWidget).filter((p) => !['GET /v1/enrolamiento.js', 'GET /v1/marco', 'GET /v1/marco.js', 'GET /v1/marco.css'].includes(p));
  ok(alWidget.length === 0, `al widget solo se le pide el cargador y su marco${alWidget.length ? `: ${alWidget.join(', ')}` : ''}`);

  // La captura va después de contar las violaciones.
  await capturar('');
  await ctx.close();
  for (const s of sitios) await s.cerrar();
  const nota = transicionesSaltadas.length ? ` (${transicionesSaltadas.length} transiciones de página saltadas por el navegador)` : '';
  console.log(`${etiqueta}: ${propias.length ? `FALLA (${propias.length})` : 'OK'}${nota}`);
  for (const f of propias) fallas.push(`${etiqueta}: ${f}`);
}

const elegidos = RECORRIDOS.filter((r) => SOLO === null || SOLO.includes(r.nombre));
let corridos = 0;
for (const nombreNav of NAVEGADORES) {
  console.log(`\n== ${nombreNav} ==`);
  let browser;
  try {
    browser = await MOTORES[nombreNav].launch();
    console.log(`[${nombreNav}] versión ${browser.version()}`);
  } catch (e) {
    fallas.push(`[${nombreNav}] no arrancó: ${String(e.message).split('\n')[0]}`);
    console.log(`[${nombreNav}] FALLA no arrancó: ${String(e.message).split('\n')[0]}`);
    continue;
  }
  for (const pantalla of ELEGIDAS) {
    for (const rec of elegidos) {
      // Un recorrido que es de una sola pantalla (`telefono`) no se repite en la otra.
      if (rec.pantallas && !rec.pantallas.includes(pantalla)) continue;
      await recorrer(nombreNav, browser, pantalla, rec);
      corridos += 1;
    }
  }
  await browser.close();
}
await widget.cerrar();

console.log(`\n${corridos} recorridos en ${NAVEGADORES.join(' y ')} (${ELEGIDAS.join(' y ')})`);
console.log(fallas.length ? `${fallas.length} FALLAS\n  ${fallas.join('\n  ')}` : 'TODO OK');
process.exit(fallas.length ? 1 : 0);
