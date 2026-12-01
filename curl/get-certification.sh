#!/usr/bin/env bash
# Consulta la certificación de una empresa por su RUT.
# Es una lectura: no cambia nada y se puede repetir sin riesgo.
#
#   bash get-certification.sh 11111111-1
#
# El RUT es el de la empresa cliente que usted certifica, no el suyo como proveedor. Un 404 con
# un código de negocio significa que no hay certificación para ese RUT: la URL es correcta.
# Sale con 0 si la API respondió 200, 1 ante un error de la API o de red, 2 si falta un dato.
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

if (($# != 1)); then
  error_de_configuracion 'Uso: bash get-certification.sh <RUT de la empresa, con guion y dígito verificador>'
fi
rut=$1
if [[ ! $rut =~ ^[0-9]{1,8}-[0-9kK]$ ]]; then
  error_de_configuracion 'El RUT va sin puntos, con guion y dígito verificador: 11111111-1.'
fi

llamar GET "/v1/certificaciones/$rut/consultar" | formatear
