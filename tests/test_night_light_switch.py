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
        light._set_night_light("uid", "acct", "pw", "192.0.2.10", on, brightness)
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
