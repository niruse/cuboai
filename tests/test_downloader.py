"""Tests for go2rtc binary architecture validation (issue #80 regression).

The repo used to ship an ARM64 go2rtc binary and the downloader skipped
re-downloading whenever a file existed, so x86_64 hosts kept a binary that
could never start. _binary_matches_arch validates the ELF e_machine so a
wrong-arch binary self-heals.
"""

import io
import os
import struct
import tarfile
import tempfile

import pytest

from custom_components.cuboai import downloader


def _write_elf(path, e_machine: int):
    # Minimal 20-byte ELF header: magic + padding + e_machine at offset 18
    header = bytearray(20)
    header[0:4] = b"\x7fELF"
    struct.pack_into("<H", header, 18, e_machine)
    with open(path, "wb") as f:
        f.write(bytes(header))


def _write_macho64(path, cputype: int):
    # Minimal 20-byte 64-bit Mach-O header: MH_MAGIC_64 (LE) + cputype at offset 4
    header = bytearray(20)
    header[0:4] = b"\xcf\xfa\xed\xfe"
    struct.pack_into("<I", header, 4, cputype)
    with open(path, "wb") as f:
        f.write(bytes(header))


class TestBinaryMatchesArch:
    def test_amd64_binary_matches_amd64(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "go2rtc")
            _write_elf(p, 62)  # EM_X86_64
            assert downloader._binary_matches_arch(p, "amd64", system="Linux") is True

    def test_arm64_binary_does_not_match_amd64(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "go2rtc")
            _write_elf(p, 183)  # EM_AARCH64
            assert downloader._binary_matches_arch(p, "amd64", system="Linux") is False

    def test_arm64_binary_matches_arm64(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "go2rtc")
            _write_elf(p, 183)
            assert downloader._binary_matches_arch(p, "arm64", system="Linux") is True

    def test_non_elf_file_is_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "go2rtc")
            with open(p, "wb") as f:
                f.write(b"#!/bin/sh\necho not elf\n")
            assert downloader._binary_matches_arch(p, "amd64", system="Linux") is False

    def test_missing_file_is_rejected(self):
        assert downloader._binary_matches_arch("/no/such/go2rtc", "amd64", system="Linux") is False

    def test_unknown_arch_is_permissive(self):
        # Unknown host arch: don't fight it, accept whatever exists
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "go2rtc")
            _write_elf(p, 62)
            assert downloader._binary_matches_arch(p, "sparc", system="Linux") is True

    def test_darwin_amd64_macho_matches_amd64(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "go2rtc")
            _write_macho64(p, 0x01000007)  # CPU_TYPE_X86_64
            assert downloader._binary_matches_arch(p, "amd64", system="Darwin") is True

    def test_darwin_arm64_macho_does_not_match_amd64(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "go2rtc")
            _write_macho64(p, 0x0100000C)  # CPU_TYPE_ARM64
            assert downloader._binary_matches_arch(p, "amd64", system="Darwin") is False

    def test_darwin_rejects_linux_elf_binary(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "go2rtc")
            _write_elf(p, 62)
            assert downloader._binary_matches_arch(p, "amd64", system="Darwin") is False


class TestGo2rtcAssetHelpers:
    def test_asset_url_on_linux(self):
        url, is_tarball = downloader._go2rtc_asset_url("amd64", system="Linux")
        assert url.endswith("/go2rtc_linux_amd64")
        assert is_tarball is False

    def test_asset_url_on_darwin(self):
        url, is_tarball = downloader._go2rtc_asset_url("amd64", system="Darwin")
        assert url.endswith("/go2rtc_darwin_amd64.tar.gz")
        assert is_tarball is True

    def test_extract_go2rtc_from_tarball(self):
        buf = io.BytesIO()
        payload = b"\xcf\xfa\xed\xfeFAKE_BINARY"
        with tarfile.open(fileobj=buf, mode="w:gz") as tar:
            info = tarfile.TarInfo(name="go2rtc_darwin_amd64")
            info.size = len(payload)
            tar.addfile(info, io.BytesIO(payload))
        assert downloader._extract_go2rtc_from_tarball(buf.getvalue()) == payload

    def test_extract_go2rtc_from_tarball_missing_binary_raises(self):
        buf = io.BytesIO()
        with tarfile.open(fileobj=buf, mode="w:gz") as tar:
            info = tarfile.TarInfo(name="README.txt")
            info.size = 2
            tar.addfile(info, io.BytesIO(b"hi"))
        with pytest.raises(RuntimeError, match="go2rtc binary not found"):
            downloader._extract_go2rtc_from_tarball(buf.getvalue())
