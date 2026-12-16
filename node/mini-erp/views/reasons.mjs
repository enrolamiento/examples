// Por qué no llegó el respaldo, en palabras de quien usa el ERP. El receptor guarda el código que trae el aviso
// («El respaldo falló: SIN_ACCESO_MIPYME.»): sirve para soporte, pero no le dice a nadie qué pasó ni qué hacer.

const NO_LA_DETIENE = 'Esto no detiene la certificación de la empresa.';

// De los códigos del respaldo, los que dependen de la empresa. El resto son fallas de la copia: las atiende
// Enrolamiento, con el código.
const CODIGOS = {
  SIN_ACCESO_MIPYME: {
    texto: 'El certificado digital no tiene acceso a esta empresa en el facturador gratuito del SII.',
    hacer: [
      'Si la empresa lo usaba, quien la administra en el portal MiPyme del SII tiene que autorizar ahí al titular del certificado. Después, pide a Enrolamiento que repita la copia.',
      'Si nunca lo usó, no hay historia que traer: puede seguir sin estos datos.',
      NO_LA_DETIENE,
    ],
  },
  CERT_EXPIRADO: { texto: 'El certificado digital de la empresa venció.', hacer: ['Pide a Enrolamiento cómo seguir con un certificado vigente.', NO_LA_DETIENE] },
  CERT_REVOCADO: { texto: 'El certificado digital de la empresa fue revocado.', hacer: ['Pide a Enrolamiento cómo seguir con un certificado vigente.', NO_LA_DETIENE] },
  CERT_NO_CONFIGURADO: { texto: 'El SII no aceptó el certificado digital de la empresa.', hacer: ['Revisa que el certificado sirva para entrar al sitio del SII y pide a Enrolamiento cómo seguir.', NO_LA_DETIENE] },
  DEMASIADOS_DOCUMENTOS: { texto: 'La empresa tiene más documentos de los que la copia admite.', hacer: ['Escribe a Enrolamiento para ver cómo traerlos.', NO_LA_DETIENE] },
};

// { texto, hacer, codigo } del detalle que guardó el aviso. codigo: para soporte, o null si el detalle no traía uno.
export function motivoEnClaro(detalle) {
  const codigo = /^El respaldo falló: ([A-Z0-9_]{1,60})\.$/.exec(detalle ?? '')?.[1] ?? null;
  if (codigo === null) return { texto: detalle || 'El aviso no dijo el motivo.', hacer: ['Si se repite, escribe a Enrolamiento con este motivo.'], codigo };
  if (Object.hasOwn(CODIGOS, codigo)) return { ...CODIGOS[codigo], codigo };
  return { texto: 'La copia de los datos desde el SII no se pudo completar.', hacer: ['Escribe a Enrolamiento con el código de abajo: la copia se puede revisar y repetir.'], codigo };
}
