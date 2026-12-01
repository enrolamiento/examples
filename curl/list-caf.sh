#!/usr/bin/env bash
# Lista los CAF que el SII autorizó a una empresa para un tipo de documento.
# Es una lectura: no timbra ni anula nada, y repetirla no cambia nada en el SII.
#
#   AMBIENTE=0 bash list-caf.sh 11111111-1 33
#
# AMBIENTE es obligatorio en este ejemplo: 0 es homologación (certificación) y 1 es producción.
# La API, si falta, opera en producción; por eso aquí no tiene valor por omisión.
# Con el RUT 1-9 la API no consulta al SII: responde un CAF de ejemplo, del folio 1 al 10.
#
# Consulta al SII y puede tardar decenas de segundos. Si responde SII_ERROR_CXN (reintentable),
# repita después de 30 segundos; vea https://developers.enrolamiento.cl/docs/errores-y-reintentos/.
# Sale con 0 si la API respondió 200, 1 ante un error de la API o de red, 2 si falta un dato.
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

if (($# != 2)); then
  error_de_configuracion 'Uso: AMBIENTE=0 bash list-caf.sh <RUT de la empresa> <tipo de documento: 33, 39, 61…>'
fi
rut=$1
tipo=$2
if [[ ${AMBIENTE:-} != 0 && ${AMBIENTE:-} != 1 ]]; then
  error_de_configuracion 'Falta AMBIENTE, o no es 0 ni 1: 0 es homologación y 1 es producción. Defínalo en el entorno o en curl/.env.'
fi
if [[ ! $rut =~ ^[0-9]{1,8}-[0-9kK]$ ]]; then
  error_de_configuracion 'El RUT va sin puntos, con guion y dígito verificador: 11111111-1.'
fi
if [[ ! $tipo =~ ^[0-9]{1,3}$ ]]; then
  error_de_configuracion 'El tipo de documento es el código del SII: 33 factura, 39 boleta, 61 nota de crédito…'
fi

# El certificado digital va en el cuerpo: el PFX en base64 y su clave. Sin él, la API responde
# CERT_REQUERIDO, salvo con el RUT 1-9 y los RUT de prueba de su cuenta.
cuerpo=''
if [[ -n ${ENROLAMIENTO_CERTIFICADO:-} ]]; then
  if [[ ! -f $ENROLAMIENTO_CERTIFICADO ]]; then
    error_de_configuracion 'ENROLAMIENTO_CERTIFICADO no es un archivo: indique la ruta al .pfx del certificado.'
  fi
  if [[ -z ${ENROLAMIENTO_CERTIFICADO_CLAVE:-} ]]; then
    error_de_configuracion 'Falta ENROLAMIENTO_CERTIFICADO_CLAVE, la clave del .pfx.'
  fi
  if ! command -v jq >/dev/null 2>&1; then
    error_de_configuracion 'Para enviar el certificado hace falta jq (https://jqlang.org).'
  fi
  # jq lee los dos valores del entorno: así la clave no pasa por la línea de comandos.
  cuerpo="$(DATOS_PFX="$(openssl base64 -A -in "$ENROLAMIENTO_CERTIFICADO")" \
    jq -n '{Data: env.DATOS_PFX, Contrasenna: env.ENROLAMIENTO_CERTIFICADO_CLAVE}')"
fi

llamar POST "/v1/caf/$rut/listar/$tipo?ambiente=$AMBIENTE" "$cuerpo" | formatear
