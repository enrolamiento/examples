from __future__ import annotations

import io
from dataclasses import dataclass, field

import pytest
from api_falsa import ApiFalsa


@dataclass
class Salida:
    """La salida y los errores de un ejemplo, en memoria."""

    salida: io.StringIO = field(default_factory=io.StringIO)
    errores: io.StringIO = field(default_factory=io.StringIO)


@pytest.fixture
def api() -> ApiFalsa:
    return ApiFalsa()


@pytest.fixture
def salida() -> Salida:
    return Salida()
