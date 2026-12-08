"""The night light is switched even when the camera ignores brightness (#145).

A Cubo Plus on firmware 2.0.2282 never answers SET_LIGHT_STYLE (IOCTL 0x1110,
brightness). light.turn_on with a brightness sent that command FIRST, so its
timeout raised before SET_NIGHT_LIGHT_ON_OFF was ever sent: the light stayed
off and flipped back on the next poll.
"""

import importlib
from unittest.mock import MagicMock, patch

light = importlib.import_module("custom_components.cuboai.light")


def _run(on, brightness, brightness_fails=False, switch_fails=False):
    calls = []
    client = MagicMock()

    def _switch(v):
        calls.append(("switch", v))
        if switch_fails:
            raise TimeoutError("no response to IOCTL 0x1102")

    def _bright(v):
        calls.append(("brightness", v))
        if brightness_fails:
            raise TimeoutError("IOCTL 0x1110 failed after retries: no response to IOCTL 0x1110")

    client.set_night_light.side_effect = _switch
    client.set_brightness.side_effect = _bright
    ctx = MagicMock()
    ctx.__enter__ = MagicMock(return_value=MagicMock())
    ctx.__exit__ = MagicMock(return_value=False)
    with (
        patch("custom_components.cuboai.tutk.cuboai_session.get_session", return_value=ctx),
        patch("custom_components.cuboai.tutk.cuboai_messages.CuboAIClient", return_value=client),
        patch.object(light, "_LOGGER") as log,
    ):
        _run.result = light._set_night_light("uid", "acct", "pw", "192.0.2.10", on, brightness)
    return calls, log


def test_the_light_is_switched_on_although_brightness_gets_no_answer():
    calls, log = _run(True, 40, brightness_fails=True)
    assert calls[0] == ("switch", True), "on/off must go first"
    assert ("brightness", 40) in calls
    assert log.warning.called and not log.error.called


def test_both_are_sent_when_the_camera_answers():
    calls, log = _run(True, 40)
    assert calls == [("switch", True), ("brightness", 40)]
    assert not log.warning.called and not log.error.called


def test_turn_off_sends_no_brightness():
    calls, _ = _run(False, None)
    assert calls == [("switch", False)]


def test_a_failed_switch_is_still_an_error():
    calls, log = _run(True, 40, switch_fails=True)
    assert calls == [("switch", True)]
    assert log.error.called


# --- #147: the entity shows the new state at once -------------------------

import asyncio  # noqa: E402

import pytest  # noqa: E402


def _entity(result):
    coord = MagicMock()
    coord.data = {"cameras": {"dev-1": {"local": {"night_light_on": False, "brightness": 10}}}}

    async def _refresh():
        coord.refreshed_with = dict(coord.data["cameras"]["dev-1"]["local"])

    coord.async_request_refresh = _refresh
    camera = {"device_id": "dev-1", "baby_name": "Test", "uid": "uid", "account": "acct", "password": "pw"}
    ent = light.CuboNightLight(coord, camera, {})
    ent.coordinator = coord
    ent.hass = MagicMock()

    async def _job(func, *args):
        return result

    ent.hass.async_add_executor_job = _job
    ent.async_write_ha_state = MagicMock()
    return ent, coord


def _local(coord):
    return coord.data["cameras"]["dev-1"]["local"]


def test_turn_on_shows_on_before_the_refresh():
    ent, coord = _entity((True, True))
    asyncio.run(ent.async_turn_on(brightness=255))
    assert ent.is_on is True
    assert _local(coord)["brightness"] == 100
    assert ent.async_write_ha_state.called
    assert coord.refreshed_with["night_light_on"] is True, "written before the refresh, which still runs"


def test_turn_off_shows_off_at_once():
    ent, coord = _entity((True, False))
    _local(coord)["night_light_on"] = True
    asyncio.run(ent.async_turn_off())
    assert ent.is_on is False
    assert ent.async_write_ha_state.called


def test_brightness_the_camera_ignored_is_not_shown():
    ent, coord = _entity((True, False))
    asyncio.run(ent.async_turn_on(brightness=255))
    assert ent.is_on is True
    assert _local(coord)["brightness"] == 10


@pytest.mark.parametrize("on", [True, False])
def test_a_failed_command_changes_nothing(on):
    ent, coord = _entity((False, False))
    _local(coord)["night_light_on"] = not on
    asyncio.run(ent.async_turn_on() if on else ent.async_turn_off())
    assert ent.is_on is (not on)
    assert not ent.async_write_ha_state.called


def test_the_command_reports_what_the_camera_took():
    _run(True, 40)
    assert _run.result == (True, True)
    _run(True, 40, brightness_fails=True)
    assert _run.result == (True, False)
    _run(False, None)
    assert _run.result == (True, False)
    _run(True, 40, switch_fails=True)
    assert _run.result == (False, False)
