#!/usr/bin/env bash
# Verifica la firma de un aviso (webhook) de Enrolamiento, con openssl.
#
#   bash verify-webhook.sh <archivo con el cuerpo> <X-Enrolamiento-Fecha> <X-Enrolamiento-Firma>
#
# El archivo tiene que traer el cuerpo exacto que llegó, byte a byte: un JSON vuelto a formatear
# ya no calza con la firma. El secreto se lee de ENROLAMIENTO_WEBHOOK_SECRETO (del entorno o de
# curl/.env): es el de la suscripción, en Mi cuenta › Webhooks.
#
# Si la firma es válida, escribe el evento en stdout y sale con 0. Si no, sale con 1 sin escribir
# nada en stdout. Con un error de uso o de configuración, sale con 2.
#
# La firma: X-Enrolamiento-Firma es «sha256=» seguido del HMAC-SHA256, en hexadecimal, de
# «<X-Enrolamiento-Fecha>.» y los bytes del cuerpo, con el secreto como texto. La fecha tiene que
# estar a menos de 5 minutos de la hora actual, hacia atrás o hacia adelante: un aviso viejo
# repetido no pasa. El cuerpo, además, tiene que ser un objeto JSON en UTF-8 con «evento».
#
# Sirve para probar y para entender la firma, no para producción:
#   - bash no tiene una comparación en tiempo constante: la de abajo puede terminar antes en la
#     primera diferencia, y en teoría eso filtra cuánto de la firma acertó quien la mandó.
#   - openssl recibe el secreto como argumento (-hmac): mientras corre, otro usuario de la misma
#     máquina puede verlo con `ps`.
# En su servidor, use el SDK (`verificar`) o los ejemplos de sdk-conformance (snippets/webhooks/),
# que comparan en tiempo constante.
#
# Opcionales:
#   ENROLAMIENTO_TOLERANCIA_MS  la ventana, en milisegundos. Por omisión, 300000 (5 minutos).
#   ENROLAMIENTO_AHORA_MS       solo para pruebas: la hora actual, en milisegundos desde 1970, en
#                               lugar del reloj. Las pruebas la usan para correr los vectores, que
#                               tienen una hora fija. Se lee solo del entorno: en curl/.env se
#                               ignora.
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

if (($# != 3)); then
  error_de_configuracion 'Uso: bash verify-webhook.sh <archivo con el cuerpo> <X-Enrolamiento-Fecha> <X-Enrolamiento-Firma>'
fi
archivo=$1
if [[ ! -f $archivo || ! -r $archivo ]]; then
  error_de_configuracion 'El primer argumento tiene que ser un archivo legible, con el cuerpo exacto del aviso.'
fi
if [[ -z ${ENROLAMIENTO_WEBHOOK_SECRETO:-} ]]; then
  error_de_configuracion 'Falta ENROLAMIENTO_WEBHOOK_SECRETO: el secreto de la suscripción, en Mi cuenta › Webhooks.'
fi
tolerancia=${ENROLAMIENTO_TOLERANCIA_MS:-300000}
if [[ ! $tolerancia =~ ^[0-9]{1,15}$ ]]; then
  error_de_configuracion 'ENROLAMIENTO_TOLERANCIA_MS tiene que ser un número entero de milisegundos.'
fi
if [[ -n ${ENROLAMIENTO_AHORA_MS:-} ]]; then
  if [[ ! $ENROLAMIENTO_AHORA_MS =~ ^[0-9]{1,15}$ ]]; then
    error_de_configuracion 'ENROLAMIENTO_AHORA_MS tiene que ser un número entero de milisegundos.'
  fi
  ahora=$ENROLAMIENTO_AHORA_MS
else
  # GNU date entiende %3N (milisegundos); el de macOS no, y ahí basta con los segundos.
  ahora="$(date +%s%3N)"
  [[ $ahora =~ ^[0-9]+$ ]] || ahora=$(($(date +%s) * 1000))
fi
if ! command -v jq >/dev/null 2>&1; then
  error_de_configuracion 'Hace falta jq (https://jqlang.org) para leer el evento.'
fi

# Como las cabeceras HTTP, sin los espacios de los extremos.
recortar() {
  local valor=$1
  valor="${valor#"${valor%%[![:space:]]*}"}"
  printf '%s' "${valor%"${valor##*[![:space:]]}"}"
}
fecha="$(recortar "$2")"
firma="$(recortar "$3")"

invalido() {
  echo "Firma inválida: $1" >&2
  exit 1
}

[[ -n $fecha ]] || invalido 'falta X-Enrolamiento-Fecha.'
[[ $firma == sha256=* ]] || invalido 'X-Enrolamiento-Firma no empieza con sha256=.'

# El HMAC de «fecha.» seguido de los bytes del archivo, tal cual. openssl escribe
# «HMAC-SHA2-256(stdin)= <hex>» o «(stdin)= <hex>» según la versión: se queda el último campo.
esperada="$({ printf '%s.' "$fecha"; cat "$archivo"; } | openssl dgst -sha256 -hmac "$ENROLAMIENTO_WEBHOOK_SECRETO" | awk '{print $NF}')"
[[ $esperada =~ ^[0-9a-f]{64}$ ]] || error_de_configuracion 'openssl no calculó el HMAC-SHA256.'

# Las comillas importan: sin ellas, [[ == ]] compara contra un patrón y «sha256=*» calzaría con
# cualquier firma. No es una comparación en tiempo constante (vea arriba).
[[ "$esperada" == "${firma#sha256=}" ]] || invalido 'no calza con el cuerpo y el secreto.'

# La fecha, en ISO 8601 con desfase o Z: 2026-11-30T09:00:00-03:00, 2026-11-30T12:00:00.000Z.
# Se convierte a milisegundos con aritmética de bash, sin `date -d`, que no existe en macOS y que
# además aceptaría textos como «yesterday».
patron='^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(\.([0-9]+))?(Z|([+-])([0-9]{2}):([0-9]{2}))$'
[[ $fecha =~ $patron ]] || invalido 'X-Enrolamiento-Fecha no es una fecha ISO 8601 con zona horaria.'
anio=$((10#${BASH_REMATCH[1]})) mes=$((10#${BASH_REMATCH[2]})) dia=$((10#${BASH_REMATCH[3]}))
hora=$((10#${BASH_REMATCH[4]})) minuto=$((10#${BASH_REMATCH[5]})) segundo=$((10#${BASH_REMATCH[6]}))
fraccion="${BASH_REMATCH[8]}000"
milis=$((10#${fraccion:0:3}))
desfase=0
if [[ ${BASH_REMATCH[9]} != Z ]]; then
  horas_desfase=$((10#${BASH_REMATCH[11]})) minutos_desfase=$((10#${BASH_REMATCH[12]}))
  ((horas_desfase <= 23 && minutos_desfase <= 59)) || invalido 'X-Enrolamiento-Fecha tiene un desfase imposible.'
  desfase=$(((horas_desfase * 60 + minutos_desfase) * 60))
  [[ ${BASH_REMATCH[10]} == + ]] || desfase=$((-desfase))
fi
dias_del_mes=(0 31 28 31 30 31 30 31 31 30 31 30 31)
if ((anio % 4 == 0 && (anio % 100 != 0 || anio % 400 == 0))); then dias_del_mes[2]=29; fi
if ((mes < 1 || mes > 12 || dia < 1 || dia > dias_del_mes[mes] || hora > 23 || minuto > 59 || segundo > 59)); then
  invalido 'X-Enrolamiento-Fecha no es una fecha que exista.'
fi
# Días desde 1970-01-01 (el algoritmo days_from_civil de Howard Hinnant).
a=$((mes <= 2 ? anio - 1 : anio))
era=$(((a >= 0 ? a : a - 399) / 400))
anio_de_era=$((a - era * 400))
dia_del_anio=$(((153 * (mes > 2 ? mes - 3 : mes + 9) + 2) / 5 + dia - 1))
dia_de_era=$((anio_de_era * 365 + anio_de_era / 4 - anio_de_era / 100 + dia_del_anio))
dias=$((era * 146097 + dia_de_era - 719468))
instante=$((((dias * 24 + hora) * 60 + minuto) * 60 + segundo - desfase))
instante=$((instante * 1000 + milis))

diferencia=$((ahora - instante))
if ((diferencia < 0)); then diferencia=$((-diferencia)); fi
((diferencia <= tolerancia)) || invalido 'X-Enrolamiento-Fecha está fuera de la ventana de tolerancia: un aviso viejo o un reloj desfasado.'

# Recién con la firma y la fecha verificadas se lee el cuerpo: UTF-8 válido y un solo objeto JSON
# con «evento» de texto. Un evento desconocido pasa igual: la API puede agregar eventos nuevos.
iconv -f UTF-8 -t UTF-8 "$archivo" >/dev/null 2>&1 || invalido 'el cuerpo no es UTF-8.'
jq -e -s 'length == 1 and (.[0] | type == "object" and (.evento | type == "string"))' "$archivo" >/dev/null 2>&1 \
  || invalido 'el cuerpo no es un evento (un objeto JSON con «evento»).'

jq . "$archivo"
