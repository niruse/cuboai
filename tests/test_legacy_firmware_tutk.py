"""Tests for legacy CuboAi firmware (e.g. 1.0.1761) TUTK transport compatibility.

Older CuboAi firmware differs from current 3.x firmware in three wire-level details:
1. LAN-search discovery listens on UDP 32760 (UDP 32761 returns ICMP Port Unreachable).
2. Video streaming requires IOTYPE_USER_IPCAM_START (0x01FF) with reserved=01 00 00 00.
3. The 24-byte video FRAMEINFO trailer leaves width/height at [8:12] zeroed.
"""

import struct

from custom_components.cuboai.tutk import cuboai_pure
from custom_components.cuboai.tutk.playback_engine import cuboai_pure as playback_pure


def _build_frameinfo(codec_id: int, flags: int, width: int, height: int) -> bytes:
    buf = bytearray(24)
    struct.pack_into("<H", buf, 0, codec_id)
    struct.pack_into("<H", buf, 2, flags)
    struct.pack_into("<H", buf, 8, width)
    struct.pack_into("<H", buf, 10, height)
    return bytes(buf)


class TestLegacyFirmwareTutk:
    def test_discovery_ports_include_32761_and_32760(self):
        assert cuboai_pure.TUTKDirectSession._DISCOVERY_PORTS == (32761, 32760)
        assert playback_pure.TUTKDirectSession._DISCOVERY_PORTS == (32761, 32760)

    def test_video_start_includes_legacy_start_payload(self):
        assert (0x01FF, bytes([0, 0, 0, 0, 1, 0, 0, 0])) in cuboai_pure.TUTKDirectSession._VIDEO_START

    def test_standard_frameinfo_with_dimensions_is_accepted(self):
        fi = _build_frameinfo(0x0050, 1, 1920, 1080)
        assert cuboai_pure._looks_like_frameinfo(fi) is True

    def test_legacy_zero_dimension_frameinfo_is_accepted(self):
        # Firmware 1.0.1761 keyframe (kf=1) and P-frame (kf=0) with width=0, height=0
        assert cuboai_pure._looks_like_frameinfo(_build_frameinfo(0x0050, 1, 0, 0)) is True
        assert cuboai_pure._looks_like_frameinfo(_build_frameinfo(0x0050, 0, 0, 0)) is True
        assert cuboai_pure._looks_like_frameinfo(_build_frameinfo(0x004E, 1, 0, 0)) is True

    def test_legacy_zero_dimension_frameinfo_rejects_invalid_flags(self):
        # Guard against matching arbitrary zero-padded slice data
        assert cuboai_pure._looks_like_frameinfo(_build_frameinfo(0x0050, 2, 0, 0)) is False
        assert cuboai_pure._looks_like_frameinfo(_build_frameinfo(0x0050, 0x0100, 0, 0)) is False

    def test_unknown_codec_is_rejected(self):
        assert cuboai_pure._looks_like_frameinfo(_build_frameinfo(0x1234, 1, 0, 0)) is False
