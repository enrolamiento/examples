"""webhook-receiver/server.py corriendo, como en el README: lee el cuerpo crudo, responde antes de procesar y registra
en la terminal. Solo usa 127.0.0.1, en un puerto libre."""

from __future__ import annotations

import http.client
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path

import pytest
from enrolamiento import webhooks

SECRETO = "a" * 64
CARPETA = Path(__file__).resolve().parent.parent


def puerto_libre() -> int:
    with socket.socket() as libre:
        libre.bind(("127.0.0.1", 0))
        return int(libre.getsockname()[1])


def arrancar(entorno: dict[str, str], registro: Path) -> subprocess.Popen[bytes]:
    limpio = {k: v for k, v in os.environ.items() if not k.startswith("ENROLAMIENTO_") and k != "PUERTO"}
    with registro.open("ab") as archivo:
        return subprocess.Popen(
            [sys.executable, "webhook-receiver/server.py"],
            cwd=CARPETA,
            env=limpio | entorno | {"PYTHONIOENCODING": "utf-8"},
            stdout=archivo,
            stderr=subprocess.STDOUT,
        )


class Servidor:
    def __init__(self, puerto: int, registro: Path) -> None:
        self.puerto = puerto
        self.registro = registro

    def enviar(
        self, metodo: str, ruta: str, cuerpo: bytes = b"", cabeceras: dict[str, str] | None = None
    ) -> http.client.HTTPResponse:
        conexion = http.client.HTTPConnection("127.0.0.1", self.puerto, timeout=10)
        try:
            conexion.request(
                metodo,
                ruta,
                body=cuerpo if metodo == "POST" else None,
                headers={"Content-Type": "application/json"} | (cabeceras or {}),
            )
            respuesta = conexion.getresponse()
            respuesta.read()
            return respuesta
        finally:
            conexion.close()

    def texto(self) -> str:
        return self.registro.read_text(encoding="utf-8")

    def esperar_linea(self, linea: str) -> int:
        """Espera a que el receptor registre la línea y cuenta cuántas veces aparece."""
        limite = time.monotonic() + 5
        while time.monotonic() < limite:
            veces = self.texto().count(linea)
            if veces > 0:
                return veces
            time.sleep(0.05)
        pytest.fail(f"El receptor no registró «{linea}»: {self.texto()}")


@pytest.fixture(scope="module")
def servidor() -> Iterator[Servidor]:
    with tempfile.TemporaryDirectory() as carpeta:
        registro = Path(carpeta) / "servidor.log"
        puerto = puerto_libre()
        proceso = arrancar({"ENROLAMIENTO_WEBHOOK_SECRETO": SECRETO, "PUERTO": str(puerto)}, registro)
        try:
            limite = time.monotonic() + 10
            while True:
                try:
                    socket.create_connection(("127.0.0.1", puerto), timeout=0.2).close()
                    break
                except OSError:
                    if time.monotonic() > limite or proceso.poll() is not None:
                        pytest.fail(f"El receptor no arrancó: {registro.read_text(encoding='utf-8')}")
                    time.sleep(0.05)
            yield Servidor(puerto, registro)
        finally:
            proceso.terminate()
            proceso.wait(timeout=10)


def aviso(evento: str = "prueba") -> bytes:
    fecha = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    return json.dumps({"evento": evento, "id": str(uuid.uuid4()), "fecha": fecha}).encode()


def test_dice_en_que_puerto_escucha(servidor: Servidor) -> None:
    assert servidor.esperar_linea(f"Receptor escuchando en el puerto {servidor.puerto}") == 1


def test_acepta_un_aviso_en_cualquier_ruta_y_procesa_su_repeticion_una_vez(servidor: Servidor) -> None:
    cuerpo = aviso("evento.repetido")
    firma = webhooks.firmar(cuerpo, SECRETO)

    assert servidor.enviar("POST", "/", cuerpo, firma).status == 204
    assert servidor.enviar("POST", "/webhooks/enrolamiento", cuerpo, firma).status == 204

    # Otro aviso detrás: cuando se procesa, la repetición del primero ya pasó por el receptor.
    otro = aviso("evento.siguiente")
    assert servidor.enviar("POST", "/", otro, webhooks.firmar(otro, SECRETO)).status == 204
    servidor.esperar_linea("Evento que este receptor no conoce: evento.siguiente")
    assert servidor.esperar_linea("Evento que este receptor no conoce: evento.repetido") == 1


def test_rechaza_una_firma_que_no_corresponde(servidor: Servidor) -> None:
    cuerpo = aviso()

    assert servidor.enviar("POST", "/", cuerpo, webhooks.firmar(cuerpo, "b" * 64)).status == 401
    assert servidor.enviar("POST", "/", cuerpo).status == 401


def test_rechaza_un_cuerpo_de_mas_de_64_kb(servidor: Servidor) -> None:
    cuerpo = aviso("x" * 64 * 1024)

    assert servidor.enviar("POST", "/", cuerpo, webhooks.firmar(cuerpo, SECRETO)).status == 413


def test_solo_acepta_post(servidor: Servidor) -> None:
    respuesta = servidor.enviar("GET", "/")

    assert respuesta.status == 405
    assert respuesta.getheader("Allow") == "POST"


def test_no_sirve_los_archivos_de_la_carpeta(servidor: Servidor) -> None:
    assert servidor.enviar("GET", "/pyproject.toml").status == 405


def test_no_escribe_una_linea_por_pedido(servidor: Servidor) -> None:
    servidor.enviar("GET", "/una-ruta-que-no-se-registra")

    assert "una-ruta-que-no-se-registra" not in servidor.texto()


@pytest.mark.parametrize(
    ("entorno", "mensaje"),
    [
        ({}, "Falta ENROLAMIENTO_WEBHOOK_SECRETO"),
        ({"ENROLAMIENTO_WEBHOOK_SECRETO": SECRETO, "PUERTO": "tres mil"}, "PUERTO no es un puerto"),
        ({"ENROLAMIENTO_WEBHOOK_SECRETO": SECRETO, "PUERTO": "70000"}, "PUERTO no es un puerto"),
    ],
    ids=["sin secreto", "puerto que no es un número", "puerto fuera de rango"],
)
def test_no_arranca_sin_secreto_ni_con_un_puerto_que_no_sirve(
    entorno: dict[str, str], mensaje: str, tmp_path: Path
) -> None:
    registro = tmp_path / "servidor.log"
    proceso = arrancar(entorno, registro)

    assert proceso.wait(timeout=30) == 2
    assert mensaje in registro.read_text(encoding="utf-8")
