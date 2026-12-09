#!/usr/bin/env bash
# Pruebas de los ejemplos con curl. No llaman a la API real: usan dos servidores locales.
#
#   - Prism (el mock oficial de OpenAPI) en el puerto 4010, levantado desde contract/openapi.json:
#     comprueba que cada script pida una ruta que existe en el contrato y lea su respuesta.
#   - Un servidor de Python en el puerto 4011 que responde un error con X-Codigo-Error y
#     X-Reintentable, y 401 si la cabecera Authorization no es la esperada. Si el pedido trae el
#     certificado de prueba bien armado, el código es CERT_RECIBIDO; si no, CERT_REQUERIDO. En
#     /v1/lento tarda 30 segundos en responder (para cortar un pedido a medias).
#
# Y verify-webhook.sh contra los vectores de sdk-conformance, si ENROLAMIENTO_VECTORES apunta a su
# carpeta vectors/ (sin la variable, esa parte se salta con un aviso).
#
#   bash curl/test/run.sh
#   ENROLAMIENTO_VECTORES=../sdk-conformance/vectors bash curl/test/run.sh
#
# Necesita bash, curl, openssl, jq, python3 y Node (npx baja Prism la primera vez).
# ENROLAMIENTO_PRISM, opcional, es la ruta a un ejecutable de Prism ya instalado.
set -euo pipefail

DIR_CURL="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RAIZ="$(cd "$DIR_CURL/.." && pwd)"
PUERTO_PRISM=4010
PUERTO_ERROR=4011
TEMPORAL="$(mktemp -d)"
PID_PRISM=''
PID_ERROR=''

# Valores de prueba: no son credenciales de nadie.
USUARIO_PRUEBA='11111111-1'
APIKEY_PRUEBA='clave-de-prueba-7f3a9c'
SECRETO_PRUEBA='secreto-de-prueba'
CLAVE_PFX_PRUEBA='clave-pfx-"de"-prueba\9'

terminar() {
  # Prism corre bajo npx, que lanza otro proceso: se termina el grupo entero.
  if [[ -n $PID_PRISM ]]; then kill -TERM -- "-$PID_PRISM" 2>/dev/null || kill -TERM "$PID_PRISM" 2>/dev/null || true; fi
  if [[ -n $PID_ERROR ]]; then kill -TERM -- "-$PID_ERROR" 2>/dev/null || kill -TERM "$PID_ERROR" 2>/dev/null || true; fi
  wait 2>/dev/null || true
  rm -rf "$TEMPORAL"
}
trap terminar EXIT

fallas=0
pruebas=0

bien() { pruebas=$((pruebas + 1)); printf 'ok    %s\n' "$1"; }
mal() {
  pruebas=$((pruebas + 1)); fallas=$((fallas + 1))
  printf 'FALLA %s\n' "$1"
  if [[ -s $TEMPORAL/salida ]]; then sed 's/^/      stdout: /' "$TEMPORAL/salida"; fi
  if [[ -s $TEMPORAL/errores ]]; then sed 's/^/      stderr: /' "$TEMPORAL/errores"; fi
}

# correr <nombre> <código esperado> <comando…>: corre el comando con la salida en
# $TEMPORAL/salida y $TEMPORAL/errores, y compara el código de salida.
correr() {
  local nombre=$1 esperado=$2 codigo=0
  shift 2
  "$@" >"$TEMPORAL/salida" 2>"$TEMPORAL/errores" || codigo=$?
  if [[ $codigo == "$esperado" ]]; then
    return 0
  fi
  printf '      se esperaba salir con %s y salió con %s\n' "$esperado" "$codigo" >>"$TEMPORAL/errores"
  mal "$nombre"
  return 1
}

# contiene <archivo> <texto>: el archivo tiene el texto literal.
contiene() { grep -qF -- "$2" "$TEMPORAL/$1"; }

# Un entorno limpio para cada script: sin las variables del usuario y sin su curl/.env.
entorno_limpio() {
  env -u ENROLAMIENTO_USUARIO -u ENROLAMIENTO_APIKEY -u ENROLAMIENTO_URL -u ENROLAMIENTO_SANDBOX \
    -u ENROLAMIENTO_WEBHOOK_SECRETO -u ENROLAMIENTO_AHORA_MS -u ENROLAMIENTO_TOLERANCIA_MS -u AMBIENTE \
    -u ENROLAMIENTO_CERTIFICADO -u ENROLAMIENTO_CERTIFICADO_CLAVE \
    ENROLAMIENTO_ARCHIVO_ENV="$TEMPORAL/no-existe.env" "$@"
}

con_credenciales() {
  entorno_limpio ENROLAMIENTO_USUARIO="$USUARIO_PRUEBA" ENROLAMIENTO_APIKEY="$APIKEY_PRUEBA" "$@"
}

esperar_puerto() {
  local puerto=$1 intentos=$2
  while ((intentos > 0)); do
    if [[ $(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$puerto/" || true) != 000 ]]; then
      return 0
    fi
    sleep 0.5
    intentos=$((intentos - 1))
  done
  return 1
}

puerto_libre() { [[ $(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$1/" || true) == 000 ]]; }

for puerto in "$PUERTO_PRISM" "$PUERTO_ERROR"; do
  if ! puerto_libre "$puerto"; then
    echo "El puerto $puerto está ocupado: libérelo y vuelva a correr las pruebas." >&2
    exit 1
  fi
done

# Cada proceso en segundo plano, en su propio grupo, para poder terminarlo con sus hijos.
set -m

echo "Levantando Prism en el puerto $PUERTO_PRISM…"
if [[ -n ${ENROLAMIENTO_PRISM:-} ]]; then
  "$ENROLAMIENTO_PRISM" mock "$RAIZ/contract/openapi.json" -p "$PUERTO_PRISM" -h 127.0.0.1 >"$TEMPORAL/prism.log" 2>&1 &
else
  npx --yes @stoplight/prism-cli@5.14.2 mock "$RAIZ/contract/openapi.json" -p "$PUERTO_PRISM" -h 127.0.0.1 >"$TEMPORAL/prism.log" 2>&1 &
fi
PID_PRISM=$!

# Un "certificado" de prueba: bytes cualquiera, también fuera de ASCII.
printf 'PFX\0\377de prueba' >"$TEMPORAL/prueba.pfx"

python3 - "$PUERTO_ERROR" "$USUARIO_PRUEBA:$APIKEY_PRUEBA" "$TEMPORAL/prueba.pfx" "$CLAVE_PFX_PRUEBA" \
  >"$TEMPORAL/error.log" 2>&1 <<'PY' &
import base64, json, sys, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

puerto, credencial = int(sys.argv[1]), sys.argv[2]
esperada = 'Basic ' + base64.b64encode(credencial.encode()).decode()
certificado = {'Data': base64.b64encode(open(sys.argv[3], 'rb').read()).decode(), 'Contrasenna': sys.argv[4]}

class Manejador(BaseHTTPRequestHandler):
    def responder(self):
        if self.path == '/v1/lento':
            time.sleep(30)
        if self.headers.get('Authorization') != esperada or self.headers.get('Accept') != 'application/json':
            self.send_response(401)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(b'{"Message":"Authorization has been denied for this request."}')
            return
        largo = int(self.headers.get('Content-Length') or 0)
        cuerpo = self.rfile.read(largo) if largo else b''
        codigo = 'SII_ERROR_CXN'
        if self.command == 'POST':
            try:
                recibido = json.loads(cuerpo) if self.headers.get('Content-Type') == 'application/json' else None
            except ValueError:
                recibido = None
            codigo = 'CERT_RECIBIDO' if recibido == certificado else 'CERT_REQUERIDO'
        self.send_response(500)
        self.send_header('Content-Type', 'text/plain')
        self.send_header('X-Codigo-Error', codigo)
        self.send_header('X-Reintentable', 'si')
        self.end_headers()
        self.wfile.write(f'{codigo}:Respuesta de prueba.'.encode())
    do_GET = do_POST = responder

ThreadingHTTPServer.daemon_threads = True
ThreadingHTTPServer(('127.0.0.1', puerto), Manejador).serve_forever()
PY
PID_ERROR=$!
set +m

if ! esperar_puerto "$PUERTO_PRISM" 240; then
  echo 'Prism no respondió en 120 segundos. Su salida:' >&2
  cat "$TEMPORAL/prism.log" >&2
  exit 1
fi
if ! esperar_puerto "$PUERTO_ERROR" 20; then
  echo 'El servidor de errores no respondió. Su salida:' >&2
  cat "$TEMPORAL/error.log" >&2
  exit 1
fi

MOCK="http://127.0.0.1:$PUERTO_PRISM"
ERROR="http://127.0.0.1:$PUERTO_ERROR"

echo
echo '== Llamadas a la API, contra Prism'

if correr 'check-account.sh sale 0 y muestra Total' 0 \
  con_credenciales ENROLAMIENTO_URL="$MOCK" bash "$DIR_CURL/check-account.sh"; then
  if contiene salida '"Total"'; then bien 'check-account.sh sale 0 y muestra Total'; else mal 'check-account.sh sale 0 y muestra Total'; fi
fi

if correr 'get-certification.sh sale 0 y muestra el Estado' 0 \
  con_credenciales ENROLAMIENTO_URL="$MOCK" bash "$DIR_CURL/get-certification.sh" 11111111-1; then
  if contiene salida '"Estado"'; then bien 'get-certification.sh sale 0 y muestra el Estado'; else mal 'get-certification.sh sale 0 y muestra el Estado'; fi
fi

if correr 'get-certification.sh sin RUT sale 2' 2 \
  con_credenciales ENROLAMIENTO_URL="$MOCK" bash "$DIR_CURL/get-certification.sh"; then
  bien 'get-certification.sh sin RUT sale 2'
fi

if correr 'list-caf.sh sin AMBIENTE sale 2' 2 \
  con_credenciales ENROLAMIENTO_URL="$MOCK" bash "$DIR_CURL/list-caf.sh" 1-9 33; then
  if contiene errores 'AMBIENTE'; then bien 'list-caf.sh sin AMBIENTE sale 2'; else mal 'list-caf.sh sin AMBIENTE sale 2'; fi
fi

if correr 'list-caf.sh con AMBIENTE=2 sale 2' 2 \
  con_credenciales ENROLAMIENTO_URL="$MOCK" AMBIENTE=2 bash "$DIR_CURL/list-caf.sh" 1-9 33; then
  bien 'list-caf.sh con AMBIENTE=2 sale 2'
fi

if correr 'list-caf.sh con AMBIENTE=0 sale 0 y muestra Cafs' 0 \
  con_credenciales ENROLAMIENTO_URL="$MOCK" AMBIENTE=0 bash "$DIR_CURL/list-caf.sh" 1-9 33; then
  if contiene salida '"Cafs"'; then bien 'list-caf.sh con AMBIENTE=0 sale 0 y muestra Cafs'; else mal 'list-caf.sh con AMBIENTE=0 sale 0 y muestra Cafs'; fi
fi

if correr 'list-caf.sh con un tipo que no es un número sale 2' 2 \
  con_credenciales ENROLAMIENTO_URL="$MOCK" AMBIENTE=0 bash "$DIR_CURL/list-caf.sh" 1-9 factura; then
  bien 'list-caf.sh con un tipo que no es un número sale 2'
fi

if correr 'sin ENROLAMIENTO_APIKEY sale 2 sin llamar' 2 \
  entorno_limpio ENROLAMIENTO_USUARIO="$USUARIO_PRUEBA" ENROLAMIENTO_URL="$MOCK" bash "$DIR_CURL/check-account.sh"; then
  if contiene errores 'ENROLAMIENTO_APIKEY'; then bien 'sin ENROLAMIENTO_APIKEY sale 2 sin llamar'; else mal 'sin ENROLAMIENTO_APIKEY sale 2 sin llamar'; fi
fi

if correr 'una URL http que no es local sale 2' 2 \
  con_credenciales ENROLAMIENTO_URL='http://api.enrolamiento.cl' bash "$DIR_CURL/check-account.sh"; then
  bien 'una URL http que no es local sale 2'
fi

# $1 se expande en el bash de adentro, no aquí.
# shellcheck disable=SC2016
if correr 'una ruta que no existe sale 1 con el status en stderr' 1 \
  con_credenciales ENROLAMIENTO_URL="$MOCK" bash -c 'source "$1/lib.sh"; llamar GET /v1/no-existe' _ "$DIR_CURL"; then
  if contiene errores 'HTTP 404' && [[ ! -s $TEMPORAL/salida ]]; then
    bien 'una ruta que no existe sale 1 con el status en stderr'
  else
    mal 'una ruta que no existe sale 1 con el status en stderr'
  fi
fi

echo
echo '== Errores y credenciales, contra el servidor de errores'

if correr 'un 500 sale 1 con X-Codigo-Error y X-Reintentable en stderr' 1 \
  con_credenciales ENROLAMIENTO_URL="$ERROR" bash "$DIR_CURL/check-account.sh"; then
  if contiene errores 'HTTP 500' && contiene errores 'SII_ERROR_CXN' && contiene errores 'X-Reintentable: si'; then
    bien 'un 500 sale 1 con X-Codigo-Error y X-Reintentable en stderr'
  else
    mal 'un 500 sale 1 con X-Codigo-Error y X-Reintentable en stderr'
  fi
fi

if ! grep -qF -- "$APIKEY_PRUEBA" "$TEMPORAL/salida" "$TEMPORAL/errores"; then
  bien 'la APIKey no aparece en la salida'
else
  mal 'la APIKey no aparece en la salida'
fi

# El .env completa lo que falta y no pisa el entorno: el usuario sale del archivo, la APIKey del
# entorno (la del archivo es otra y daría 401). Una línea con $(…) no se ejecuta.
cat >"$TEMPORAL/prueba.env" <<ENV
# comentario
ENROLAMIENTO_USUARIO=$USUARIO_PRUEBA
ENROLAMIENTO_APIKEY=otra-clave-que-no-sirve
ENROLAMIENTO_SANDBOX=\$(touch "$TEMPORAL/ejecutado")
PATH=/no-existe
ENV
if correr '.env completa sin pisar el entorno ni ejecutar nada' 1 \
  entorno_limpio ENROLAMIENTO_ARCHIVO_ENV="$TEMPORAL/prueba.env" ENROLAMIENTO_APIKEY="$APIKEY_PRUEBA" \
  ENROLAMIENTO_URL="$ERROR" bash "$DIR_CURL/check-account.sh"; then
  if contiene errores 'HTTP 500' && [[ ! -e $TEMPORAL/ejecutado ]]; then
    bien '.env completa sin pisar el entorno ni ejecutar nada'
  else
    mal '.env completa sin pisar el entorno ni ejecutar nada'
  fi
fi

cat >"$TEMPORAL/comillas.env" <<ENV
export ENROLAMIENTO_USUARIO="$USUARIO_PRUEBA"
ENROLAMIENTO_APIKEY='$APIKEY_PRUEBA'
ENV
if correr '.env acepta export y comillas' 1 \
  entorno_limpio ENROLAMIENTO_ARCHIVO_ENV="$TEMPORAL/comillas.env" ENROLAMIENTO_URL="$ERROR" \
  bash "$DIR_CURL/check-account.sh"; then
  if contiene errores 'HTTP 500'; then bien '.env acepta export y comillas'; else mal '.env acepta export y comillas'; fi
fi

# Un ~/.curlrc con `verbose` escribiría la cabecera Authorization en stderr: curl no lo lee.
mkdir -p "$TEMPORAL/casa"
printf 'verbose\n' >"$TEMPORAL/casa/.curlrc"
if ! HOME="$TEMPORAL/casa" CURL_HOME="$TEMPORAL/casa" curl -s -o /dev/null "$ERROR/" 2>&1 | grep -q '^> GET'; then
  mal 'el .curlrc de prueba activa verbose (sin él, la prueba siguiente no prueba nada)'
elif correr 'un ~/.curlrc con verbose no muestra Authorization' 1 \
  con_credenciales HOME="$TEMPORAL/casa" CURL_HOME="$TEMPORAL/casa" XDG_CONFIG_HOME="$TEMPORAL/casa" \
  ENROLAMIENTO_URL="$ERROR" bash "$DIR_CURL/check-account.sh"; then
  if contiene errores 'HTTP 500' && ! grep -qi 'Authorization' "$TEMPORAL/salida" "$TEMPORAL/errores"; then
    bien 'un ~/.curlrc con verbose no muestra Authorization'
  else
    mal 'un ~/.curlrc con verbose no muestra Authorization'
  fi
fi

# La carpeta temporal de llamar se borra: al terminar bien, con un error de la API y con Ctrl-C.
mkdir -p "$TEMPORAL/tmp-llamar"
correr 'llamar no deja carpetas temporales (200)' 0 \
  con_credenciales TMPDIR="$TEMPORAL/tmp-llamar" ENROLAMIENTO_URL="$MOCK" bash "$DIR_CURL/check-account.sh" || true
correr 'llamar no deja carpetas temporales (500)' 1 \
  con_credenciales TMPDIR="$TEMPORAL/tmp-llamar" ENROLAMIENTO_URL="$ERROR" bash "$DIR_CURL/check-account.sh" || true
if [[ -z $(ls -A "$TEMPORAL/tmp-llamar") ]]; then
  bien 'llamar no deja carpetas temporales'
else
  mal 'llamar no deja carpetas temporales'
fi

# Ctrl-C a mitad del pedido: la señal llega a todo el grupo, como desde la terminal. Con job control
# (set -m) el proceso en segundo plano tiene su propio grupo y no ignora SIGINT.
set -m
# shellcheck disable=SC2016
con_credenciales TMPDIR="$TEMPORAL/tmp-llamar" ENROLAMIENTO_URL="$ERROR" \
  bash -c 'source "$1/lib.sh"; llamar GET /v1/lento' _ "$DIR_CURL" >"$TEMPORAL/salida" 2>"$TEMPORAL/errores" &
pid_lento=$!
set +m
intentos=40
while [[ -z $(ls -A "$TEMPORAL/tmp-llamar") ]] && ((intentos > 0)); do sleep 0.25; intentos=$((intentos - 1)); done
if ((intentos == 0)); then
  kill -KILL -- "-$pid_lento" 2>/dev/null || true
  mal 'llamar cortado con Ctrl-C no deja la carpeta temporal (no llegó a crearla)'
else
  sleep 0.5
  kill -INT -- "-$pid_lento" 2>/dev/null || true
  wait "$pid_lento" 2>/dev/null || true
  if [[ -z $(ls -A "$TEMPORAL/tmp-llamar") ]]; then
    bien 'llamar cortado con Ctrl-C no deja la carpeta temporal'
  else
    mal 'llamar cortado con Ctrl-C no deja la carpeta temporal'
  fi
fi

# El trap de llamar vive en su subshell: el de quien la llama sigue en pie.
# shellcheck disable=SC2016
if correr 'llamar no pisa el trap EXIT de quien la llama' 0 \
  con_credenciales ENROLAMIENTO_URL="$MOCK" \
  bash -c 'source "$1/lib.sh"; trap "echo trap-del-llamador" EXIT; llamar GET /v1/certificaciones/stats >/dev/null' _ "$DIR_CURL"; then
  if contiene salida 'trap-del-llamador'; then
    bien 'llamar no pisa el trap EXIT de quien la llama'
  else
    mal 'llamar no pisa el trap EXIT de quien la llama'
  fi
fi

if correr 'list-caf.sh envía el certificado en el cuerpo' 1 \
  con_credenciales ENROLAMIENTO_URL="$ERROR" AMBIENTE=0 ENROLAMIENTO_CERTIFICADO="$TEMPORAL/prueba.pfx" \
  ENROLAMIENTO_CERTIFICADO_CLAVE="$CLAVE_PFX_PRUEBA" bash "$DIR_CURL/list-caf.sh" 76123456-K 33; then
  if contiene errores 'X-Codigo-Error: CERT_RECIBIDO' && ! contiene errores "$CLAVE_PFX_PRUEBA" \
    && ! contiene salida "$CLAVE_PFX_PRUEBA"; then
    bien 'list-caf.sh envía el certificado en el cuerpo'
  else
    mal 'list-caf.sh envía el certificado en el cuerpo'
  fi
fi

if correr 'list-caf.sh sin certificado manda un POST vacío' 1 \
  con_credenciales ENROLAMIENTO_URL="$ERROR" AMBIENTE=0 bash "$DIR_CURL/list-caf.sh" 76123456-K 33; then
  if contiene errores 'X-Codigo-Error: CERT_REQUERIDO'; then
    bien 'list-caf.sh sin certificado manda un POST vacío'
  else
    mal 'list-caf.sh sin certificado manda un POST vacío'
  fi
fi

if correr 'list-caf.sh con certificado y sin su clave sale 2' 2 \
  con_credenciales ENROLAMIENTO_URL="$ERROR" AMBIENTE=0 ENROLAMIENTO_CERTIFICADO="$TEMPORAL/prueba.pfx" \
  bash "$DIR_CURL/list-caf.sh" 76123456-K 33; then
  bien 'list-caf.sh con certificado y sin su clave sale 2'
fi

echo
echo '== verify-webhook.sh'

# Un aviso firmado ahora mismo, como lo firma la API.
printf '{"evento":"certificacion.finalizada","id":"entrega-local-1","rut":"11111111-1"}' >"$TEMPORAL/cuerpo.json"
fecha_ahora="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
firma_ahora="sha256=$({ printf '%s.' "$fecha_ahora"; cat "$TEMPORAL/cuerpo.json"; } \
  | openssl dgst -sha256 -hmac "$SECRETO_PRUEBA" | sed 's/^.*= *//')"

if correr 'firma recién hecha es válida' 0 \
  entorno_limpio ENROLAMIENTO_WEBHOOK_SECRETO="$SECRETO_PRUEBA" \
  bash "$DIR_CURL/verify-webhook.sh" "$TEMPORAL/cuerpo.json" "$fecha_ahora" "$firma_ahora"; then
  if contiene salida 'entrega-local-1'; then bien 'firma recién hecha es válida'; else mal 'firma recién hecha es válida'; fi
fi

if correr 'otro secreto es inválido' 1 \
  entorno_limpio ENROLAMIENTO_WEBHOOK_SECRETO='otro-secreto' \
  bash "$DIR_CURL/verify-webhook.sh" "$TEMPORAL/cuerpo.json" "$fecha_ahora" "$firma_ahora"; then
  bien 'otro secreto es inválido'
fi

# [[ a == b ]] sin comillas compara contra un patrón: sha256=* calzaría con cualquier firma.
if correr 'una firma con comodín es inválida' 1 \
  entorno_limpio ENROLAMIENTO_WEBHOOK_SECRETO="$SECRETO_PRUEBA" \
  bash "$DIR_CURL/verify-webhook.sh" "$TEMPORAL/cuerpo.json" "$fecha_ahora" 'sha256=*'; then
  bien 'una firma con comodín es inválida'
fi

if correr 'sin ENROLAMIENTO_WEBHOOK_SECRETO sale 2' 2 \
  entorno_limpio bash "$DIR_CURL/verify-webhook.sh" "$TEMPORAL/cuerpo.json" "$fecha_ahora" "$firma_ahora"; then
  if contiene errores 'ENROLAMIENTO_WEBHOOK_SECRETO'; then bien 'sin ENROLAMIENTO_WEBHOOK_SECRETO sale 2'; else mal 'sin ENROLAMIENTO_WEBHOOK_SECRETO sale 2'; fi
fi

if correr 'con dos argumentos sale 2' 2 \
  entorno_limpio ENROLAMIENTO_WEBHOOK_SECRETO="$SECRETO_PRUEBA" \
  bash "$DIR_CURL/verify-webhook.sh" "$TEMPORAL/cuerpo.json" "$fecha_ahora"; then
  bien 'con dos argumentos sale 2'
fi

if correr 'un cuerpo que no existe sale 2' 2 \
  entorno_limpio ENROLAMIENTO_WEBHOOK_SECRETO="$SECRETO_PRUEBA" \
  bash "$DIR_CURL/verify-webhook.sh" "$TEMPORAL/no-existe.json" "$fecha_ahora" "$firma_ahora"; then
  bien 'un cuerpo que no existe sale 2'
fi

# Dos valores JSON en el cuerpo, bien firmados: no es un evento.
printf '{"evento":"a"} {"evento":"b"}' >"$TEMPORAL/dos.json"
firma_dos="sha256=$({ printf '%s.' "$fecha_ahora"; cat "$TEMPORAL/dos.json"; } \
  | openssl dgst -sha256 -hmac "$SECRETO_PRUEBA" | sed 's/^.*= *//')"
if correr 'un cuerpo con dos JSON es inválido' 1 \
  entorno_limpio ENROLAMIENTO_WEBHOOK_SECRETO="$SECRETO_PRUEBA" \
  bash "$DIR_CURL/verify-webhook.sh" "$TEMPORAL/dos.json" "$fecha_ahora" "$firma_dos"; then
  bien 'un cuerpo con dos JSON es inválido'
fi

if correr 'ENROLAMIENTO_AHORA_MS que no es un número sale 2' 2 \
  entorno_limpio ENROLAMIENTO_WEBHOOK_SECRETO="$SECRETO_PRUEBA" ENROLAMIENTO_AHORA_MS=NaN \
  bash "$DIR_CURL/verify-webhook.sh" "$TEMPORAL/cuerpo.json" "$fecha_ahora" "$firma_ahora"; then
  bien 'ENROLAMIENTO_AHORA_MS que no es un número sale 2'
fi

# ENROLAMIENTO_AHORA_MS en el .env se ignora: con la hora en 0, la firma de ahora estaría vencida.
cat >"$TEMPORAL/ahora.env" <<ENV
ENROLAMIENTO_WEBHOOK_SECRETO=$SECRETO_PRUEBA
ENROLAMIENTO_AHORA_MS=0
ENV
if correr 'ENROLAMIENTO_AHORA_MS en el .env no cambia el reloj' 0 \
  entorno_limpio ENROLAMIENTO_ARCHIVO_ENV="$TEMPORAL/ahora.env" \
  bash "$DIR_CURL/verify-webhook.sh" "$TEMPORAL/cuerpo.json" "$fecha_ahora" "$firma_ahora"; then
  bien 'ENROLAMIENTO_AHORA_MS en el .env no cambia el reloj'
fi

if ! grep -qF -- "$SECRETO_PRUEBA" "$TEMPORAL/salida" "$TEMPORAL/errores"; then
  bien 'el secreto no aparece en la salida'
else
  mal 'el secreto no aparece en la salida'
fi

echo
echo '== Vectores de sdk-conformance'

if [[ -z ${ENROLAMIENTO_VECTORES:-} ]]; then
  echo 'AVISO: ENROLAMIENTO_VECTORES no está definida; se saltan los vectores de webhooks.'
  echo '       Apúntela a la carpeta vectors/ de sdk-conformance, en la etiqueta vectors-v3.'
elif [[ ! -f $ENROLAMIENTO_VECTORES/webhooks.json ]]; then
  echo "No está webhooks.json en ENROLAMIENTO_VECTORES." >&2
  fallas=$((fallas + 1))
else
  vectores="$ENROLAMIENTO_VECTORES/webhooks.json"
  total=$(jq '.casos | length' "$vectores")
  if ((total == 0)); then
    echo 'webhooks.json no trae casos.' >&2
    fallas=$((fallas + 1))
  fi
  # Las cabeceras de los vectores pueden venir en minúsculas: se buscan sin importar mayúsculas.
  # Es jq, no bash: $n es una variable de jq.
  # shellcheck disable=SC2016
  cabecera='def cabecera($n): (.entrada.cabeceras | to_entries | map(select(.key | ascii_downcase == $n)) | .[0].value) // "";'
  for ((i = 0; i < total; i++)); do
    caso="$(jq -c ".casos[$i]" "$vectores")"
    nombre="vector: $(jq -r '.nombre' <<<"$caso")"
    jq -r '.entrada.cuerpoBase64' <<<"$caso" | openssl base64 -d -A >"$TEMPORAL/vector.cuerpo"
    fecha="$(jq -r "$cabecera cabecera(\"x-enrolamiento-fecha\")" <<<"$caso")"
    firma="$(jq -r "$cabecera cabecera(\"x-enrolamiento-firma\")" <<<"$caso")"
    secreto="$(jq -r '.entrada.secreto' <<<"$caso")"
    ahora="$(jq -r '.entrada.ahora' <<<"$caso")"
    tolerancia="$(jq -r '.entrada.toleranciaMs // 300000' <<<"$caso")"
    if [[ $(jq -r '.esperado.valido' <<<"$caso") == true ]]; then
      if correr "$nombre" 0 entorno_limpio ENROLAMIENTO_WEBHOOK_SECRETO="$secreto" \
        ENROLAMIENTO_AHORA_MS="$ahora" ENROLAMIENTO_TOLERANCIA_MS="$tolerancia" \
        bash "$DIR_CURL/verify-webhook.sh" "$TEMPORAL/vector.cuerpo" "$fecha" "$firma"; then
        # Lo que imprime es el evento, igual al esperado.
        if jq -e --argjson esperado "$(jq -c '.esperado.evento' <<<"$caso")" '. == $esperado' \
          "$TEMPORAL/salida" >/dev/null 2>&1; then
          bien "$nombre"
        else
          mal "$nombre"
        fi
      fi
    else
      if correr "$nombre" 1 entorno_limpio ENROLAMIENTO_WEBHOOK_SECRETO="$secreto" \
        ENROLAMIENTO_AHORA_MS="$ahora" ENROLAMIENTO_TOLERANCIA_MS="$tolerancia" \
        bash "$DIR_CURL/verify-webhook.sh" "$TEMPORAL/vector.cuerpo" "$fecha" "$firma"; then
        if [[ ! -s $TEMPORAL/salida ]]; then bien "$nombre"; else mal "$nombre"; fi
      fi
    fi
  done
  echo "$total casos de webhooks.json"
fi

echo
if ((fallas > 0)); then
  echo "$fallas de $pruebas pruebas fallaron."
  exit 1
fi
echo "$pruebas pruebas, todas bien."
