"""Receptor de webhooks de Enrolamiento: verifica la firma, deduplica y responde rápido.

    uv run webhook-receiver/server.py

Python sin framework: el servidor HTTP de la biblioteca estándar (`http.server`), un hilo por pedido. Atiende
cualquier ruta. Escucha en 127.0.0.1, en el puerto de PUERTO (por omisión, el 3000). `http.server` es para desarrollo:
en producción, lleve las funciones de abajo a la aplicación que ya sirve (Django, Flask, FastAPI) o sírvalo detrás de
su proxy.

Enrolamiento solo entrega a direcciones https públicas con un certificado válido:
publique este servidor detrás de su proxy o de un túnel https para recibir avisos reales.
"""

from __future__ import annotations

import contextlib
import json
import os
import sys
import threading
from collections.abc import Callable, Mapping
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

from enrolamiento import EnrolamientoError, ErrorDeFirma, webhooks

TOPE_BYTES = 64 * 1024  # un aviso pesa menos de 1 KB

Registrar = Callable[[str], None]


class AvisosVistos:
    """Los avisos ya vistos. Un aviso puede llegar más de una vez, con el mismo `id`.

    En producción, guarde los identificadores en su base de datos, con un índice único: este conjunto se pierde al
    reiniciar el proceso.
    """

    def __init__(self) -> None:
        self._ids: set[str] = set()
        # Un hilo por pedido: dos entregas del mismo aviso a la vez no pasan las dos.
        self._candado = threading.Lock()

    def primera_vez(self, id_: str) -> bool:
        """`True` la primera vez que ve el `id`; `False` si ya lo vio."""
        with self._candado:
            if id_ in self._ids:
                return False
            self._ids.add(id_)
            return True


def verificar(
    metodo: str,
    cuerpo: bytes | None,
    cabeceras: webhooks.CabecerasDeWebhook,
    secreto: str | None,
    registrar: Registrar,
) -> tuple[int, dict[str, object] | None]:
    """Decide la respuesta a un pedido. Devuelve el status y, cuando es 204, el evento verificado.

    `cuerpo` es `None` si pasó de TOPE_BYTES.
    """
    # Cualquier ruta: escriba en el portal la que quiera. Otro método que POST recibe 405.
    if metodo != "POST":
        return 405, None
    if cuerpo is None:
        return 413, None
    if not secreto:
        registrar("Falta ENROLAMIENTO_WEBHOOK_SECRETO: el secreto de firma que el portal muestra una sola vez.")
        return 500, None

    # Verifique siempre antes de procesar, y sobre el cuerpo crudo: la firma cubre los bytes exactos.
    # verificar también rechaza un aviso con más de 5 minutos de diferencia con su reloj.
    try:
        return 204, webhooks.verificar(cuerpo, cabeceras, secreto=secreto)
    except ErrorDeFirma:
        return 401, None
    except EnrolamientoError as error:
        registrar(str(error))
        return 500, None


def procesar_una_vez(evento: Mapping[str, object], vistos: AvisosVistos, registrar: Registrar) -> None:
    """Procesa un aviso verificado, una sola vez por `id`."""
    # El id del aviso es el mismo en cada reintento.
    id_ = texto(evento, "id") or ""
    try:
        if vistos.primera_vez(id_):
            procesar(evento, registrar)
    except Exception as error:  # un aviso que falla no tumba al receptor
        registrar(f"No se pudo procesar el aviso {id_}: {error}")


def procesar(evento: Mapping[str, object], registrar: Registrar) -> None:
    match evento["evento"]:
        case "certificacion.finalizada":
            bloque = evento.get("respaldo")
            respaldo = texto(bloque, "estado") if isinstance(bloque, dict) else None
            resolucion = json.dumps(evento.get("resolucion"), ensure_ascii=False, separators=(",", ":"))
            registrar(f"Certificación finalizada: {texto(evento, 'rut')} {resolucion} {respaldo or 'sin respaldo'}")
        case "respaldo.finalizado":
            # Con "listo", respaldo.url se descarga con su usuario y su APIKey.
            bloque = evento.get("respaldo")
            bloque = bloque if isinstance(bloque, dict) else {}
            registrar(f"Respaldo {texto(bloque, 'estado')}: {texto(evento, 'rut')} {texto(bloque, 'codigo') or ''}")
        case "prueba":
            registrar("Llegó el aviso de «Enviar prueba».")
        case otro:
            # La API puede agregar eventos: uno que este receptor no conoce se ignora, sin fallar.
            registrar(f"Evento que este receptor no conoce: {otro}")


def texto(objeto: Mapping[str, Any], clave: str) -> str | None:
    """El valor de texto de una clave, o `None` si falta o no es texto."""
    valor = objeto.get(clave)
    return valor if isinstance(valor, str) else None


def crear_servidor(
    direccion: tuple[str, int], secreto: str, vistos: AvisosVistos, registrar: Registrar
) -> ThreadingHTTPServer:
    """El servidor HTTP del receptor, sin arrancar. Solo atiende: no sirve ningún archivo de la carpeta."""

    class Receptor(BaseHTTPRequestHandler):
        # HTTP/1.1 con `Connection: close`: el 204 no lleva cuerpo, así que Enrolamiento da la entrega por recibida
        # en cuanto llegan las cabeceras, sin esperar a que se cierre la conexión.
        protocol_version = "HTTP/1.1"

        def atender(self) -> None:
            if self.headers.get("Transfer-Encoding") is not None:
                # http.server no lee cuerpos por partes (chunked). Las entregas de Enrolamiento traen Content-Length.
                self.responder(411)
                return
            status, evento = verificar(self.command, self.leer_cuerpo_crudo(), self.headers, secreto, registrar)
            self.responder(status)
            if evento is not None:
                # Cualquier 2xx cuenta como entregado. Responda primero y procese después: pasados 10 segundos sin
                # respuesta, la entrega cuenta como fallida y se reintenta. Si su procesamiento tarda, mándelo a
                # una cola.
                procesar_una_vez(evento, vistos, registrar)

        def leer_cuerpo_crudo(self) -> bytes | None:
            """El cuerpo tal como llegó, o `None` si pasa de TOPE_BYTES."""
            if self.command != "POST":
                return b""
            try:
                largo = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                largo = 0
            if largo > TOPE_BYTES:
                # Lo descarta, hasta 1 MB, para que el cliente reciba el 413 en vez de una conexión cortada.
                restante = min(largo, 1024 * 1024)
                while restante > 0 and (trozo := self.rfile.read(min(restante, 64 * 1024))):
                    restante -= len(trozo)
                return None
            return self.rfile.read(max(largo, 0))

        def responder(self, status: int) -> None:
            self.send_response(status)
            if status == 405:
                self.send_header("Allow", "POST")
            if status != 204:
                self.send_header("Content-Length", "0")
            self.send_header("Connection", "close")
            self.end_headers()
            self.wfile.flush()

        # Cualquier método pasa por atender(), que responde 405 a todo lo que no es POST.
        do_POST = do_GET = do_HEAD = do_PUT = do_PATCH = do_DELETE = do_OPTIONS = atender  # noqa: N815

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002 - el nombre lo fija http.server
            # Sin una línea por pedido: la terminal muestra solo lo que registra el receptor.
            pass

    return ThreadingHTTPServer(direccion, Receptor)


def puerto_de_entorno(texto_puerto: str | None) -> int | None:
    """El puerto de PUERTO, el 3000 si no está definida, o `None` si no es un puerto."""
    if not texto_puerto:
        return 3000
    if not texto_puerto.isascii() or not texto_puerto.isdigit() or not 1 <= int(texto_puerto) <= 65535:
        return None
    return int(texto_puerto)


def main() -> int:
    def registrar(linea: str) -> None:
        print(linea, flush=True)

    secreto = os.environ.get("ENROLAMIENTO_WEBHOOK_SECRETO", "")
    if secreto == "":
        print(
            "Falta ENROLAMIENTO_WEBHOOK_SECRETO: el secreto de firma que el portal muestra una sola vez.",
            file=sys.stderr,
        )
        return 2
    puerto = puerto_de_entorno(os.environ.get("PUERTO"))
    if puerto is None:
        print("PUERTO no es un puerto: use un número de 1 a 65535, o no la defina para usar el 3000.", file=sys.stderr)
        return 2

    with crear_servidor(("127.0.0.1", puerto), secreto, AvisosVistos(), registrar) as servidor:
        registrar(f"Receptor escuchando en el puerto {puerto}")
        with contextlib.suppress(KeyboardInterrupt):  # Ctrl+C lo detiene
            servidor.serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
