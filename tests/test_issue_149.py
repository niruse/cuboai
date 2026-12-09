"""Controls answer sooner (#149).

Three things, all measured on a Cubo Plus by the reporter:

* A lullaby started ~5 s after play. Play wrote the volume/timer even when the
  camera already held those values, then slept 1 s and read the status back
  only to log it.
* Every poll asked for temperature/humidity twice (the lightweight status
  already carries both).
* Night vision, flip screen, sleep mode and the status LED showed their new
  value only after the camera command returned (1-5 s).
"""

import asyncio
import importlib
import importlib.util
import os
import struct
import sys
from unittest.mock import MagicMock, patch

import pytest

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# The real utils module (conftest registers a MagicMock): the helper under test
# lives there, and @retry_camera_command must stay a real decorator.
_uspec = importlib.util.spec_from_file_location(
    "custom_components.cuboai.utils", os.path.join(_ROOT, "custom_components", "cuboai", "utils.py")
)
_utils = importlib.util.module_from_spec(_uspec)
sys.modules["custom_components.cuboai.utils"] = _utils
_uspec.loader.exec_module(_utils)

for _m in ("switch", "select", "media_player", "coordinator"):
    sys.modules.pop(f"custom_components.cuboai.{_m}", None)
switch = importlib.import_module("custom_components.cuboai.switch")
select = importlib.import_module("custom_components.cuboai.select")
media_player = importlib.import_module("custom_components.cuboai.media_player")
coordinator = importlib.import_module("custom_components.cuboai.coordinator")

DEVICE = "dev-1"
CAMERA = {"device_id": DEVICE, "baby_name": "Test", "uid": "uid", "account": "acct", "password": "pw"}

# --- lullaby play ------------------------------------------------------------

GET_SCHED_REQ, GET_SCHED_RESP, SET_VOL_DUR_REQ = 2440, 2441, 2438


def _echo(volume, timer_seconds):
    raw = bytearray(144)
    struct.pack_into("<I", raw, 8, timer_seconds)
    struct.pack_into("<I", raw, 12, volume)
    return bytes(raw)


def _play(volume=None, timer=None, cam_volume=70, cam_timer=0, echo=None, echo_fails=False):
    """Run a play and return (opcodes sent on the session, the client mock)."""
    ops = []

    def _ioctl(op, payload):
        ops.append(op)
        if op == GET_SCHED_REQ:
            if echo_fails:
                raise RuntimeError("timeout")
            return GET_SCHED_RESP, echo if echo is not None else _echo(cam_volume, cam_timer)
        return op + 1, b""

    sess = MagicMock()
    sess.ioctl.side_effect = _ioctl
    ctx = MagicMock()
    ctx.__enter__ = MagicMock(return_value=sess)
    ctx.__exit__ = MagicMock(return_value=False)
    client = MagicMock()
    with (
        patch("custom_components.cuboai.tutk.cuboai_session.get_session", return_value=ctx),
        patch("custom_components.cuboai.tutk.cuboai_messages.CuboAIClient", return_value=client),
        patch("time.sleep") as slept,
    ):
        media_player._execute_lullaby_cmd("uid", "acct", "pw", "192.0.2.10", "play", "SOME-UUID", volume, timer)
    assert not slept.called, "play must not wait after the command"
    return ops, client


def test_play_does_not_write_values_the_camera_already_holds():
    ops, client = _play(volume=None, timer=None, cam_volume=70, cam_timer=0)
    assert ops == [GET_SCHED_REQ]
    client.play_lullaby.assert_called_once_with("SOME-UUID")


def test_play_with_the_same_explicit_volume_and_timer_does_not_write():
    ops, _ = _play(volume=70, timer=30, cam_volume=70, cam_timer=1800)
    assert SET_VOL_DUR_REQ not in ops


@pytest.mark.parametrize(
    "kwargs",
    [
        {"cam_timer": 1800},  # the camera is on a 30 min timer, play wants repeat
        {"volume": 20},  # another volume
        {"timer": 30},  # another timer
        {"echo_fails": True},  # nothing to compare with
        {"echo": b"\x00" * 8},  # an echo too short to carry the two fields
    ],
)
def test_play_still_writes_before_playing_when_anything_differs(kwargs):
    ops, client = _play(**kwargs)
    assert SET_VOL_DUR_REQ in ops
    client.play_lullaby.assert_called_once()


def test_play_does_not_read_the_status_back():
    _, client = _play()
    assert not client.get_lullaby_status.called


# --- the poll ---------------------------------------------------------------


def _fetch(lightweight):
    client = MagicMock()
    client.get_lightweight_status.return_value = lightweight
    client.get_temp_humidity.return_value = MagicMock(temperature=21.5, humidity=40.0)
    ctx = MagicMock()
    ctx.__enter__ = MagicMock(return_value=MagicMock())
    ctx.__exit__ = MagicMock(return_value=False)
    with (
        patch("custom_components.cuboai.tutk.cuboai_session.get_session", return_value=ctx),
        patch("custom_components.cuboai.tutk.cuboai_messages.CuboAIClient", return_value=client),
    ):
        return coordinator._fetch_local_data("uid", "acct", "pw", "192.0.2.10"), client


def test_the_poll_does_not_ask_twice_for_temperature_and_humidity():
    data, client = _fetch({"temp_c": 24.0, "humidity_pct": 55.0, "firmware": "2.0.2282"})
    assert not client.get_temp_humidity.called
    assert (data["temperature"], data["humidity"]) == (24.0, 55.0)


@pytest.mark.parametrize(
    ("lightweight", "expected"),
    [
        ({"temp_c": None, "humidity_pct": None}, (21.5, 40.0)),
        ({"temp_c": 24.0, "humidity_pct": None}, (24.0, 40.0)),
        ({"temp_c": None, "humidity_pct": 55.0}, (21.5, 55.0)),
    ],
)
def test_the_fallback_read_fills_in_what_is_missing(lightweight, expected):
    data, client = _fetch(lightweight)
    assert client.get_temp_humidity.called
    assert (data["temperature"], data["humidity"]) == expected


def test_a_failed_lightweight_read_still_falls_back():
    client = MagicMock()
    client.get_lightweight_status.side_effect = RuntimeError("timeout")
    client.get_temp_humidity.return_value = MagicMock(temperature=21.5, humidity=40.0)
    ctx = MagicMock()
    ctx.__enter__ = MagicMock(return_value=MagicMock())
    ctx.__exit__ = MagicMock(return_value=False)
    with (
        patch("custom_components.cuboai.tutk.cuboai_session.get_session", return_value=ctx),
        patch("custom_components.cuboai.tutk.cuboai_messages.CuboAIClient", return_value=client),
    ):
        data = coordinator._fetch_local_data("uid", "acct", "pw", "192.0.2.10")
    assert (data["temperature"], data["humidity"]) == (21.5, 40.0)


# --- controls show their new value at once -----------------------------------


def _entity(cls, local, fails=False, replace_data_during_command=None):
    coord = MagicMock()
    coord.data = {"cameras": {DEVICE: {"local": dict(local)}}}
    ent = cls(coord, CAMERA, {})
    ent.coordinator = coord
    ent.hass = MagicMock()
    ent.seen_during_command = None
    ent.states_written = []

    def _write():
        ent.states_written.append(dict(coord.data["cameras"][DEVICE]["local"]))

    ent.async_write_ha_state = _write

    async def _job(func, *args):
        ent.seen_during_command = dict(coord.data["cameras"][DEVICE]["local"])
        ent.sent = args
        if replace_data_during_command is not None:
            coord.data = {"cameras": {DEVICE: {"local": dict(replace_data_during_command)}}}
        if fails:
            raise RuntimeError("camera busy")

    ent.hass.async_add_executor_job = _job
    return ent, coord


def _local(coord):
    return coord.data["cameras"][DEVICE]["local"]


SWITCHES = [
    (switch.CuboSleepModeSwitch, "sleep_mode_on"),
    (switch.CuboStatusLEDSwitch, "status_light_on"),
    (switch.CuboFlipScreenSwitch, "video_v_flip"),
]


@pytest.mark.parametrize(("cls", "key"), SWITCHES)
@pytest.mark.parametrize("on", [True, False])
def test_a_switch_shows_its_new_state_before_the_camera_answers(cls, key, on):
    ent, coord = _entity(cls, {key: not on})
    asyncio.run(ent.async_turn_on() if on else ent.async_turn_off())
    assert ent.seen_during_command[key] is on, "the state was written only after the command"
    assert ent.states_written[0][key] is on
    assert ent.sent[-1] is on
    assert ent.is_on is on


@pytest.mark.parametrize(("cls", "key"), SWITCHES)
def test_a_failed_switch_goes_back_and_still_raises(cls, key):
    ent, coord = _entity(cls, {key: False}, fails=True)
    with pytest.raises(RuntimeError):
        asyncio.run(ent.async_turn_on())
    assert _local(coord)[key] is False
    assert ent.states_written[-1][key] is False, "the old state must be written again"


def test_a_failed_switch_with_no_known_state_leaves_none_behind():
    ent, coord = _entity(switch.CuboFlipScreenSwitch, {}, fails=True)
    with pytest.raises(RuntimeError):
        asyncio.run(ent.async_turn_on())
    assert "video_v_flip" not in _local(coord)


def test_a_poll_that_landed_during_a_failed_command_is_not_overwritten():
    ent, coord = _entity(
        switch.CuboFlipScreenSwitch,
        {"video_v_flip": False},
        fails=True,
        replace_data_during_command={"video_v_flip": True},
    )
    with pytest.raises(RuntimeError):
        asyncio.run(ent.async_turn_on())
    assert _local(coord)["video_v_flip"] is True, "the poll's reading is the camera's, keep it"


def test_a_poll_that_landed_during_a_successful_command_does_not_bring_the_old_value_back():
    ent, coord = _entity(
        switch.CuboFlipScreenSwitch,
        {"video_v_flip": False},
        replace_data_during_command={"video_v_flip": False},
    )
    asyncio.run(ent.async_turn_on())
    assert _local(coord)["video_v_flip"] is True
    assert ent.states_written[-1]["video_v_flip"] is True


def test_night_vision_shows_the_new_mode_before_the_camera_answers():
    ent, coord = _entity(select.CuboNightVisionSelect, {"night_vision": 0})
    asyncio.run(ent.async_select_option("Off"))
    assert ent.seen_during_command["night_vision"] == 2
    assert ent.current_option == "Off"
    assert ent.sent[-1] == 2


def test_a_failed_night_vision_change_goes_back():
    ent, coord = _entity(select.CuboNightVisionSelect, {"night_vision": 0}, fails=True)
    with pytest.raises(RuntimeError):
        asyncio.run(ent.async_select_option("On"))
    assert ent.current_option == "Auto"


def test_an_unknown_night_vision_option_sends_nothing():
    ent, coord = _entity(select.CuboNightVisionSelect, {"night_vision": 0})
    asyncio.run(ent.async_select_option("Sideways"))
    assert ent.seen_during_command is None
    assert ent.states_written == []


def test_a_night_vision_command_the_camera_refuses_is_an_error():
    """It used to be logged and swallowed, so the entity showed a mode the camera never took."""
    sess = MagicMock()
    sess.ioctl.side_effect = TimeoutError("no response")
    ctx = MagicMock()
    ctx.__enter__ = MagicMock(return_value=sess)
    ctx.__exit__ = MagicMock(return_value=False)
    with (
        patch("custom_components.cuboai.tutk.cuboai_session.get_session", return_value=ctx),
        patch("time.sleep"),
        pytest.raises(Exception, match="Night vision command failed"),
    ):
        select._set_night_vision("uid", "acct", "pw", "192.0.2.10", 1)
    assert sess.ioctl.call_count == 2, "one retry, like the other camera commands"


# --- settings that rarely change are not read on every poll -------------------

SETTING_KEYS = {"brightness", "cry_detect", "cry_detect_sensitivity", "cough_detect", "lullaby_volume"}


def _fetch_with(fetch_settings):
    client = MagicMock()
    client.get_lightweight_status.return_value = {"temp_c": 24.0, "humidity_pct": 55.0}
    client.get_cry_detect_status.return_value = {"enabled": True, "sensitivity": 2}
    client.get_cough_status.return_value = {"enabled": True}
    client.get_lullaby_schedule.return_value = {"volume": 40, "timer_mode": 1800, "timer": "30 min"}
    sess = MagicMock()
    raw = bytearray(64)
    struct.pack_into("<I", raw, 24, 60)
    sess.ioctl.return_value = (0, bytes(raw))
    ctx = MagicMock()
    ctx.__enter__ = MagicMock(return_value=sess)
    ctx.__exit__ = MagicMock(return_value=False)
    with (
        patch("custom_components.cuboai.tutk.cuboai_session.get_session", return_value=ctx),
        patch("custom_components.cuboai.tutk.cuboai_messages.CuboAIClient", return_value=client),
    ):
        data = coordinator._fetch_local_data("uid", "acct", "pw", "192.0.2.10", fetch_settings=fetch_settings)
    return data, client, sess


def test_a_full_poll_reads_the_settings():
    data, client, sess = _fetch_with(True)
    assert client.get_cry_detect_status.called and client.get_cough_status.called
    assert client.get_lullaby_schedule.called and sess.ioctl.called
    assert {"cry_detect", "cry_detect_sensitivity", "cough_detect", "lullaby_volume"} <= set(data)
    assert data["lullaby_timer_minutes"] == 30


def test_a_light_poll_leaves_the_settings_out_and_their_keys_absent():
    """Absent, not None: absence is what makes the coordinator carry the last reading."""
    data, client, sess = _fetch_with(False)
    assert not client.get_cry_detect_status.called
    assert not client.get_cough_status.called
    assert not client.get_lullaby_schedule.called
    assert not sess.ioctl.called, "the light style read"
    assert not (SETTING_KEYS | {"lullaby_timer_minutes", "lullaby_timer_name"}) & set(data)
    # everything that changes by itself is still read
    assert client.get_hw_control.called and client.get_sleep_mode.called and client.get_lullaby_status.called
    assert "lullaby_playing" in data and "temperature" in data


def _coord(interval=60):
    import datetime as _dt

    c = object.__new__(coordinator.CuboAICoordinator)
    c.update_interval = _dt.timedelta(seconds=interval)
    c._last_local_poll = {}
    c._settings_skipped = {}
    return c


def test_scheduled_polls_read_the_settings_first_and_then_every_fifth_time():
    c = _coord()
    due = [c._settings_read_due(DEVICE, now=1000 + 70 * i) for i in range(11)]
    assert due == [True, False, False, False, False, True, False, False, False, False, True]


def test_a_refresh_that_was_asked_for_reads_the_settings():
    c = _coord()
    assert c._settings_read_due(DEVICE, now=1000) is True
    assert c._settings_read_due(DEVICE, now=1070) is False
    assert c._settings_read_due(DEVICE, now=1085) is True, "15 s after a poll: somebody asked for it"
    assert c._settings_read_due(DEVICE, now=1155) is False, "and the count starts again"


def test_each_camera_keeps_its_own_count():
    c = _coord()
    assert c._settings_read_due("A", now=1000) is True
    assert c._settings_read_due("A", now=1070) is False
    assert c._settings_read_due("B", now=1070) is True


def _local_fetch(c, result):
    seen = []

    async def _job(func, *args):
        seen.append(args[-1])
        if isinstance(result, Exception):
            raise result
        return result

    c.hass = MagicMock()
    c.hass.async_add_executor_job = _job
    c._entry = MagicMock()
    c._entry.options = {}
    c._entry.data = {}
    c._history_caches = {}

    async def _go():
        c._local_fetch_slots = asyncio.Semaphore(4)
        try:
            return await c._local_fetch(DEVICE, "uid", "acct", "pw", "192.0.2.10", False)
        except RuntimeError:
            return None

    asyncio.run(_go())
    return seen


@pytest.mark.parametrize("failure", [{}, RuntimeError("camera unreachable")])
def test_a_full_read_that_failed_is_owed_again_at_the_next_poll(failure):
    c = _coord()
    clock = iter([1000.0, 1070.0, 1140.0])
    real = c._settings_read_due
    c._settings_read_due = lambda device_id: real(device_id, now=next(clock))
    assert _local_fetch(c, failure) == [True]
    assert _local_fetch(c, {"wifi_quality": 3}) == [True], "the failed full read was not repeated"
    assert _local_fetch(c, {"wifi_quality": 3}) == [False]
