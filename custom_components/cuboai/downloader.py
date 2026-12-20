import io
import logging
import os
import platform
import stat
import tarfile

import aiohttp

_LOGGER = logging.getLogger(__name__)

DOCKER_REGISTRY = "https://registry-1.docker.io/v2"
DOCKER_AUTH = "https://auth.docker.io/token?service=registry.docker.io&scope=repository:mrlt8/wyze-bridge:pull"

GO2RTC_REPO = "AlexxIT/go2rtc"

# HA host architecture -> go2rtc release-asset architecture.
# go2rtc publishes builds for far more platforms than the native TUTK lib,
# and the pure-Python transport needs no native lib at all — so every arch
# here gets full local streaming.
_GO2RTC_ARCH = {
    "x86_64": "amd64",
    "amd64": "amd64",
    "aarch64": "arm64",
    "arm64": "arm64",
    "armv7l": "arm",
    "armv6l": "arm",
    "arm": "arm",
    "i386": "386",
    "i686": "386",
}

# The optional native TUTK lib (extracted from the wyze-bridge Docker image)
# only exists for these two; everywhere else the pure backend is used.
_TUTK_DOCKER_ARCH = {
    "x86_64": "amd64",
    "amd64": "amd64",
    "aarch64": "arm64",
    "arm64": "arm64",
}

# go2rtc release-asset arch -> expected ELF e_machine value (Linux)
_ELF_MACHINE = {
    "amd64": 62,  # EM_X86_64
    "arm64": 183,  # EM_AARCH64
    "arm": 40,  # EM_ARM
    "386": 3,  # EM_386
}

# go2rtc release-asset arch -> expected Mach-O cputype (macOS)
_MACHO_CPUTYPE = {
    "amd64": 0x01000007,  # CPU_TYPE_X86_64
    "arm64": 0x0100000C,  # CPU_TYPE_ARM64
}

_MACHO_MAGIC_64_LE = b"\xcf\xfa\xed\xfe"
_MACHO_FAT_MAGICS = (b"\xca\xfe\xba\xbe", b"\xbe\xba\xfe\xca")


def _binary_matches_arch(path: str, go2rtc_arch: str, system: str | None = None) -> bool:
    """Return True if the binary at `path` matches the host OS and architecture.

    An existence-only check kept a wrong-architecture or wrong-OS binary forever
    (e.g. an ARM64 or Linux ELF go2rtc on an x86_64 or macOS host), so go2rtc
    silently failed to start and every RTSP consumer got 'Connection refused'
    (issue #80).
    """
    host_os = platform.system() if system is None else system
    try:
        import struct

        with open(path, "rb") as f:
            header = f.read(20)
        if host_os == "Darwin":
            if len(header) < 8:
                return False
            magic = header[:4]
            if magic == _MACHO_MAGIC_64_LE:
                expected_cpu = _MACHO_CPUTYPE.get(go2rtc_arch)
                if expected_cpu is None:
                    return True  # unknown arch: don't fight it
                return struct.unpack_from("<I", header, 4)[0] == expected_cpu
            return magic in _MACHO_FAT_MAGICS

        expected_elf = _ELF_MACHINE.get(go2rtc_arch)
        if expected_elf is None:
            return True  # unknown arch: don't fight it
        if len(header) < 20 or header[:4] != b"\x7fELF":
            return False
        return struct.unpack_from("<H", header, 18)[0] == expected_elf
    except OSError:
        return False


def _go2rtc_asset_url(go2rtc_arch: str, system: str | None = None) -> tuple[str, bool]:
    """Return ``(download_url, is_tarball)`` for the host OS and architecture."""
    host_os = platform.system() if system is None else system
    base = f"https://github.com/{GO2RTC_REPO}/releases/latest/download"
    if host_os == "Darwin":
        return f"{base}/go2rtc_darwin_{go2rtc_arch}.tar.gz", True
    return f"{base}/go2rtc_linux_{go2rtc_arch}", False


def _extract_go2rtc_from_tarball(archive_bytes: bytes) -> bytes:
    """Extract the go2rtc executable from a macOS `.tar.gz` release archive."""
    with tarfile.open(fileobj=io.BytesIO(archive_bytes), mode="r:gz") as tar:
        member = next(
            (m for m in tar.getmembers() if m.isfile() and os.path.basename(m.name).startswith("go2rtc")),
            None,
        )
        if member is None:
            raise RuntimeError("go2rtc binary not found inside macOS tar.gz archive")
        extracted = tar.extractfile(member)
        if extracted is None:
            raise RuntimeError("Failed to read go2rtc binary from macOS tar.gz archive")
        return extracted.read()


async def _get_docker_token(session: aiohttp.ClientSession) -> str:
    """Get anonymous pull token for wyze-bridge from Docker Hub."""
    async with session.get(DOCKER_AUTH) as resp:
        resp.raise_for_status()
        data = await resp.json()
        return data["token"]


async def _download_tutk_libs(hass, docker_arch: str, dest_dir: str):
    """Download TUTK libraries from wyze-bridge docker image."""
    await hass.async_add_executor_job(os.makedirs, dest_dir, 0o777, True)

    # Target files
    targets = ["libIOTCAPIs_ALL.so"]

    def _have_all():
        return all(os.path.exists(os.path.join(dest_dir, t)) for t in targets)

    if await hass.async_add_executor_job(_have_all):
        _LOGGER.debug("TUTK libraries already downloaded.")
        return

    _LOGGER.info(f"Downloading TUTK native libraries ({docker_arch})...")

    async with aiohttp.ClientSession() as session:
        token = await _get_docker_token(session)
        headers = {"Authorization": f"Bearer {token}"}

        # 1. Get manifest list
        headers["Accept"] = (
            "application/vnd.docker.distribution.manifest.v2+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.oci.image.index.v1+json"
        )

        async with session.get(f"{DOCKER_REGISTRY}/mrlt8/wyze-bridge/manifests/latest", headers=headers) as resp:
            resp.raise_for_status()
            manifest = await resp.json()

        # 2. Find correct architecture manifest digest
        digest = None
        if "manifests" in manifest:
            for m in manifest["manifests"]:
                if m.get("platform", {}).get("architecture") == docker_arch:
                    digest = m["digest"]
                    break

            if not digest:
                raise RuntimeError(f"Could not find Docker manifest for architecture {docker_arch}")

            headers["Accept"] = "application/vnd.docker.distribution.manifest.v2+json"
            async with session.get(f"{DOCKER_REGISTRY}/mrlt8/wyze-bridge/manifests/{digest}", headers=headers) as resp:
                resp.raise_for_status()
                manifest = await resp.json()

        # 3. We assume the libraries are in the last layer (app layer)
        # We will iterate backwards through the layers to find the files
        layers = reversed(manifest.get("layers", []))
        found = []

        for layer in layers:
            if len(found) == len(targets):
                break

            layer_digest = layer["digest"]
            _LOGGER.debug(f"Downloading layer {layer_digest}...")

            async with session.get(
                f"{DOCKER_REGISTRY}/mrlt8/wyze-bridge/blobs/{layer_digest}", headers=headers
            ) as resp:
                resp.raise_for_status()
                tar_bytes = await resp.read()

            def _extract(blob=tar_bytes):
                # gunzip + tar scan is CPU/disk heavy — run in the executor,
                # never on the event loop.
                extracted = []
                with tarfile.open(fileobj=io.BytesIO(blob), mode="r:gz") as tar:
                    for member in tar.getmembers():
                        basename = os.path.basename(member.name)
                        if basename in targets and basename not in found:
                            out_path = os.path.join(dest_dir, basename)
                            tmp_path = out_path + ".tmp"
                            with open(tmp_path, "wb") as f:
                                f.write(tar.extractfile(member).read())
                            os.replace(tmp_path, out_path)
                            extracted.append(basename)
                            if len(found) + len(extracted) == len(targets):
                                break
                return extracted

            found.extend(await hass.async_add_executor_job(_extract))

        if len(found) < len(targets):
            raise RuntimeError(f"Could not find all TUTK libraries in docker image for {docker_arch}")


async def _download_go2rtc(hass, go2rtc_arch: str, dest_dir: str):
    """Download go2rtc binary from GitHub."""
    binary_path = os.path.join(dest_dir, "go2rtc")

    def _existing_binary_valid():
        os.makedirs(dest_dir, exist_ok=True)
        if not os.path.exists(binary_path):
            return False
        # Existence is not enough: validate the ELF architecture so a stale
        # wrong-arch binary (e.g. ARM64 on an x86_64 host) self-heals instead
        # of persisting forever (issue #80).
        if _binary_matches_arch(binary_path, go2rtc_arch):
            return True
        _LOGGER.warning(
            "Existing go2rtc binary does not match host architecture (%s) — replacing it.",
            go2rtc_arch,
        )
        try:
            os.remove(binary_path)
        except OSError as e:
            _LOGGER.error("Could not remove wrong-architecture go2rtc binary: %s", e)
        return False

    if await hass.async_add_executor_job(_existing_binary_valid):
        _LOGGER.debug("go2rtc binary already downloaded.")
        return

    url, is_tarball = _go2rtc_asset_url(go2rtc_arch)

    _LOGGER.info("Downloading go2rtc for %s/%s...", platform.system(), go2rtc_arch)

    async with aiohttp.ClientSession() as session:
        async with session.get(url) as resp:
            resp.raise_for_status()
            content = await resp.read()

    def _write():
        # Write to a temp file and atomically rename so an interrupted
        # download can never leave a truncated binary that the existence
        # check above would then treat as valid forever.
        binary_bytes = _extract_go2rtc_from_tarball(content) if is_tarball else content
        tmp_path = binary_path + ".tmp"
        with open(tmp_path, "wb") as f:
            f.write(binary_bytes)
        st = os.stat(tmp_path)
        os.chmod(tmp_path, st.st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
        os.replace(tmp_path, binary_path)

    await hass.async_add_executor_job(_write)
    _LOGGER.debug("go2rtc downloaded and marked as executable.")


async def async_ensure_dependencies(hass) -> bool:
    """Ensure the go2rtc binary (required for streaming) and the optional
    native TUTK library are downloaded.

    Returns True when go2rtc is available. The native TUTK lib is best-effort:
    the pure-Python transport covers every architecture without it.
    """
    machine = platform.machine().lower()
    go2rtc_arch = _GO2RTC_ARCH.get(machine)
    tutk_arch = _TUTK_DOCKER_ARCH.get(machine)

    if not go2rtc_arch:
        _LOGGER.warning(
            "No go2rtc build known for architecture %s — local streaming disabled "
            "(camera control still works via the pure-Python transport).",
            machine,
        )

    # Check for Alpine Linux and install gcompat so the (optional) native
    # glibc TUTK library can load
    if tutk_arch and os.path.exists("/sbin/apk"):

        def _install_gcompat():
            try:
                _LOGGER.debug("Alpine Linux detected. Ensuring gcompat is installed...")
                os.system("apk add --no-cache gcompat >/dev/null 2>&1")
                import ctypes

                # Pre-load it into global namespace so ctypes can find the symbols later
                try:
                    ctypes.CDLL("libgcompat.so.0", mode=ctypes.RTLD_GLOBAL)
                except Exception:
                    pass
            except Exception as e:
                _LOGGER.warning(f"Failed to install gcompat: {e}")

        await hass.async_add_executor_job(_install_gcompat)

    base_dir = os.path.dirname(__file__)
    libs_dir = os.path.join(base_dir, "libs", machine)
    bin_dir = os.path.join(base_dir, "bin")

    go2rtc_ok = not go2rtc_arch  # nothing to do counts as "not failed"
    if go2rtc_arch:
        try:
            await _download_go2rtc(hass, go2rtc_arch, bin_dir)
            go2rtc_ok = True
        except Exception as e:
            _LOGGER.error(f"Failed to download go2rtc: {e}")

    if tutk_arch:
        try:
            await _download_tutk_libs(hass, tutk_arch, libs_dir)
        except Exception as e:
            # Optional: the pure-Python backend needs no native library.
            _LOGGER.info(f"Native TUTK library unavailable ({e}); using pure-Python transport.")

    return go2rtc_ok
