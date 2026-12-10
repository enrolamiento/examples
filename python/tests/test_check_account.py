"""quickstart/check_account.py contra una API falsa, con las credenciales en el entorno, como al correrlo."""

from __future__ import annotations

import base64
import os
import subprocess
import sys
import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import check_account
import pytest
from api_falsa import ESTADISTICAS, ApiFalsa
from conftest import Salida

CARPETA = Path(__file__).resolve().parent.parent


@pytest.fixture(autouse=True)
def entorno(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENROLAMIENTO_USUARIO", "11111111-1")
    monkeypatch.setenv("ENROLAMIENTO_APIKEY", "apikey-de-prueba")
    monkeypatch.delenv("ENROLAMIENTO_URL", raising=False)


def correr(api: ApiFalsa, salida: Salida) -> int:
    return check_account.ejecutar(api.cliente(check_account.opciones()), salida.salida, salida.errores)


def test_imprime_el_total_y_los_estados(api: ApiFalsa, salida: Salida) -> None:
    api.responder(200, ESTADISTICAS)

    assert correr(api, salida) == 0, salida.errores.getvalue()
    assert salida.salida.getvalue() == (
        "Certificaciones: 3970\n  Completada: 3300\n  Creada:     120\n  EnProgreso: 410\n  Error:      140\n"
    )
    pedido = api.unico_pedido()
    assert pedido.metodo == "GET"
    assert pedido.url == "https://api.enrolamiento.cl/v1/certificaciones/stats"
    assert pedido.cabeceras["authorization"] == "Basic " + base64.b64encode(b"11111111-1:apikey-de-prueba").decode()


def test_cuenta_nueva(api: ApiFalsa, salida: Salida) -> None:
    api.responder(200, '{ "Total": 0, "PorEstado": {}, "PorEtapa": {}, "PorPasoEnSII": {} }')

    assert correr(api, salida) == 0, salida.errores.getvalue()
    assert salida.salida.getvalue() == "Su cuenta todavía no tiene certificaciones. La credencial funciona.\n"


def test_status_401(api: ApiFalsa, salida: Salida) -> None:
    api.responder(401, '{ "Message": "Authorization has been denied for this request." }')

    assert correr(api, salida) == 1
    assert salida.errores.getvalue() == "401: revise ENROLAMIENTO_USUARIO y ENROLAMIENTO_APIKEY.\n"


def test_limite_de_llamadas(api: ApiFalsa, salida: Salida) -> None:
    # Un 409 sin X-Codigo-Error: la API pide esperar 60 segundos, más que la espera máxima del SDK, que no reintenta.
    # Con los reintentos por omisión, para ver que no reintenta.
    api.responder(409, "")
    cliente = api.cliente(check_account.opciones(), max_reintentos=2)

    assert check_account.ejecutar(cliente, salida.salida, salida.errores) == 1
    assert salida.errores.getvalue() == "409: se alcanzó el límite de llamadas. Espere al menos 60 segundos.\n"
    assert len(api.pedidos) == 1


def test_error_de_negocio_con_su_codigo(api: ApiFalsa, salida: Salida) -> None:
    api.responder(
        500,
        "USUARIO_BLOQUEADO:La cuenta está bloqueada.",
        {"X-Codigo-Error": "USUARIO_BLOQUEADO", "X-Reintentable": "no"},
    )

    assert correr(api, salida) == 1
    assert (
        salida.errores.getvalue() == "HTTP 500, código USUARIO_BLOQUEADO, reintentable no: La cuenta está bloqueada.\n"
    )


def test_sin_respuesta_de_la_api(api: ApiFalsa, salida: Salida) -> None:
    api.fallar()

    assert correr(api, salida) == 1
    assert salida.errores.getvalue().startswith("ErrorDeConexion: ")


def test_sin_credenciales_sale_con_dos_sin_enviar_nada(
    api: ApiFalsa, salida: Salida, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("ENROLAMIENTO_USUARIO")
    monkeypatch.delenv("ENROLAMIENTO_APIKEY")

    assert correr(api, salida) == 2
    assert salida.salida.getvalue() == ""
    assert "Faltan las credenciales de la API" in salida.errores.getvalue()
    assert api.pedidos == []


@pytest.mark.parametrize("url", [None, ""], ids=["sin definir", "vacía"])
def test_sin_enrolamiento_url_llama_a_la_api(
    url: str | None, api: ApiFalsa, salida: Salida, monkeypatch: pytest.MonkeyPatch
) -> None:
    if url is not None:
        monkeypatch.setenv("ENROLAMIENTO_URL", url)
    api.responder(200, ESTADISTICAS)

    assert correr(api, salida) == 0, salida.errores.getvalue()
    assert api.unico_pedido().url == "https://api.enrolamiento.cl/v1/certificaciones/stats"


def test_enrolamiento_url_cambia_la_direccion(api: ApiFalsa, salida: Salida, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENROLAMIENTO_URL", "http://127.0.0.1:9")
    api.responder(200, ESTADISTICAS)

    assert correr(api, salida) == 0, salida.errores.getvalue()
    assert api.unico_pedido().url == "http://127.0.0.1:9/v1/certificaciones/stats"


# --- El archivo entero, como lo corre quien lo prueba ---------------------------------------------------------------


class ApiLocal(BaseHTTPRequestHandler):
    """Una API falsa por HTTP, en 127.0.0.1: responde las estadísticas a quien traiga la credencial de prueba."""

    autorizacion = "Basic " + base64.b64encode(b"11111111-1:apikey-de-prueba").decode()

    def do_GET(self) -> None:
        if self.path != "/v1/certificaciones/stats":
            self.responder(404, '{ "Message": "No HTTP resource was found." }')
        elif self.headers.get("Authorization") != self.autorizacion:
            self.responder(401, '{ "Message": "Authorization has been denied for this request." }')
        else:
            self.responder(200, ESTADISTICAS)

    def responder(self, status: int, cuerpo: str) -> None:
        datos = cuerpo.encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(datos)))
        self.end_headers()
        self.wfile.write(datos)

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002 - el nombre lo fija http.server
        pass


@pytest.fixture
def api_local() -> Iterator[str]:
    with HTTPServer(("127.0.0.1", 0), ApiLocal) as servidor:
        hilo = threading.Thread(target=servidor.serve_forever, daemon=True)
        hilo.start()
        try:
            yield f"http://127.0.0.1:{servidor.server_address[1]}"
        finally:
            servidor.shutdown()
            hilo.join()


def correr_archivo(entorno: dict[str, str]) -> subprocess.CompletedProcess[str]:
    limpio = {k: v for k, v in os.environ.items() if not k.startswith("ENROLAMIENTO_")}
    return subprocess.run(
        [sys.executable, "quickstart/check_account.py"],
        cwd=CARPETA,
        env=limpio | entorno | {"PYTHONIOENCODING": "utf-8"},
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=60,
        check=False,
    )


def test_el_archivo_lee_el_entorno_y_sale_con_cero(api_local: str) -> None:
    resultado = correr_archivo(
        {
            "ENROLAMIENTO_USUARIO": "11111111-1",
            "ENROLAMIENTO_APIKEY": "apikey-de-prueba",
            "ENROLAMIENTO_URL": api_local,
        }
    )

    assert resultado.returncode == 0, resultado.stderr
    assert resultado.stdout.startswith("Certificaciones: 3970\n")


def test_el_archivo_sale_con_uno_si_la_api_rechaza_la_credencial(api_local: str) -> None:
    resultado = correr_archivo(
        {"ENROLAMIENTO_USUARIO": "11111111-1", "ENROLAMIENTO_APIKEY": "otra", "ENROLAMIENTO_URL": api_local}
    )

    assert resultado.returncode == 1
    assert resultado.stderr == "401: revise ENROLAMIENTO_USUARIO y ENROLAMIENTO_APIKEY.\n"


def test_el_archivo_sin_credenciales_sale_con_dos(api_local: str) -> None:
    resultado = correr_archivo({"ENROLAMIENTO_URL": api_local})

    assert resultado.returncode == 2
    assert "Faltan las credenciales de la API" in resultado.stderr
