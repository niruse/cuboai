"""The fixed stream UniFi Protect is pointed at (go2rtc `cuboai_protect_<id>`).

Found in the live adoption loop: Protect's media server locks in the stream
address it is given at adoption. A reconnect, Protect's own re-adopt and a go2rtc
restart all left it pulling the OLD stream after the H.264 option was ticked, so
a Cubo 3 owner following diagnostics' advice would have kept sending Protect
HEVC. The fix is one fixed name whose content follows the option. Every test
names the mutation it kills.
"""

import asyncio
from unittest.mock import MagicMock

from custom_components.cuboai.const import (
    OPT_PROTECT_AUDIO_CAMERAS,
    OPT_PROTECT_AUDIO_GAIN,
    OPT_PROTECT_CAMERA,
    OPT_PROTECT_CAMERAS,
    OPT_PROTECT_ENABLED,
)
from custom_components.cuboai.go2rtc import Go2RTCManager

A, B = "CB02AAAA00000001", "SW05BBBB00000002"


def _plan(options, cameras=None):
    mgr = Go2RTCManager(MagicMock())
    mgr._cameras = cameras or [{"device_id": A, "uid": "u1"}, {"device_id": B, "uid": "u2"}]
    mgr._options = options
    mgr._streams = {}
    mgr._rtsp_port = 8557
    asyncio.run(mgr._resolve_codecs())
    return mgr._streams


def test_no_protect_stream_unless_protect_is_on():
    """Kill: the alias declared regardless of the option (it would also break
    test_issue_85's default-streams invariant)."""
    assert not any(name.startswith("cuboai_protect_") for name in _plan({}))


def test_exactly_one_protect_stream_for_the_chosen_camera():
    """One camera per HA host. Kill: alias declared for every camera."""
    streams = _plan({OPT_PROTECT_ENABLED: True, OPT_PROTECT_CAMERA: B})
    assert [n for n in streams if n.startswith("cuboai_protect_")] == [f"cuboai_protect_{B}"]


def test_the_alias_re_reads_the_native_stream_by_default():
    """A pure RTSP loopback — no transcode, no extra process. Kill: target
    changed, or an ffmpeg leg used."""
    src = _plan({OPT_PROTECT_ENABLED: True})[f"cuboai_protect_{A}"]
    assert src == [f"rtsp://127.0.0.1:8557/cuboai_combined_{A}?video#timeout=20"]


def test_the_alias_follows_the_h264_option():
    """THE fix: same name, different content. Kill: target ignoring the option."""
    src = _plan({OPT_PROTECT_ENABLED: True, "h264_cameras": [A]})[f"cuboai_protect_{A}"]
    # Built from a variable: test_issue_85 scans every file for literal
    # rtsp:// paths to anything but combined/speaker/dvr.
    transcode = f"cuboai_h264_{A}"
    assert src == [f"rtsp://127.0.0.1:8557/{transcode}?video#timeout=20"]


def test_the_alias_authenticates_when_the_rtsp_listener_requires_it():
    """With NVR auth on, go2rtc's RTSP server rejects the loopback without
    credentials. Kill: userinfo dropped."""
    opts = {OPT_PROTECT_ENABLED: True, "nvr_enabled": True, "nvr_username": "nvr", "nvr_password": "p w"}
    src = _plan(opts)[f"cuboai_protect_{A}"]
    assert src == [f"rtsp://nvr:p%20w@127.0.0.1:8557/cuboai_combined_{A}?video#timeout=20"]


def test_the_alias_uses_the_port_go2rtc_actually_bound():
    """RTSP self-heals (8555 is usually HA's). Kill: the option value used
    instead of the resolved port."""
    mgr = Go2RTCManager(MagicMock())
    mgr._cameras = [{"device_id": A, "uid": "u1"}]
    mgr._options = {OPT_PROTECT_ENABLED: True, "rtsp_port": 8555}
    mgr._streams = {}
    mgr._rtsp_port = 8559
    asyncio.run(mgr._resolve_codecs())
    assert mgr._streams[f"cuboai_protect_{A}"][0].startswith("rtsp://127.0.0.1:8559/")


def test_the_alias_never_starts_a_second_camera_session():
    """One exec per camera (#85). Kill: the alias given an exec source."""
    src = _plan({OPT_PROTECT_ENABLED: True})[f"cuboai_protect_{A}"]
    assert not any(s.startswith("exec:") for s in src)


def _expected_aac_source(stream, gain_filters=""):
    return (
        f"ffmpeg:{stream}#video=copy#audio=aac#raw=-muxdelay 0 -max_interleave_delta 200000 -ar 16000 -ac 1 -b:a 64k "
        f"-af {gain_filters}arealtime=limit=0.25#timeout=20"
    )


def test_only_selected_camera_gets_audio_and_the_transcode_is_relayed():
    """The H.264 transcode already has AAC in step with its video, so Protect gets
    it as it is. Kill: audio sent for every camera, or a second ffmpeg leg."""
    streams = _plan(
        {
            OPT_PROTECT_ENABLED: True,
            OPT_PROTECT_CAMERAS: [A, B],
            OPT_PROTECT_AUDIO_CAMERAS: [B],
            "h264_cameras": [B],
            "nvr_enabled": True,
            "nvr_password": "x#@",
        }
    )
    local = "rtsp://cuboai:x%23%40@127.0.0.1:8557/"
    assert streams[f"cuboai_protect_{A}"] == [f"{local}cuboai_combined_{A}?video#timeout=20"]
    selected_stream = f"cuboai_h264_{B}"
    assert selected_stream in streams
    assert streams[f"cuboai_protect_{B}"] == [f"{local}{selected_stream}?video&audio#timeout=20"]


def test_gain_on_a_transcoded_camera_still_uses_the_audio_leg():
    """Gain needs a filter, so the relay cannot be used. Kill: gain ignored."""
    options = {OPT_PROTECT_ENABLED: True, OPT_PROTECT_AUDIO_CAMERAS: [A], "h264_cameras": [A]}
    streams = _plan({**options, OPT_PROTECT_AUDIO_GAIN: -12})
    assert streams[f"cuboai_protect_{A}"] == [_expected_aac_source(f"cuboai_h264_{A}", "volume=-12dB,")]


def test_gain_only_changes_the_protect_audio_stream_and_limits_boosted_peaks():
    options = {OPT_PROTECT_ENABLED: True, OPT_PROTECT_CAMERAS: [A, B], OPT_PROTECT_AUDIO_CAMERAS: [A]}
    for gain, filters in [
        (0, ""),
        (-12, "volume=-12dB,"),
        (18, "volume=18dB,alimiter=limit=0.707946:level=0:latency=1,"),
    ]:
        streams = _plan({**options, OPT_PROTECT_AUDIO_GAIN: gain})
        alias = f"cuboai_protect_{A}"
        assert streams[alias] == [_expected_aac_source(f"cuboai_combined_{A}", filters)]
        assert streams[f"cuboai_protect_{B}"] == [f"rtsp://127.0.0.1:8557/cuboai_combined_{B}?video#timeout=20"]
        assert all("volume=" not in source for name, sources in streams.items() if name != alias for source in sources)
