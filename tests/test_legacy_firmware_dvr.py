"""Tests for legacy CuboAi firmware (e.g. 1.0.1761) DVR playback support.

Legacy firmware sends recorded playback A/V on channel N using 56-byte header
frames (dec[28] in 0x03=audio, 0x05=video keyframe, 0x07=video P-frame) instead
of 64-byte 0x0C frames, and leaves sample_rate/channels at [8:12] zeroed in the
24-byte audio FRAMEINFO trailer while populating a Unix epoch timestamp at [12:16].
"""

import importlib.util
import os
import struct
import sys

import pytest

_TUTK = os.path.join(os.path.dirname(__file__), "..", "custom_components", "cuboai", "tutk")
_ENGINE = os.path.join(_TUTK, "playback_engine")


def _load(name: str, directory: str, fname: str):
    spec = importlib.util.spec_from_file_location(name, os.path.join(directory, fname))
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


_main_cp = _load("legacy_dvr_main_pure", _TUTK, "cuboai_pure.py")
_main_pb = _load("legacy_dvr_main_playback", _TUTK, "cuboai_playback.py")
_eng_cp = _load("legacy_dvr_eng_pure", _ENGINE, "cuboai_pure.py")
_eng_pb = _load("legacy_dvr_eng_playback", _ENGINE, "cuboai_playback.py")


@pytest.fixture(params=["main", "playback_engine"])
def pair(request, monkeypatch):
    """Parametrize tests across both tutk/ and tutk/playback_engine/."""
    if request.param == "main":
        monkeypatch.setitem(sys.modules, "cuboai_pure", _main_cp)
        return _main_cp, _main_pb
    monkeypatch.setitem(sys.modules, "cuboai_pure", _eng_cp)
    return _eng_cp, _eng_pb


def _build_video_frameinfo(codec_id: int, kf: int, ts_sec: int, width: int = 0, height: int = 0) -> bytes:
    fi = bytearray(24)
    struct.pack_into("<H", fi, 0, codec_id)
    fi[2] = kf
    struct.pack_into("<HH", fi, 8, width, height)
    struct.pack_into("<I", fi, 12, ts_sec)
    return bytes(fi)


def _build_audio_frameinfo(
    codec_id: int = 0x0088,
    flags: int = 0x000E,
    sample_rate: int = 0,
    channels: int = 0,
    ts_sec: int = 1797906562,
) -> bytes:
    fi = bytearray(24)
    struct.pack_into("<HH", fi, 0, codec_id, flags)
    struct.pack_into("<HH", fi, 8, sample_rate, channels)
    struct.pack_into("<I", fi, 12, ts_sec)
    return bytes(fi)


def _build_adts_frame(payload_len: int = 16) -> bytes:
    """Minimal syntactically valid AAC-ADTS frame (7-byte header + payload)."""
    frame_len = 7 + payload_len
    hdr = bytearray(7)
    hdr[0] = 0xFF
    hdr[1] = 0xF1
    hdr[2] = 0x60
    hdr[3] = 0x80 | ((frame_len >> 11) & 0x03)
    hdr[4] = (frame_len >> 3) & 0xFF
    hdr[5] = ((frame_len & 0x07) << 5) | 0x1F
    hdr[6] = 0xFC
    return bytes(hdr) + (b"\xaa" * payload_len)


def _build_legacy_frag(
    subtype: int,
    channel: int,
    idx: int,
    frag: int,
    payload: bytes,
    *,
    flags: int = 0x00,
    ext_bytes: bytes | None = None,
) -> bytes:
    """Build a legacy 56-byte (or 64-byte extended) DVR fragment."""
    hdr = bytearray(56)
    hdr[14] = channel
    hdr[28] = subtype
    hdr[29] = flags
    struct.pack_into("<H", hdr, 38, frag)
    struct.pack_into("<H", hdr, 44, len(payload))
    struct.pack_into("<H", hdr, 48, idx)
    if ext_bytes is not None:
        hdr[29] |= 0x08
        return bytes(hdr[:36]) + ext_bytes + bytes(hdr[36:]) + payload
    return bytes(hdr) + payload


class TestLegacyAudioFrameinfo:
    def test_standard_audio_frameinfo_is_accepted(self, pair):
        cp, _ = pair
        fi = _build_audio_frameinfo(sample_rate=16000, channels=2, ts_sec=1797906562)
        assert cp._looks_like_audio_frameinfo(fi) is True

    def test_legacy_zero_rate_audio_frameinfo_with_unix_epoch_is_accepted(self, pair):
        cp, _ = pair
        fi = _build_audio_frameinfo(sample_rate=0, channels=0, flags=0x000E, ts_sec=1797906562)
        assert cp._looks_like_audio_frameinfo(fi) is True

    def test_legacy_audio_frameinfo_rejects_non_epoch_uptime_and_invalid_flags(self, pair):
        cp, _ = pair
        # Live audio on 1.0.1761 carries an uptime-ms counter (~165M), not a Unix epoch
        assert cp._looks_like_audio_frameinfo(_build_audio_frameinfo(ts_sec=165701438)) is False
        assert cp._looks_like_audio_frameinfo(_build_audio_frameinfo(ts_sec=0)) is False
        assert cp._looks_like_audio_frameinfo(_build_audio_frameinfo(flags=0x010E, ts_sec=1797906562)) is False
        assert cp._looks_like_audio_frameinfo(_build_audio_frameinfo(codec_id=0x1234, ts_sec=1797906562)) is False


class TestLegacyDvrPlaybackReader:
    def test_reassembles_legacy_audio_keyframe_and_pframe(self, pair):
        _, pb = pair
        ts = 1797906562
        reader = pb.PlaybackReader(1)
        out = []

        # AU 10: single-fragment AAC audio (0x03)
        adts = _build_adts_frame(20)
        audio_payload = adts + _build_audio_frameinfo(ts_sec=ts)
        reader.feed(_build_legacy_frag(0x03, 1, idx=10, frag=0, payload=audio_payload, flags=0x05), out)

        # AU 11: 2-fragment H.264 IDR keyframe (0x05) with 8-byte header extension on frag 1
        idr_nal = b"\x00\x00\x00\x01\x67\x64\x00\x2a" + (b"\x11" * 60)
        idr_full = idr_nal + _build_video_frameinfo(0x004E, kf=1, ts_sec=ts)
        reader.feed(
            _build_legacy_frag(
                0x05, 1, idx=11, frag=1, payload=idr_full[:40], ext_bytes=b"\xcd\x1b\x14\x00\x5b\x00\x54\x00"
            ),
            out,
        )
        reader.feed(_build_legacy_frag(0x05, 1, idx=11, frag=2, payload=idr_full[40:], flags=0x05), out)

        # AU 12: single-fragment H.264 P-frame (0x07)
        p_nal = b"\x00\x00\x00\x01\x61\xe0\x22\x14" + (b"\x22" * 24)
        p_full = p_nal + _build_video_frameinfo(0x004E, kf=0, ts_sec=ts + 1)
        reader.feed(_build_legacy_frag(0x07, 1, idx=12, frag=3, payload=p_full, flags=0x05), out)

        reader.flush(out)

        assert [kind for kind, _, _ in out] == ["audio", "video", "video"]
        assert out[0][1] == adts
        assert out[0][2]["codec"] == "aac"
        assert out[0][2]["ts_sec"] == ts
        assert out[1][1] == idr_nal
        assert out[1][2]["codec"] == "h264"
        assert out[1][2]["keyframe"] is True
        assert out[1][2]["ts_sec"] == ts
        assert out[2][1] == p_nal
        assert out[2][2]["keyframe"] is False
        assert out[2][2]["ts_sec"] == ts + 1
        assert reader.dropped == 0
        if hasattr(reader, "ext_parsed"):
            assert reader.ext_parsed == 1

    def test_legacy_extension_respects_cuboai_av_ext_off(self, monkeypatch):
        monkeypatch.setitem(sys.modules, "cuboai_pure", _eng_cp)
        monkeypatch.setenv("CUBOAI_AV_EXT", "0")
        reader = _eng_pb.PlaybackReader(1)
        out = []

        frag = _build_legacy_frag(
            0x07,
            1,
            idx=1,
            frag=1,
            payload=b"\x00\x00\x00\x01\x61" + (b"\x33" * 20),
            ext_bytes=b"\x9a\x1c\x2f\x00\x08\x00\x18\x00",
        )
        reader.feed(frag, out)
        assert reader.ext_parsed == 0
        assert reader.sub2 == 1
        assert reader.frames == 0

    def test_malformed_legacy_lengths_and_wrong_channel_are_rejected(self, pair):
        _, pb = pair
        reader = pb.PlaybackReader(1)
        out = []

        valid = _build_legacy_frag(0x05, 1, idx=1, frag=1, payload=b"\x00\x00\x00\x01\x67" + b"\x44" * 20)
        # Trailing garbage breaks exact len == 56 + avlen check
        reader.feed(valid + b"\xff", out)
        # Truncated payload breaks exact len == 56 + avlen check
        reader.feed(valid[:-1], out)
        # Wrong channel (channel 0 instead of 1)
        reader.feed(_build_legacy_frag(0x05, 0, idx=1, frag=1, payload=b"\x00\x00\x00\x01\x67" + b"\x44" * 20), out)
        # avlen == 0
        zero_len = bytearray(57)
        zero_len[14] = 1
        zero_len[28] = 0x05
        reader.feed(bytes(zero_len), out)

        assert reader.frames == 0
        assert reader.frag_hi is None
        assert out == []
