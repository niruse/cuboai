"""Mat BPM and Mat Battery need a breathing mat to mean anything.

The bundled cuboai-tutk library reports the mat state as a word ("none",
"looking", "ready"). The availability check compared it against the number 0,
which a word never equals, so with no mat the sensors stayed available and
read `unknown` -- which looks like a broken sensor rather than a missing mat.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

from tests.test_history_sensors import _make_sensor

REPO = Path(__file__).resolve().parent.parent


def _sensor_module(monkeypatch):
    _make_sensor({}, monkeypatch)
    module = sys.modules["cuboai_pkg.sensor"]
    # The shared stub only lists the device classes the history sensors use.
    module.SensorDeviceClass.BATTERY = "battery"
    return module


class _Coordinator:
    def __init__(self, local):
        self.data = {"cameras": {"DEV1": {"local": local}}}


def _real_mat_state(connected: bool) -> str:
    """The state word the bundled library really produces, not a guess at it."""
    import importlib.util

    spec = importlib.util.spec_from_file_location(
        "cuboai_messages_for_mat", REPO / "custom_components" / "cuboai" / "tutk" / "cuboai_messages.py"
    )
    module = importlib.util.module_from_spec(spec)
    # Its dataclasses look their own module up in sys.modules while it loads.
    sys.modules[spec.name] = module
    try:
        spec.loader.exec_module(module)
    finally:
        sys.modules.pop(spec.name, None)
    raw = bytearray(40)
    raw[8:12] = (2 if connected else 0).to_bytes(4, "little")
    return module.parse_mat_info(bytes(raw))["state"]


@pytest.mark.parametrize("cls", ["CuboMatBPMSensor", "CuboMatBatterySensor"])
def test_unavailable_without_a_mat(monkeypatch, cls):
    module = _sensor_module(monkeypatch)
    state = _real_mat_state(connected=False)
    assert state == "none"
    s = getattr(module, cls)(_Coordinator({"mat_state": state, "mat_bpm": None, "mat_battery": None}), "DEV1", "Zuzu")
    assert s.available is False


@pytest.mark.parametrize("cls", ["CuboMatBPMSensor", "CuboMatBatterySensor"])
@pytest.mark.parametrize("state", ["looking", "ready"])
def test_available_with_a_mat(monkeypatch, cls, state):
    module = _sensor_module(monkeypatch)
    s = getattr(module, cls)(_Coordinator({"mat_state": state, "mat_bpm": 31, "mat_battery": 80}), "DEV1", "Zuzu")
    assert s.available is True


def test_real_connected_state_counts_as_a_mat(monkeypatch):
    module = _sensor_module(monkeypatch)
    assert module._mat_connected(_real_mat_state(connected=True)) is True


@pytest.mark.parametrize("cls", ["CuboMatBPMSensor", "CuboMatBatterySensor"])
@pytest.mark.parametrize("local", [{}, {"mat_state": None}, {"mat_state": 0}])
def test_unavailable_when_the_state_is_missing_or_a_raw_zero(monkeypatch, cls, local):
    module = _sensor_module(monkeypatch)
    s = getattr(module, cls)(_Coordinator(local), "DEV1", "Zuzu")
    assert s.available is False


def test_mat_state_still_reports_none(monkeypatch):
    """Mat State is the sensor that says there is no mat, so it must not go
    unavailable for it."""
    module = _sensor_module(monkeypatch)
    s = module.CuboMatStateSensor(_Coordinator({"mat_state": "none"}), "DEV1", "Zuzu")
    assert s.available is True
    assert s.native_value == "none"

    missing = module.CuboMatStateSensor(_Coordinator({}), "DEV1", "Zuzu")
    assert missing.available is False
