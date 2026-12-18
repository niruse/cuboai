"""Tests for legacy CuboAi firmware (e.g. 1.0.1761) TUTK transport compatibility.

Older CuboAi firmware differs from current 3.x firmware in three wire-level details:
1. LAN-search discovery listens on UDP 32760 (UDP 32761 returns ICMP Port Unreachable).
2. Video streaming requires IOTYPE_USER_IPCAM_START (0x01FF) with reserved=01 00 00 00,
   sent in the normal 0x01FF slot after 0x0300 — and gated to UDP-32760 cameras so 3.x
   cameras receive the exact same wire bytes as before.
3. The 24-byte video FRAMEINFO trailer leaves width/height at [8:12] zeroed.
"""

import select
import struct
from unittest.mock import patch

from custom_components.cuboai.tutk import cuboai_pure
from custom_components.cuboai.tutk.playback_engine import cuboai_pure as playback_pure


def _build_frameinfo(codec_id: int, flags: int, width: int, height: int) -> bytes:
    buf = bytearray(24)
    struct.pack_into("<H", buf, 0, codec_id)
    struct.pack_into("<H", buf, 2, flags)
    struct.pack_into("<H", buf, 8, width)
    struct.pack_into("<H", buf, 10, height)
    return bytes(buf)


def _make_session(mod):
    return mod.TUTKDirectSession(
        camera_ip="192.0.2.10",
        account=b"admin@test",
        password=b"secret",
        uid=b"TESTUID1234567890123",
    )


class _FakeDiscoverySocket:
    """Minimal UDP socket stub that replies with a 200-byte nO on `answer_port`."""

    def __init__(self, answer_port: int):
        self.answer_port = answer_port
        self.sent_ports: list[int] = []
        self._pending_reply = False

    def setsockopt(self, *args):
        pass

    def setblocking(self, flag):
        pass

    def bind(self, addr):
        pass

    def sendto(self, data, addr):
        port = addr[1]
        self.sent_ports.append(port)
        if port == self.answer_port:
            self._pending_reply = True
        return len(data)

    def recvfrom(self, bufsize):
        if not self._pending_reply:
            raise BlockingIOError
        self._pending_reply = False
        return b"\x00" * 200, ("::ffff:192.0.2.10", 49630)

    def close(self):
        pass


def _run_discovery_only(mod, answer_port: int):
    """Run one connect() discovery cycle against a fake camera on `answer_port`."""
    sock = _FakeDiscoverySocket(answer_port)
    sess = _make_session(mod)

    def fake_select(rlist, _w, _x, _timeout):
        return (rlist if sock._pending_reply else [], [], [])

    with (
        patch.object(mod.socket, "socket", return_value=sock),
        patch.object(select, "select", side_effect=fake_select),
        patch.object(mod, "nO_recover_R", return_value=None),
    ):
        # Stop right after discovery by letting the post-nO grant wait time out fast.
        sess.connect(timeout=0.05, attempts=1)
    return sess, sock.sent_ports


class TestLegacyFirmwareTutk:
    def test_discovery_ports_prioritize_32761_before_32760(self):
        assert cuboai_pure.TUTKDirectSession._DISCOVERY_PORTS == (32761, 32760)
        assert playback_pure.TUTKDirectSession._DISCOVERY_PORTS == (32761, 32760)

    def test_discovery_sends_two_probes_to_32761_first_and_skips_32760_when_answered(self):
        for mod in (cuboai_pure, playback_pure):
            sess, ports = _run_discovery_only(mod, answer_port=32761)
            assert ports[:2] == [32761, 32761]
            assert 32760 not in ports
            assert sess._discovery_port == 32761
            assert sess._video_start_late() == (0x01FF, bytes([0, 0, 0, 0, 4, 0, 1, 0]))

    def test_discovery_falls_back_to_two_probes_on_32760_when_32761_silent(self):
        for mod in (cuboai_pure, playback_pure):
            sess, ports = _run_discovery_only(mod, answer_port=32760)
            assert ports[:4] == [32761, 32761, 32760, 32760]
            assert sess._discovery_port == 32760
            assert sess._video_start_late() == (0x01FF, bytes([0, 0, 0, 0, 1, 0, 0, 0]))

    def test_video_start_upfront_unchanged_for_current_firmware(self):
        # 0x01FF must never precede 0x0300; _VIDEO_START only holds 0x00FF.
        assert cuboai_pure.TUTKDirectSession._VIDEO_START == [(0x00FF, b"\x00\x00")]
        assert playback_pure.TUTKDirectSession._VIDEO_START == [(0x00FF, b"\x00\x00")]

    def test_video_start_late_gated_on_legacy_discovery_port(self):
        for mod in (cuboai_pure, playback_pure):
            sess = _make_session(mod)
            # Default / 3.x camera (32761) keeps the original 04 00 01 00 payload
            assert sess._video_start_late() == (0x01FF, bytes([0, 0, 0, 0, 4, 0, 1, 0]))
            sess._discovery_port = 32761
            assert sess._video_start_late() == (0x01FF, bytes([0, 0, 0, 0, 4, 0, 1, 0]))
            # Legacy camera (32760) switches 0x01FF to 01 00 00 00
            sess._discovery_port = 32760
            assert sess._video_start_late() == (0x01FF, bytes([0, 0, 0, 0, 1, 0, 0, 0]))

    def test_standard_frameinfo_with_dimensions_is_accepted(self):
        fi = _build_frameinfo(0x0050, 1, 1920, 1080)
        assert cuboai_pure._looks_like_frameinfo(fi) is True
        assert playback_pure._looks_like_frameinfo(fi) is True

    def test_legacy_zero_dimension_frameinfo_is_accepted(self):
        # Firmware 1.0.1761 keyframe (kf=1) and P-frame (kf=0) with width=0, height=0
        for mod in (cuboai_pure, playback_pure):
            assert mod._looks_like_frameinfo(_build_frameinfo(0x0050, 1, 0, 0)) is True
            assert mod._looks_like_frameinfo(_build_frameinfo(0x0050, 0, 0, 0)) is True
            assert mod._looks_like_frameinfo(_build_frameinfo(0x004E, 1, 0, 0)) is True

    def test_legacy_zero_dimension_frameinfo_rejects_invalid_flags(self):
        # Guard against matching arbitrary zero-padded slice data
        for mod in (cuboai_pure, playback_pure):
            assert mod._looks_like_frameinfo(_build_frameinfo(0x0050, 2, 0, 0)) is False
            assert mod._looks_like_frameinfo(_build_frameinfo(0x0050, 0x0100, 0, 0)) is False

    def test_unknown_codec_is_rejected(self):
        for mod in (cuboai_pure, playback_pure):
            assert mod._looks_like_frameinfo(_build_frameinfo(0x1234, 1, 0, 0)) is False
