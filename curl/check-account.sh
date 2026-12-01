#!/usr/bin/env bash
# La primera llamada: cuántas certificaciones tiene su cuenta y en qué estado están.
# Es una lectura: no cambia nada y se puede repetir sin riesgo. No necesita ningún RUT.
#
#   bash check-account.sh
#
# Una cuenta nueva responde 200 con "Total": 0: la credencial funciona.
# Sale con 0 si la API respondió 200, 1 ante un error de la API o de red, 2 si falta configuración.
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

llamar GET /v1/certificaciones/stats | formatear
