"""Las funciones de webhook-receiver/server.py, sin servidor: avisos bien y mal firmados con webhooks.firmar(), como
los firma Enrolamiento."""

from __future__ import annotations

import json
import threading
from datetime import UTC, datetime, timedelta

import pytest
from enrolamiento import webhooks
from server import AvisosVistos, procesar_una_vez, verificar

SECRETO = "a" * 64


def aviso(id_: str, evento: str = "prueba") -> bytes:
    fecha = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    return json.dumps({"evento": evento, "id": id_, "fecha": fecha}).encode()


class Receptor:
    """El receptor sin servidor: lo que registra y los avisos vistos de una prueba."""

    def __init__(self) -> None:
        self.registro: list[str] = []
        self.vistos = AvisosVistos()

    def enviar(
        self, cuerpo: bytes, cabeceras: dict[str, str], metodo: str = "POST", secreto: str | None = SECRETO
    ) -> tuple[int, dict[str, object] | None]:
        return verificar(metodo, cuerpo, cabeceras, secreto, self.registro.append)

    def procesar(self, evento: dict[str, object] | None) -> None:
        """Lo que hace el receptor tras responder 204."""
        assert evento is not None
        procesar_una_vez(evento, self.vistos, self.registro.append)


@pytest.fixture
def receptor() -> Receptor:
    return Receptor()


def test_acepta_un_aviso_bien_firmado_y_su_repeticion_se_procesa_una_vez(receptor: Receptor) -> None:
    cuerpo = (
        b'{"evento":"certificacion.finalizada","id":"5a7e9d10-2b3c-4f6a-8d1e-7c9b0a4e6f21",'
        b'"fecha":"2026-11-14T15:04:05-03:00","rut":"22222222-2","resolucion":null,"respaldo":null}'
    )
    firma = webhooks.firmar(cuerpo, SECRETO)

    status, evento = receptor.enviar(cuerpo, firma)
    assert status == 204
    receptor.procesar(evento)
    status, repetido = receptor.enviar(cuerpo, firma)
    assert status == 204
    receptor.procesar(repetido)

    assert receptor.registro == ["Certificación finalizada: 22222222-2 null sin respaldo"]


def test_procesa_cada_evento(receptor: Receptor) -> None:
    avisos = [
        b'{"evento":"certificacion.finalizada","id":"0b6f1c2e-5d4a-4c1e-9a52-3e7d8f1a2b3c",'
        b'"fecha":"2026-11-14T15:04:05-03:00","rut":"1-9","resolucion":{"numero":80,"fecha":"2026-11-13"},'
        b'"respaldo":null}',
        b'{"evento":"respaldo.finalizado","id":"7c9e6679-7425-40de-944b-e07fc1f90ae7",'
        b'"fecha":"2026-11-17T10:30:00-03:00","rut":"11111111-1",'
        b'"respaldo":{"estado":"fallido","codigo":"SIN_ACCESO_MIPYME","url":null}}',
        aviso("9b2d5c4a-6f1e-4a3b-8c7d-0e9f8a7b6c5d"),
        aviso("8f14e45f-ceea-467f-a0e6-1b2c3d4e5f60", "evento.nuevo"),
    ]

    for cuerpo in avisos:
        status, evento = receptor.enviar(cuerpo, webhooks.firmar(cuerpo, SECRETO))
        assert status == 204
        receptor.procesar(evento)

    assert receptor.registro == [
        'Certificación finalizada: 1-9 {"numero":80,"fecha":"2026-11-13"} sin respaldo',
        "Respaldo fallido: 11111111-1 SIN_ACCESO_MIPYME",
        "Llegó el aviso de «Enviar prueba».",
        "Evento que este receptor no conoce: evento.nuevo",
    ]


def test_acepta_las_cabeceras_en_minusculas(receptor: Receptor) -> None:
    cuerpo = aviso("1b4e28ba-2fa1-41d2-883f-0016d3cca427")
    firma = {nombre.lower(): valor for nombre, valor in webhooks.firmar(cuerpo, SECRETO).items()}

    assert receptor.enviar(cuerpo, firma)[0] == 204


def test_rechaza_un_cuerpo_cambiado_otro_secreto_y_un_aviso_sin_firma(receptor: Receptor) -> None:
    cuerpo = aviso("0b6f1c2e-5d4a-4c1e-9a52-3e7d8f1a2b3c")

    assert receptor.enviar(cuerpo.replace(b"prueba", b"otro"), webhooks.firmar(cuerpo, SECRETO))[0] == 401
    assert receptor.enviar(cuerpo, webhooks.firmar(cuerpo, "b" * 64))[0] == 401
    assert receptor.enviar(cuerpo, {})[0] == 401
    assert receptor.registro == []


def test_rechaza_un_aviso_firmado_hace_una_hora(receptor: Receptor) -> None:
    cuerpo = aviso("7c9e6679-7425-40de-944b-e07fc1f90ae7")
    vieja = (datetime.now(UTC) - timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ")

    assert receptor.enviar(cuerpo, webhooks.firmar(cuerpo, SECRETO, vieja))[0] == 401


@pytest.mark.parametrize("cuerpo", [b"", b'{"evento":', b"[1, 2]"], ids=["vacío", "cortado", "una lista"])
def test_rechaza_un_cuerpo_vacio_o_que_no_es_un_evento_aunque_venga_firmado(receptor: Receptor, cuerpo: bytes) -> None:
    assert receptor.enviar(cuerpo, webhooks.firmar(cuerpo, SECRETO))[0] == 401


def test_rechaza_un_cuerpo_de_mas_de_64_kb(receptor: Receptor) -> None:
    assert verificar("POST", None, {}, SECRETO, receptor.registro.append) == (413, None)


def test_solo_acepta_post(receptor: Receptor) -> None:
    cuerpo = aviso("2c1d7f3e-9a8b-4c6d-8e5f-1a2b3c4d5e6f")

    assert receptor.enviar(cuerpo, webhooks.firmar(cuerpo, SECRETO), "GET") == (405, None)


@pytest.mark.parametrize("secreto", [None, ""], ids=["sin definir", "vacío"])
def test_sin_secreto_responde_quinientos_y_lo_dice(receptor: Receptor, secreto: str | None) -> None:
    cuerpo = aviso("3d2e8f4a-0b9c-4d7e-9f6a-2b3c4d5e6f70")

    assert receptor.enviar(cuerpo, webhooks.firmar(cuerpo, SECRETO), secreto=secreto)[0] == 500
    assert receptor.registro == [
        "Falta ENROLAMIENTO_WEBHOOK_SECRETO: el secreto de firma que el portal muestra una sola vez."
    ]


def test_una_falla_al_procesar_se_registra_con_el_id(receptor: Receptor) -> None:
    # Los avisos vistos no se pueden anotar, como con la base de datos caída.
    class Vistos(AvisosVistos):
        def primera_vez(self, id_: str) -> bool:
            raise RuntimeError("la base de datos no responde")

    procesar_una_vez(
        {"evento": "prueba", "id": "4e3f9a5b-1c0d-4e8f-a07b-3c4d5e6f7081"}, Vistos(), receptor.registro.append
    )

    assert receptor.registro == [
        "No se pudo procesar el aviso 4e3f9a5b-1c0d-4e8f-a07b-3c4d5e6f7081: la base de datos no responde"
    ]


def test_dos_entregas_a_la_vez_del_mismo_aviso_se_procesan_una_vez() -> None:
    vistos = AvisosVistos()
    resultados: list[bool] = []
    barrera = threading.Barrier(8)

    def entregar() -> None:
        barrera.wait()
        resultados.append(vistos.primera_vez("5f1e2d3c-4b5a-4968-8776-655443322110"))

    hilos = [threading.Thread(target=entregar) for _ in range(8)]
    for hilo in hilos:
        hilo.start()
    for hilo in hilos:
        hilo.join(timeout=5)

    assert sorted(resultados) == [False] * 7 + [True]
