"""quickstart/try_sandbox.py contra una API falsa, con las opciones que usa al correrlo."""

from __future__ import annotations

import base64

import pytest
import try_sandbox
from api_falsa import ESTADISTICAS, ApiFalsa
from conftest import Salida


def correr(api: ApiFalsa, salida: Salida) -> int:
    return try_sandbox.ejecutar(api.cliente(try_sandbox.opciones()), salida.salida, salida.errores)


def test_llama_al_sandbox_con_las_credenciales_de_prueba(api: ApiFalsa, salida: Salida) -> None:
    api.responder(200, ESTADISTICAS)

    assert correr(api, salida) == 0, salida.errores.getvalue()
    assert salida.salida.getvalue() == (
        "El sandbox respondió 200: 3970 certificaciones de ejemplo.\n"
        "Con su cuenta, la misma llamada está en quickstart/check_account.py.\n"
    )
    pedido = api.unico_pedido()
    assert pedido.metodo == "GET"
    assert pedido.url == "https://sandbox.enrolamiento.cl/v1/certificaciones/stats"
    assert pedido.cabeceras["authorization"] == "Basic " + base64.b64encode(b"11111111-1:cualquiera").decode()


def test_no_lee_las_credenciales_del_entorno(api: ApiFalsa, salida: Salida, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENROLAMIENTO_APIKEY", "una-apikey-real")
    api.responder(200, ESTADISTICAS)

    correr(api, salida)

    esperada = "Basic " + base64.b64encode(b"11111111-1:cualquiera").decode()
    assert api.unico_pedido().cabeceras["authorization"] == esperada


def test_sandbox_ocupado(api: ApiFalsa, salida: Salida) -> None:
    api.responder(429, '{ "message": "Too Many Requests" }')

    assert correr(api, salida) == 1
    assert salida.errores.getvalue() == "429: el sandbox está ocupado. Espere unos segundos y vuelva a intentarlo.\n"
    assert salida.salida.getvalue() == ""


def test_otro_error_de_la_api(api: ApiFalsa, salida: Salida) -> None:
    api.responder(404, '{ "Message": "No HTTP resource was found." }')

    assert correr(api, salida) == 1
    assert "HTTP 404, código -: No HTTP resource was found." in salida.errores.getvalue()


def test_sin_respuesta_del_sandbox(api: ApiFalsa, salida: Salida) -> None:
    api.fallar()

    assert correr(api, salida) == 1
    assert salida.errores.getvalue().startswith("ErrorDeConexion: ")
