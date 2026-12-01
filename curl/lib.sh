#!/usr/bin/env bash
# Lo que comparten los ejemplos: la configuración y una función, llamar, que hace el pedido con curl.
# Los ejemplos la cargan con `source`; no se corre sola.
#
# Configuración, del entorno o de curl/.env (el entorno manda: el archivo solo completa lo que falta):
#   ENROLAMIENTO_USUARIO   su usuario del portal de clientes.
#   ENROLAMIENTO_APIKEY    la «Llave de acceso» de Mi cuenta › API. Trátela como una contraseña.
#   ENROLAMIENTO_URL       opcional: otra dirección de la API. Por omisión, https://api.enrolamiento.cl.
#   ENROLAMIENTO_SANDBOX   opcional: con 1, https://sandbox.enrolamiento.cl (si no hay ENROLAMIENTO_URL).
#   ENROLAMIENTO_ARCHIVO_ENV  opcional: otro archivo en lugar de curl/.env.
set -euo pipefail

DIR_EJEMPLOS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Lee el archivo .env línea por línea, sin ejecutarlo: nunca se hace `source` de un .env, porque un
# $(…) adentro correría como un comando. Acepta CLAVE=valor, con `export ` delante o sin él, y el
# valor entre comillas simples o dobles (se toman tal cual, sin expandir nada). Sin comillas, un #
# precedido de un espacio abre un comentario. Solo carga ENROLAMIENTO_* y AMBIENTE: un PATH o un
# LD_PRELOAD en el archivo se ignoran. Una variable que ya tiene valor en el entorno no se pisa.
# ENROLAMIENTO_AHORA_MS tampoco se carga: cambia el reloj de verify-webhook.sh y es solo para las
# pruebas, que la pasan por el entorno; en un .env olvidado haría pasar avisos viejos.
cargar_env() {
  local archivo=$1 linea clave valor
  [[ -f $archivo ]] || return 0
  while IFS= read -r linea || [[ -n $linea ]]; do
    linea="${linea%$'\r'}"
    [[ $linea =~ ^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]] || continue
    clave="${BASH_REMATCH[2]}"
    valor="${BASH_REMATCH[3]}"
    [[ $clave == ENROLAMIENTO_* || $clave == AMBIENTE ]] || continue
    [[ $clave != ENROLAMIENTO_AHORA_MS ]] || continue
    [[ -z ${!clave:-} ]] || continue
    if [[ $valor =~ ^\"(.*)\"[[:space:]]*$ || $valor =~ ^\'(.*)\'[[:space:]]*$ ]]; then
      valor="${BASH_REMATCH[1]}"
    else
      valor="${valor%%[[:space:]]#*}"
      valor="${valor%"${valor##*[![:space:]]}"}"
    fi
    printf -v "$clave" '%s' "$valor"
    export "${clave?}"
  done <"$archivo"
}

cargar_env "${ENROLAMIENTO_ARCHIVO_ENV:-$DIR_EJEMPLOS/.env}"

if [[ ${ENROLAMIENTO_SANDBOX:-} == 1 ]]; then
  URL_BASE="${ENROLAMIENTO_URL:-https://sandbox.enrolamiento.cl}"
else
  URL_BASE="${ENROLAMIENTO_URL:-https://api.enrolamiento.cl}"
fi
URL_BASE="${URL_BASE%/}"

# Un error de configuración: no se envió nada. Sale con 2, como los SDK.
error_de_configuracion() {
  echo "$1" >&2
  exit 2
}

# llamar <método> <ruta> [json]: hace el pedido y escribe en stdout el cuerpo de la respuesta.
# Ante un status que no es 2xx escribe en stderr el status, X-Codigo-Error, X-Reintentable y el
# mensaje de la API, y sale con 1. Sin respuesta (red, tiempo agotado), sale con 1 también.
#
# Decida por X-Codigo-Error, nunca por el status: los rechazos de negocio llegan como HTTP 500.
#
# El cuerpo de la función corre en un subshell (los paréntesis): el trap que borra la carpeta
# temporal no pisa los traps de quien la llama, y un `exit` adentro sale de la función con ese
# código (con `set -e`, el script que la llamó sale también).
llamar() (
  local metodo=$1 ruta=$2 cuerpo=${3-}
  local faltan=()
  [[ -n ${ENROLAMIENTO_USUARIO:-} ]] || faltan+=(ENROLAMIENTO_USUARIO)
  [[ -n ${ENROLAMIENTO_APIKEY:-} ]] || faltan+=(ENROLAMIENTO_APIKEY)
  if ((${#faltan[@]} > 0)); then
    error_de_configuracion "Falta definir ${faltan[*]}, en el entorno o en curl/.env (vea .env.example). Su usuario y su APIKey están en el portal, Mi cuenta › API."
  fi
  # Las credenciales viajan solo por https; http, solo hacia su propia máquina (un mock, pruebas).
  if [[ ! $URL_BASE =~ ^https:// && ! $URL_BASE =~ ^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?$ ]]; then
    error_de_configuracion 'ENROLAMIENTO_URL tiene que empezar con https:// (http solo hacia localhost).'
  fi

  local temporal
  temporal="$(mktemp -d)"
  # La carpeta se borra al salir, también si se corta con Ctrl-C o con kill.
  trap 'rm -rf "$temporal"' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM

  local opciones=(
    --silent --show-error --fail-with-body
    --request "$metodo"
    --header 'Accept: application/json'
    --connect-timeout 10
    # Algunas operaciones consultan al SII y tardan decenas de segundos.
    --max-time 90
    --dump-header "$temporal/cabeceras"
    --output "$temporal/cuerpo"
    --write-out '%{http_code}'
    # El usuario y la APIKey van en la configuración que curl lee de stdin (-K -), no en la línea
    # de comandos: así no aparecen en `ps` ni en el historial. Es lo mismo que `curl -u usuario:apikey`:
    # curl arma la cabecera Authorization: Basic; este script nunca la ve ni la imprime.
    --config -
  )
  if [[ -n $cuerpo ]]; then
    # El cuerpo va en un archivo, no en la línea de comandos: puede traer la clave de un certificado.
    # mktemp -d crea la carpeta solo para usted (permisos 700).
    printf '%s' "$cuerpo" >"$temporal/pedido"
    opciones+=(--header 'Content-Type: application/json' --data-binary "@$temporal/pedido")
  elif [[ $metodo != GET ]]; then
    # Un POST sin cuerpo lleva Content-Length: 0; sin él, algunos servidores responden 411.
    opciones+=(--header 'Content-Length: 0')
  fi

  local credencial="$ENROLAMIENTO_USUARIO:$ENROLAMIENTO_APIKEY"
  credencial="${credencial//\\/\\\\}"
  credencial="${credencial//\"/\\\"}"

  local status
  # --disable va primero, o curl no lo respeta: así no lee el ~/.curlrc de usted. Un `verbose` o un
  # `trace` ahí escribiría en la pantalla la cabecera Authorization, con su usuario y su APIKey.
  if status="$(printf 'user = "%s"\n' "$credencial" | curl --disable "${opciones[@]}" "$URL_BASE$ruta")"; then
    cat "$temporal/cuerpo"
    exit 0
  fi

  if [[ -z $status || $status == 000 ]]; then
    echo "Sin respuesta de $URL_BASE: revise su conexión o vuelva a intentar." >&2
    exit 1
  fi
  echo "HTTP $status" >&2
  echo "X-Codigo-Error: $(cabecera "$temporal/cabeceras" X-Codigo-Error)" >&2
  echo "X-Reintentable: $(cabecera "$temporal/cabeceras" X-Reintentable)" >&2
  if [[ -s $temporal/cuerpo ]]; then
    # El mensaje de la API, para una persona. Una página HTML (un 404 o un 504 de la capa de
    # entrada) se acorta.
    echo "Respuesta: $(head -c 500 "$temporal/cuerpo" | tr -d '\r' | tr '\n' ' ')" >&2
  fi
  exit 1
)

# cabecera <archivo> <nombre>: el valor de la cabecera en la respuesta, o «(no vino)».
cabecera() {
  local valor
  valor="$(grep -i "^$2:" "$1" | tail -n 1 | cut -d: -f2- | tr -d '\r' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')" || true
  echo "${valor:-(no vino)}"
}

# Muestra un JSON con sangría si está jq; si no, tal cual llegó.
formatear() {
  if command -v jq >/dev/null 2>&1; then jq .; else cat; echo; fi
}
