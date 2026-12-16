// Lo que guardó el receptor de avisos, en palabras de la empresa que usa el ERP. El receptor anota el detalle para
// quien integra («El respaldo falló: SIN_ACCESO_MIPYME.»): sirve para soporte, pero no le dice a nadie qué pasó ni
// qué hacer.

const NO_LA_DETIENE = 'Esto no detiene tu certificación ante el SII.';
const CERTIFICADO_NUEVO = 'Escríbenos para seguir con un certificado vigente.';

// De los códigos del respaldo, los que dependen de la empresa. El resto son fallas de la copia: las atiende
// soporte, con el código.
const CODIGOS = {
  SIN_ACCESO_MIPYME: {
    texto: 'Tu certificado digital no tiene acceso a tu empresa en el facturador gratuito del SII.',
    hacer: [
      'Si usabas el facturador gratuito, quien administra tu empresa en el portal MiPyme del SII tiene que autorizar ahí al titular del certificado. Después, escríbenos para repetir la copia.',
      'Si nunca lo usaste, no hay historia que traer: puedes seguir sin estos datos.',
      NO_LA_DETIENE,
    ],
  },
  CERT_EXPIRADO: { texto: 'Tu certificado digital venció.', hacer: [CERTIFICADO_NUEVO, NO_LA_DETIENE] },
  CERT_REVOCADO: { texto: 'Tu certificado digital fue revocado.', hacer: [CERTIFICADO_NUEVO, NO_LA_DETIENE] },
  CERT_NO_CONFIGURADO: { texto: 'El SII no aceptó tu certificado digital.', hacer: ['Revisa que tu certificado sirva para entrar al sitio del SII y escríbenos para seguir.', NO_LA_DETIENE] },
  DEMASIADOS_DOCUMENTOS: { texto: 'Tu empresa tiene más documentos de los que podemos copiar de una vez.', hacer: ['Escríbenos para ver cómo traerlos.', NO_LA_DETIENE] },
};

// Los detalles de notices.mjs que no traen un código, por cómo empiezan.
const SIN_CODIGO = [
  ['La certificación terminó sin respaldo', 'Tu activación terminó sin una copia de tus datos del SII.', 'Si usabas el facturador gratuito, escríbenos para revisarlo. Si no, puedes empezar a trabajar sin ellos.'],
  ['El respaldo venció', 'La copia de tus datos venció antes de que la guardáramos.', 'Escríbenos para pedir una nueva.'],
  ['Falló la importación', 'Tus datos llegaron, pero no los pudimos guardar.', 'Escríbenos para revisarlo.'],
  ['Se cortó la importación', 'La carga de tus datos se interrumpió.', 'Escríbenos para repetirla.'],
];

// { texto, hacer, tecnico } del detalle de un error. tecnico: el código o el detalle original, para soporte, o null
// si el texto ya es el detalle.
export function motivoEnClaro(detalle) {
  const codigo = /^El respaldo falló: ([A-Z0-9_]{1,60})\.$/.exec(detalle ?? '')?.[1];
  if (codigo !== undefined) {
    if (Object.hasOwn(CODIGOS, codigo)) return { ...CODIGOS[codigo], tecnico: codigo };
    return { texto: 'No pudimos completar la copia de tus datos desde el SII.', hacer: ['Escríbenos con el detalle de abajo: la copia se puede revisar y repetir.'], tecnico: codigo };
  }
  const conocido = SIN_CODIGO.find(([inicio]) => detalle?.startsWith(inicio));
  if (conocido) return { texto: conocido[1], hacer: [conocido[2]], tecnico: detalle };
  return { texto: detalle || 'No sabemos el motivo.', hacer: ['Escríbenos para revisarlo.'], tecnico: null };
}

// El mensaje de la espera, para cualquier fase: lo que muestra la página mientras consulta /estado. null: nada que
// agregar al título.
export function mensajeEnClaro({ fase, detalle }) {
  if (fase === 'error') return motivoEnClaro(detalle).texto;
  if (!detalle) return null;
  if (fase === 'esperando') return 'Seguimos reuniendo tus documentos en el SII. Si son muchos, puede tardar más de una hora.';
  return detalle.replace(/^Respaldo importado: /, 'Llegaron ');
}
