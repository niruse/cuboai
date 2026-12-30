import asyncio
import glob
import logging
import os
import re
import shutil
import socket
import stat
import subprocess
import sys
import threading
import time

import yaml
from homeassistant.core import HomeAssistant

from . import redact
from .const import (
    DESIRED_API_PORT,
    DOMAIN,
    H264_KEYINT,
    H264_RESOLUTIONS,
    NOTIFY_ON_RESTART_DEFAULT,
    OPT_NOTIFY_ON_RESTART,
    OPT_PROTECT_AUDIO_CAMERAS,
    OPT_PROTECT_AUDIO_GAIN,
    OPT_PROTECT_ENABLED,
    OPT_VAAPI_DEVICE,
    PROTECT_AUDIO_GAIN_DEFAULT,
    VAAPI_DEVICE_PATTERN,
    h264_encoder,
    h264_resolution,
    protect_camera_ids,
    protect_stream_name,
    protect_stream_target,
)

_LOGGER = logging.getLogger(__name__)

# ── every camera frame once ───────────────────────────────────────────────────
#
# go2rtc's transcodes write to its RTSP server, and ffmpeg's RTSP muxer is
# constant-frame-rate: ffmpeg pads the output up to the frame rate it GUESSED
# for the input by repeating frames. A Cubo 3's HEVC is guessed at 29.92 fps
# while the camera sends 15, so more than half of what libx264 encoded were
# repeats (#85: dup=604 of 1120 frames, on a Raspberry Pi 4 that then fell to
# 0.66x real time). Passthrough encodes each camera frame exactly once.
FPS_MODE_PASSTHROUGH = "-fps_mode passthrough"
#: The same for ffmpeg before 5.1, which has no -fps_mode (-vsync is deprecated
#: in later versions but still accepted by 8.1).
VSYNC_PASSTHROUGH = "-vsync passthrough"
_FPS_FLAG: str | None = None
#: dump_extra: SPS/PPS in front of every keyframe, see h264_transcode_args (#85).
VAAPI_H264_ARGS = f"-c:v h264_vaapi -g {H264_KEYINT} -bf 0 -profile:v high -level:v 4.0 -sei:v 0 -bsf:v dump_extra"


def vaapi_dimensions(resolution: str) -> tuple[str, str]:
    """Return bounded, aspect-preserving VAAPI dimensions."""
    width, height = H264_RESOLUTIONS[resolution]
    return (
        f"'min({width},iw)'",
        f"'min({height},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
    )


def _render_device_ok(device) -> bool:
    """A Linux render node (`/dev/dri/renderD<n>`) this process can read and write."""
    try:
        return bool(
            isinstance(device, str)
            and re.fullmatch(VAAPI_DEVICE_PATTERN, device)
            and stat.S_ISCHR(os.stat(device).st_mode)
            and os.access(device, os.R_OK | os.W_OK)
        )
    except (OSError, ValueError):
        return False


def vaapi_devices() -> list[str]:
    """List accessible Linux render nodes."""
    if sys.platform != "linux":
        return []
    try:
        candidates = glob.glob("/dev/dri/renderD*")
    except OSError:
        return []
    devices = [device for device in candidates if _render_device_ok(device)]
    return sorted(devices, key=lambda device: int(device.rsplit("renderD", 1)[1]))


#: (device, resolution) pairs whose encoding test passed in this Home Assistant
#: run. The test spawns ffmpeg (up to 10 s) and ran on EVERY engine start --
#: Home Assistant startup awaits that start, and so does each watchdog restart.
#: Only a pass is remembered: a failure is retried at the next start, so fixing
#: the driver or the container needs a reload, not a restart. The cheap device
#: check still runs every time, so a GPU that disappeared falls back at once.
_VAAPI_PASSED: set[tuple[str, str]] = set()


def vaapi_filters(resolution: str) -> str:
    """The -vf chain go2rtc 1.9.14 builds for `#hardware=vaapi` + `#width/#height`
    on an h264 output (internal/ffmpeg/hardware: InsertFilter + fixPixelFormat),
    so the startup test exercises the same filters the live stream runs."""
    width, height = vaapi_dimensions(resolution)
    return f"format=vaapi|nv12,hwupload,scale_vaapi={width}:{height}:out_color_matrix=bt709:out_range=tv:format=nv12"


def _probe_vaapi(device: str, resolution: str) -> bool:
    """Whether VAAPI can scale and encode on `device`; blocking (see _VAAPI_PASSED)."""
    if sys.platform != "linux" or not _render_device_ok(device):
        return False
    if (device, resolution) in _VAAPI_PASSED:
        return True
    if _vaapi_encode_test(device, resolution):
        _VAAPI_PASSED.add((device, resolution))
        return True
    return False


def _vaapi_encode_test(device: str, resolution: str) -> bool:
    """Scale and encode one synthetic frame through VAAPI. Blocking, <= 10 s."""
    filters = vaapi_filters(resolution)
    try:
        result = subprocess.run(
            [
                "ffmpeg",
                "-hide_banner",
                "-loglevel",
                "error",
                "-nostdin",
                "-vaapi_device",
                device,
                "-f",
                "lavfi",
                "-i",
                "color=size=128x128:rate=1",
                "-vf",
                filters,
                "-frames:v",
                "1",
                *VAAPI_H264_ARGS.split(),
                "-f",
                "null",
                "-",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=10,
            check=False,
        )
        return result.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def fps_passthrough_flag(version_text: str) -> str:
    """`ffmpeg -version` output -> the option that keeps every frame exactly once.

    A version that cannot be read (a git build says `N-12345-g…`) is taken as
    current: -fps_mode exists since 5.1, and 5.1 is older than any ffmpeg that
    Home Assistant 2024.1 (this integration's minimum) ships in its images.
    """
    m = re.search(r"ffmpeg version n?(\d+)\.(\d+)", version_text or "")
    if m and (int(m.group(1)), int(m.group(2))) < (5, 1):
        return VSYNC_PASSTHROUGH
    return FPS_MODE_PASSTHROUGH


def _ffmpeg_version_text() -> str:
    """The `ffmpeg -version` banner of the ffmpeg go2rtc runs, or "". Blocking."""
    try:
        return subprocess.run(
            ["ffmpeg", "-hide_banner", "-version"], capture_output=True, text=True, timeout=10, check=False
        ).stdout
    except (OSError, subprocess.SubprocessError):
        return ""


def h264_transcode_args(options, fps_flag: str = FPS_MODE_PASSTHROUGH) -> str:
    """The raw ffmpeg arguments of the `cuboai_h264_<id>` transcode (issue #85).

    * every camera frame once (see FPS_MODE_PASSTHROUGH);
    * at most the configured size, keeping the aspect ratio: scale=min(...)
      with force_original_aspect_ratio=decrease only ever SHRINKS, so a source
      already within the cap is untouched. HomeKit cameras top out at
      1920x1080 (~level 4.0); a Cubo 3 (SW05) streams 2560x1440, and HomeKit
      silently refused that ("No Response");
    * H.264 High, level 4.0, a keyframe every H264_KEYINT frames. go2rtc's
      template names its own -level:v and -g, which win over the same options
      given here (they come later on the command line), so both are set
      through -x264-params, which libx264 applies last (ffprobe: High / 4.0);
    * SPS/PPS repeated in front of every keyframe (repeat-headers=1). ffmpeg
      sets the global-header flag for its RTSP output into go2rtc, so libx264
      otherwise sends them ONLY in the SDP. HomeKit copies the video into RTP
      for the Apple device, which never sees that SDP, so it got keyframes it
      could not decode: a full session and still "No Response" (#85, measured
      2026-10-22 on go2rtc 1.9.14 + ffmpeg 8.1.2: 0 of 7 keyframes carried
      SPS/PPS; with repeat-headers=1 every one did -- as the camera's own
      H.264 does, which is why a Cubo 2 played and the transcode did not);
    * one slice per frame (sliced-threads=0). go2rtc's `-tune zerolatency`
      turns on sliced threads, which cut every frame into one slice per thread;
      UniFi Protect on iPhone showed those as a black picture with sound.
      threads=2 keeps the speed of sliced threads for one frame of delay; one
      thread was a third slower, too slow for a Raspberry Pi.
    """
    width, height = H264_RESOLUTIONS[h264_resolution(options)]
    return (
        f"{fps_flag} "
        f"-vf scale='min({width},iw)':'min({height},ih)':force_original_aspect_ratio=decrease"
        f" -profile:v high -x264-params level=4.0:keyint={H264_KEYINT}:repeat-headers=1"
        ":sliced-threads=0:threads=2"
    )


# ── go2rtc process watchdog ───────────────────────────────────────────────────
#
# go2rtc can die on its own, and until now nothing noticed. Observed live: a
# nil-pointer panic inside go2rtc's OWN mp4/fMP4 consumer (pkg/mp4/consumer.go
# -> core.WriteBuffer.Write -> http.response.Flush) when a browser holding an
# MSE stream dropped its connection mid-write. The Go process took SIGSEGV and
# exited; the config entry stayed "loaded", every entity kept its state, and the
# camera was simply blank for 12.5 hours until a human opened the card and saw
# "Cannot connect to host …:1985".
#
# The subprocess is spawned once in start() and its exit code is checked once,
# one second later. After that nobody looks. These three knobs close that hole.
WATCHDOG_INTERVAL = 15.0
# A respawned instance that dies again sooner than this is a failed restart, not
# a recovery — the binary is crash-looping (bad config, unusable port, corrupt
# download) and respawning it faster will not help.
WATCHDOG_MIN_HEALTHY_S = 60.0
# Consecutive failed restarts before the watchdog gives up and stays quiet. A
# crash-loop must not become an infinite spawn loop against the camera: every
# start reclaims ports and re-opens TUTK sessions. Reloading the entry (or
# restarting HA) arms it again.
WATCHDOG_MAX_RESTARTS = 5
#: Size at which go2rtc.log is rolled into go2rtc.log.1. This was only ever
#: enforced when go2rtc STARTED, so a healthy long-running instance appended
#: forever: a user on issue #105 reported 549 MB, and this box was found sitting
#: on an 11 MB "2 MB" backup. Debug logs are meant to be cheap to leave on; an
#: unbounded file on a Home Assistant OS box is not. The watchdog now enforces
#: it while go2rtc runs.
LOG_MAX_BYTES = 2 * 1024 * 1024

__all__ = [
    "DESIRED_API_PORT",
    "NOTIFY_ON_RESTART_DEFAULT",
    "OPT_NOTIFY_ON_RESTART",
    "WATCHDOG_INTERVAL",
    "WATCHDOG_MAX_RESTARTS",
    "WATCHDOG_MIN_HEALTHY_S",
    "Go2RTCManager",
]


def _humanize_uptime(seconds: float) -> str:
    """How long the engine had been up, in the largest unit that reads naturally.

    A crash-loop restart can be seconds old and a healthy one hours old, and
    "0 minutes" or "312 minutes" both read as a bug in the message.
    """
    if seconds < 120:
        return f"{seconds:.0f} seconds"
    if seconds < 7200:
        return f"{seconds / 60:.0f} minutes"
    return f"{seconds / 3600:.1f} hours"


#: Seconds to wait for a WebRTC Camera URL's host name to resolve. The check
#: runs before go2rtc is spawned, so a hung resolver must not delay the start.
_RESOLVE_TIMEOUT = 2.0


async def _is_this_host(hostname: str) -> bool:
    """Whether `hostname` names this machine (any of its own addresses).

    An address is ours exactly when a socket can bind to it, so no interface
    list is needed. Names are resolved without blocking the event loop, and
    give up after _RESOLVE_TIMEOUT (TimeoutError is an OSError).
    """
    if not hostname:
        return False
    if hostname.lower() == "localhost":
        return True
    import asyncio
    import ipaddress

    try:
        addrs = [ipaddress.ip_address(hostname.strip("[]"))]
    except ValueError:
        try:
            infos = await asyncio.wait_for(asyncio.get_running_loop().getaddrinfo(hostname, None), _RESOLVE_TIMEOUT)
        except OSError:
            return False
        addrs = [ipaddress.ip_address(info[4][0].split("%")[0]) for info in infos]
    for addr in addrs:
        if addr.is_loopback:
            return True
        family = socket.AF_INET6 if addr.version == 6 else socket.AF_INET
        try:
            with socket.socket(family, socket.SOCK_STREAM) as s:
                s.bind((str(addr), 0))
            return True
        except OSError:
            continue
    return False


def _port_bindable(port: int) -> bool:
    """Whether go2rtc could bind this port now (see const.port_bindable)."""
    from .const import port_bindable

    return port_bindable(port)


class Go2RTCManager:
    """Manages the internal go2rtc subprocess for CuboAI local streaming."""

    def __init__(self, hass: HomeAssistant, entry_id: str | None = None):
        self.hass = hass
        # Which config entry owns this instance. A second entry (a second CuboAI
        # account) runs its OWN go2rtc on its own self-healed ports, so every
        # port publish/read and every process reclaim below is scoped by this id
        # — otherwise the two instances overwrite each other's published ports
        # and kill each other's processes.
        self._entry_id = entry_id
        self.process: asyncio.subprocess.Process | None = None
        self._config_path = os.path.join(os.path.dirname(__file__), "bin", "go2rtc.yaml")
        self._binary_path = os.path.join(os.path.dirname(__file__), "bin", "go2rtc")
        self._streams = {}
        self._cameras = []
        self._options = {}
        self._vaapi_enabled = False
        # Watchdog state. `_started_at` is monotonic (wall clock can step under
        # NTP and would make a long healthy run look instantaneous).
        self._watchdog_task: asyncio.Task | None = None
        self._watchdog_restarts = 0
        self._started_at: float | None = None

    def update_streams(self, cameras: list[dict], options: dict = None):
        """Update the streams list based on configured cameras. The actual resolution happens in start()."""
        self._cameras = cameras
        self._options = options or {}
        self._streams = {}

    async def _fps_passthrough_flag(self) -> str:
        """FPS_MODE_PASSTHROUGH, or VSYNC_PASSTHROUGH for an ffmpeg older than 5.1.

        Asked once per Home Assistant run, and only when a camera transcodes.
        If ffmpeg cannot be asked, the current option is assumed.
        """
        global _FPS_FLAG
        if _FPS_FLAG is None:
            try:
                text = await self.hass.async_add_executor_job(_ffmpeg_version_text)
            except Exception:  # noqa: BLE001 - a version probe must never stop the streams
                text = ""
            _FPS_FLAG = fps_passthrough_flag(text if isinstance(text, str) else "")
            _LOGGER.debug("H.264 transcode frame option: %s", _FPS_FLAG)
        return _FPS_FLAG

    async def _resolve_codecs(self):
        """Resolve video codecs for all cameras asynchronously."""
        self._vaapi_enabled = False
        if h264_encoder(self._options) == "vaapi" and any(
            camera.get("device_id") in (self._options.get("h264_cameras") or []) for camera in self._cameras
        ):
            try:
                self._vaapi_enabled = await self.hass.async_add_executor_job(
                    _probe_vaapi,
                    self._options.get(OPT_VAAPI_DEVICE, ""),
                    h264_resolution(self._options),
                )
            except Exception:
                self._vaapi_enabled = False
            if not self._vaapi_enabled:
                _LOGGER.warning(
                    "VAAPI H.264 preflight failed; using software encoding. Check the render device, "
                    "container permissions, FFmpeg and VAAPI driver."
                )
        script_dir = os.path.join(os.path.dirname(__file__), "tutk")
        video_script = os.path.join(script_dir, "cuboai_stream_video.py")
        debug_logs = bool(self._options.get("enable_debug_logs"))

        for cam in self._cameras:
            dev_id = cam.get("device_id")
            uid = cam.get("uid", "")
            account = cam.get("account", "")
            pwd = cam.get("password", "")
            camera_ip = self._options.get(f"camera_ip_{dev_id}", "") or cam.get("camera_ip", "")

            # We MUST set CUBOAI_MUX_AUDIO=1 so the upstream engine embeds the AAC audio into the MPEG-TS stream
            env_vars = f"env CUBOAI_UID={uid} CUBOAI_ACCOUNT={account} CUBOAI_PASSWORD={pwd} CUBOAI_MUX_AUDIO=1 "
            if camera_ip:
                env_vars += f"CUBOAI_CAMERA_IP={camera_ip} "
            if debug_logs:
                # Stream-engine diagnostics on the producers' stderr, which go2rtc
                # forwards into go2rtc.log at exec:debug (enabled in _generate_config):
                # VERBOSE = a [health] line every 10s (fps/bitrate/loss/recovery/keyframe
                # completeness); LOG_FRAMEINFO = one FICENSUS line per assembled AU
                # (codec_id, kind, keyframe flag, trailer bytes) capped at the first 300
                # AUs — enough to see the whole startup of an unknown camera model
                # (issue #85) without growing the log forever.
                env_vars += (
                    "CUBOAI_VERBOSE=1 CUBOAI_VERBOSE_INTERVAL=10 CUBOAI_LOG_FRAMEINFO=1 CUBOAI_LOG_FRAMEINFO_MAX=300 "
                )

            backchannel_script = os.path.join(script_dir, "cuboai_stream_backchannel.py")

            # Use the exact interpreter HA runs under: a bare "python3" resolves to the
            # system interpreter on venv installs, which lacks av/yt-dlp and fails imports.
            py = sys.executable or "python3"

            # H.265/HEVC cameras (e.g. Cubo 3 / SW05) can't be consumed by HomeKit
            # or HA's stream/HLS path — both are H.264-only, so the passthrough
            # 'video=copy' stream fails with 'demuxing ... timed out' / HomeKit
            # 'No Response' (#85). When the per-camera 'force_h264' option is on,
            # go2rtc transcodes the video to H.264. Default off keeps the
            # efficient passthrough for native-H.264 cameras (Cubo 2 / CB02).
            force_h264 = dev_id in (self._options.get("h264_cameras") or [])
            video_codec = "h264" if force_h264 else "copy"

            # One line that answers "is the H.264 toggle actually applied to
            # THIS camera?" (#85: 'the combined stream is not being converted').
            # INFO with debug logs on so it shows without touching HA's logger
            # config; DEBUG otherwise.
            (_LOGGER.info if debug_logs else _LOGGER.debug)(
                "go2rtc stream plan for %s: video=%s (h264_transcode %s, size %s, option h264_cameras=%s), "
                "audio=opus+aac",
                dev_id,
                video_codec,
                "ON" if force_h264 else "off",
                h264_resolution(self._options),
                self._options.get("h264_cameras") or [],
            )

            # Offer BOTH Opus and AAC audio on every playable stream. The card
            # listens over WebRTC (which negotiates Opus) with an MSE fallback,
            # and MSE — Safari/iOS especially — CANNOT decode Opus; it needs
            # AAC. AAC also keeps HLS/HomeKit consumers working. go2rtc takes
            # multiple audio codecs as REPEATED params (#audio=opus#audio=aac),
            # NOT a comma.
            audio_codecs = "#audio=opus#audio=aac"

            # The speaker stream is isolated so the media_player entity can securely cast TTS or audio files to it
            self._streams[f"cuboai_speaker_{dev_id}"] = [
                f"exec:{env_vars}{py} {backchannel_script}#{{killsignal=SIGTERM}}#backchannel=1#audio=pcma"
            ]

            # INVARIANT (#85): there is EXACTLY ONE live-view stream name per
            # camera, and it is this one. Every consumer — snapshots, HLS,
            # HomeKit, the card's WebRTC and MSE paths, the WebRTC sensor's
            # attributes, NVR URLs — must name cuboai_combined_<dev_id>.
            #
            # NEVER declare a second live-view stream (e.g. a plain
            # "cuboai_<dev_id>") that also runs the video exec. Two stream
            # NAMES mean two concurrent TUTK sessions against one camera as
            # soon as two consumers attach. A Cubo Plus (CB02) tolerates that;
            # a Cubo 3 (SW05) does not — the second session serves no tracks,
            # so HomeKit gets nothing and shows "No Response".
            #
            # And do NOT "share" the producer by pointing one stream's source
            # at another with a cross-stream ffmpeg: reference. That was tried
            # (commit bb4bf13) and reverted (3942771): the reference does
            # resolve and reuse does begin, but the nested ffmpeg defaults to
            # a 5-SECOND RTSP socket timeout while the pure-python engine needs
            # ~10s from cold, so on a cold start it times out and go2rtc
            # reports producer(None) medias=[] tracks=[]. One live stream
            # name remains the rule; the sanctioned self/cross references
            # below additionally carry #timeout=20 (go2rtc's ffmpeg source
            # honors it since 1.9.x) so a cold engine can no longer starve
            # them (#85 round 4: HomeKit DESCRIBE -> 404 when the pre-warm
            # had failed and the nested ffmpeg lost the 5s race).
            #
            # NOTE: #timeout maps to ffmpeg's RTSP `-timeout`, which is the
            # socket I/O (READ) timeout — not merely the dial (read straight
            # off a live go2rtc.log: `-timeout 20000000`). So it also bounds
            # any MID-STREAM silence: if the engine stops writing for 20 s,
            # every nested transcode leg (h264 / stamped / opus) dies with
            # it. The engine's own stall recovery (CUBOAI_STALL_S in
            # cuboai_stream_video.py, issue #105) is sized to finish well
            # inside that window.
            #
            # The three sources below are ordered and must stay ordered:
            #   1. exec: the pure-python engine, native A/V MPEG-TS producer.
            #   2. ffmpeg: a SELF-referencing transcode (same stream name).
            #      This one is safe precisely because it is dialed AFTER the
            #      exec producer within this same stream, so its DESCRIBE
            #      always hits an already-warm producer — the 5s-vs-10s race
            #      above cannot happen. It gives HomeKit/HLS H.264 when
            #      video_codec is h264, and Opus (WebRTC) + AAC (MSE/Safari).
            #   3. exec: the backchannel for two-way audio. go2rtc writes the
            #      incoming WebRTC microphone audio (PCMA) straight to this
            #      process's stdin; the script reads pipe:0 as alaw and sends
            #      it to the camera speaker.
            self._streams[f"cuboai_combined_{dev_id}"] = [
                f"exec:{env_vars}{py} {video_script}#{{killsignal=SIGTERM}}",
                f"ffmpeg:cuboai_combined_{dev_id}#video={video_codec}{audio_codecs}#timeout=20",
                f"exec:{env_vars}{py} {backchannel_script}#{{killsignal=SIGTERM}}#backchannel=1#audio=pcma",
            ]

            # HomeKit/HLS H.264 output for an HEVC camera (issue #85, part 2).
            #
            # The transcode leg inside cuboai_combined_ is NOT enough on its
            # own: that stream also carries the camera's NATIVE video from the
            # exec producer, and a plain RTSP consumer (HA's stream worker,
            # which is what HomeKit rides) takes what is offered first — the
            # HEVC. The reporter's own diagnostics show it exactly:
            #     producer(mpegts)      tracks=[hevc:264pkts, aac:274pkts]
            #     producer(ffmpeg h264) tracks=[]  recv=None      <- never used
            #     consumer(rtsp ...)    tracks=[hevc:264pkts, aac:274pkts]
            # So the toggle was applied, ffmpeg was spawned with libx264, and
            # HomeKit still got HEVC and said "No Response".
            #
            # A consumer that must have H.264 therefore needs a stream whose
            # ONLY video is H.264. This one qualifies — and it does NOT
            # violate the one-engine invariant above, because it declares no
            # exec: its single source is a CROSS-stream reference that reuses
            # the combined stream's existing producer. Two guards keep its
            # cold start honest (#85 round 4 — a fresh HomeKit request hit
            # DESCRIBE -> 404 because this producer had nothing yet):
            #   1. camera.stream_source() pre-warms the combined stream AND
            #      then THIS stream, so by the time the URL is handed out the
            #      transcode has already found an IDR and is emitting H.264.
            #   2. #timeout=20 on the reference (default 5s; a socket READ
            #      timeout, see the note above): even when the pre-warm fails
            #      or expires, the nested ffmpeg now outlasts the engine's
            #      ~10s cold start plus the up-to-one-GOP wait for a decodable
            #      keyframe instead of dying into a 404.
            if force_h264:
                # The COMPATIBILITY stream (that is why it exists): HomeKit-safe
                # H.264 at most 1080p (or 720p, the option), every camera frame
                # once, a keyframe every H264_KEYINT frames — see
                # h264_transcode_args. Full-resolution recording of a 1440p
                # camera should point its NVR at the native combined stream,
                # which stays untouched. Verified on go2rtc 1.9.14 + ffmpeg
                # 8.1.2 (a private go2rtc on a live camera): go2rtc puts these
                # arguments BEFORE its own template on the ffmpeg command line.
                fps_flag = await self._fps_passthrough_flag()
                if self._vaapi_enabled:
                    width, height = vaapi_dimensions(h264_resolution(self._options))
                    self._streams[f"cuboai_h264_{dev_id}"] = [
                        f"ffmpeg:cuboai_combined_{dev_id}#video=h264#audio=aac#timeout=20"
                        f"#width={width}#height={height}#hardware=vaapi#input=cuboai_vaapi#raw={fps_flag}",
                    ]
                else:
                    hk = h264_transcode_args(self._options, fps_flag)
                    self._streams[f"cuboai_h264_{dev_id}"] = [
                        f"ffmpeg:cuboai_combined_{dev_id}#video=h264#audio=aac#timeout=20#raw={hk}",
                    ]

            # Optional per-camera RTSP timestamp burn-in (opt-in). Burns the
            # wall-clock time into the video IMAGE so an NVR's recordings show
            # when each frame was captured. This is the only stream carrying a
            # video FILTER: drawtext cannot ride a 'copy' leg, so it must
            # transcode — hence a DEDICATED stream that only the NVR URL points
            # at (const.nvr_stream_name). The card (WebRTC) and HomeKit keep the
            # passthrough combined stream, so the live view is neither restyled
            # nor forced through a transcode, and only the NVR consumer pays the
            # CPU, only while connected. Safe under the #85 one-engine invariant:
            # this declares no exec — its single source is a cross-reference to
            # the combined stream's existing producer, exactly like cuboai_h264_.
            #
            # Wall-clock is correct because this is the LIVE stream (what an NVR
            # records). The DVR playback stream is deliberately NOT stamped: it
            # replays past footage, so '%{localtime}' (now) would be wrong there.
            #
            # go2rtc's ffmpeg source passes the raw '-vf' filter to the nested
            # ffmpeg via '#raw=' (verified on go2rtc 1.9.14). The drawtext value
            # has no spaces so it stays a single ffmpeg arg; the bundled font is
            # referenced by absolute path (no system font is guaranteed present).
            if dev_id in (self._options.get("rtsp_timestamp_cameras") or []):
                font = os.path.join(os.path.dirname(__file__), "bin", "timestamp-font.ttf")
                drawtext = (
                    f"drawtext=fontfile={font}:text=%{{localtime}}"
                    ":x=w-tw-12:y=h-th-12:fontsize=28:fontcolor=white"
                    ":box=1:boxcolor=black@0.45:boxborderw=8"
                )
                self._streams[f"cuboai_stamped_{dev_id}"] = [
                    f"ffmpeg:cuboai_combined_{dev_id}#video=h264#audio=aac#timeout=20#raw=-vf {drawtext}",
                ]

            # Protect caches the URL at adoption. Keep the alias stable so
            # codec and microphone changes take effect on reconnect.
            if self._options.get(OPT_PROTECT_ENABLED) and dev_id in protect_camera_ids(self._options, self._cameras):
                rtsp_port = getattr(self, "_rtsp_port", None) or int(self._options.get("rtsp_port", 8555))
                userinfo = ""
                if self._options.get("nvr_enabled") and self._options.get("nvr_password"):
                    from urllib.parse import quote

                    userinfo = (
                        f"{quote(self._options.get('nvr_username') or 'cuboai', safe='')}:"
                        f"{quote(self._options['nvr_password'], safe='')}@"
                    )
                target = protect_stream_target(dev_id, self._options)
                # Strip audio at the source for cameras without microphone sharing.
                source = f"rtsp://{userinfo}127.0.0.1:{rtsp_port}/{target}?video"
                gain_db = int(self._options.get(OPT_PROTECT_AUDIO_GAIN, PROTECT_AUDIO_GAIN_DEFAULT))
                share_audio = dev_id in (self._options.get(OPT_PROTECT_AUDIO_CAMERAS) or [])
                if share_audio and not gain_db and target == f"cuboai_h264_{dev_id}":
                    # The transcode already carries AAC in step with its video. A second
                    # FFmpeg leg would only release the video in bursts, and live sound
                    # in Protect on iPhone stopped after a moment.
                    source += "&audio"
                elif share_audio:
                    # Reuse the camera session without putting credentials in FFmpeg arguments.
                    # Zero mux delay prevents bursts of multiple AAC frames per packet.
                    # Late audio can leave up to 10 s of video queued by default.
                    # Limit the interleaved timestamp span to 200 ms (in microseconds).
                    source = (
                        f"ffmpeg:{target}#video=copy#audio=aac#raw=-muxdelay 0 "
                        "-max_interleave_delta 200000 -ar 16000 -ac 1 -b:a 64k"
                    )
                    filters = [f"volume={gain_db}dB"] if gain_db else []
                    if gain_db > 0:
                        # Cap boosted peaks at -3 dBFS without automatic makeup gain.
                        filters.append("alimiter=limit=0.707946:level=0:latency=1")
                    filters.append("arealtime=limit=0.25")
                    source += " -af " + ",".join(filters)
                self._streams[protect_stream_name(dev_id, self._options)] = [f"{source}#timeout=20"]

            # Recorded footage from the camera's own DVR. Declared here rather
            # than added over go2rtc's API, which rejects `exec:` sources (it
            # would be a remote-execution hole). Which moment to play is passed
            # through the state file the play_recording service writes, so this
            # entry never changes. The producer only runs while something is
            # watching, so an idle DVR stream costs nothing.
            playback_script = os.path.join(script_dir, "cuboai_stream_playback.py")
            state_file = self.hass.config.path(f"cuboai_playback_{dev_id}.json")
            # The self-referencing ffmpeg leg matters here exactly like on the
            # live stream: the DVR exec emits H264 + AAC only, and with no Opus
            # on offer the WebRTC negotiation fails — every viewer fell back to
            # MSE, which iOS renders as a BLACK picture (time advancing, no
            # frames). With Opus offered, playback rides the same WebRTC path
            # the live view already uses on every platform. (Safe per the #85
            # invariant: a SELF-reference dials after this stream's own exec,
            # so its DESCRIBE always hits a warm producer.)
            self._streams[f"cuboai_dvr_{dev_id}"] = [
                f"exec:{env_vars}CUBOAI_PLAY_STATE={state_file} {py} {playback_script}#{{killsignal=SIGTERM}}",
                f"ffmpeg:cuboai_dvr_{dev_id}#video=copy{audio_codecs}#timeout=20",
            ]

    @property
    def is_running(self) -> bool:
        """Whether the go2rtc subprocess is alive. Camera entities consult
        this before talking to the API port: when go2rtc failed to start,
        that port may belong to a FOREIGN process, and blindly firing
        frame/stream requests at it can spawn TUTK producers in an orphaned
        instance in an endless loop (issue #84)."""
        return self.process is not None and self.process.returncode is None

    def _live_siblings(self) -> list["Go2RTCManager"]:
        """Every OTHER config entry's running Go2RTCManager.

        With two CuboAI accounts each entry runs its own go2rtc. Their processes
        share our exact binary path and serve cuboai_* streams, so the orphan
        heuristics below would happily classify a sibling as stale and kill it —
        the two entries then fight on every restart. Nothing here is an orphan:
        a manager reachable from hass.data with a live process is owned by an
        active entry.
        """
        siblings: list[Go2RTCManager] = []
        for key, value in (self.hass.data.get(DOMAIN) or {}).items():
            if key == self._entry_id or not isinstance(value, dict):
                continue
            manager = value.get("go2rtc")
            if manager is not None and manager is not self and getattr(manager, "is_running", False):
                siblings.append(manager)
        return siblings

    def _protected_pids(self) -> set[int]:
        """PIDs the stale-process sweep must never touch: ours + live siblings'.

        Computed on the EVENT LOOP and passed into the executor — hass.data must
        not be read from a worker thread.
        """
        pids = set()
        if self.process is not None:
            pids.add(self.process.pid)
        for sibling in self._live_siblings():
            if sibling.process is not None:
                pids.add(sibling.process.pid)
        return pids

    def _own_last_ports(self) -> tuple[int | None, int | None]:
        """The (rtsp, api) ports THIS entry published on its previous start.

        Deliberately NOT effective_ports(): that falls back to the legacy
        domain-global keys, which on a second entry's first start hold the
        SIBLING's live ports — start() would then wait on, and reclaim, a
        healthy other account's go2rtc. Absent means "we have never started".

        Survives an entry reload: the record is kept in the domain-level
        `_ports_by_entry` map, not in the per-entry store that unload pops.
        """
        domain_data = self.hass.data.get(DOMAIN) or {}
        if self._entry_id is None:
            # No entry id (legacy/manual construction): fall back to the global
            # mirror, which is what this manager itself last wrote.
            rtsp = domain_data.get("rtsp_port_effective")
            api = domain_data.get("api_port_effective")
        else:
            own = (domain_data.get("_ports_by_entry") or {}).get(self._entry_id) or {}
            rtsp = own.get("rtsp")
            api = own.get("api")
        return (int(rtsp) if rtsp else None, int(api) if api else None)

    def _port_held_by_live_sibling(self, port: int) -> bool:
        """Whether another entry's RUNNING go2rtc owns this port."""
        return any(
            port in (getattr(s, "_api_port", None), getattr(s, "_rtsp_port", None)) for s in self._live_siblings()
        )

    async def _reclaim_stale_instance(self, api_port: int) -> None:
        """Terminate an orphaned go2rtc from a previous HA run.

        A go2rtc child can outlive a hard-crashed HA process and keep holding
        our ports. Because it still serves the cuboai_* streams from its old
        config, every camera snapshot/stream request respawns TUTK exec
        producers inside the ORPHAN — the endless 'Using native library'
        loop that piles up processes until the host locks up (issue #84).

        A responsive holder is identified by (a) answering the go2rtc API and
        (b) serving cuboai_* streams. A holder that does NOT answer is not
        automatically foreign: a DYING go2rtc (mid-teardown with exec children,
        e.g. across an HA restart while a phone was streaming) holds the port
        with its API already dead — observed live, and treating it as foreign
        meant hopping ports on restart, stranding the WebRTC frontend. Process
        termination matches our EXACT binary path, so sweeping in that case is
        safe: a genuinely foreign holder never matches and is left alone (the
        port fallback in _resolve_ports covers it).
        """
        # Cheap in-memory checks first — both mean "nothing to reclaim", and
        # neither needs the HTTP probe below.
        if await self.hass.async_add_executor_job(_port_bindable, api_port):
            return  # port is free — nothing is squatting on it
        if self._port_held_by_live_sibling(api_port):
            # Another ENTRY's go2rtc is alive on this port. It answers the API
            # with cuboai_* streams, so every heuristic below would call it an
            # orphan and kill it. Leave it: _resolve_ports hops us to a free API
            # port instead, which is exactly what a second account should do.
            _LOGGER.debug("API port %s belongs to another CuboAI entry's go2rtc — not reclaiming", api_port)
            return

        import aiohttp
        from homeassistant.helpers.aiohttp_client import async_get_clientsession

        streams = None
        try:
            session = async_get_clientsession(self.hass)
            async with session.get(
                f"http://127.0.0.1:{api_port}/api/streams",
                timeout=aiohttp.ClientTimeout(total=3),
            ) as resp:
                if resp.status == 200:
                    streams = await resp.json(content_type=None)
        except Exception:
            streams = None  # unresponsive: free port, foreign process, or OUR dying instance
        if isinstance(streams, dict) and not any(str(s).startswith("cuboai_") for s in streams):
            return  # answers the API but with foreign streams — leave it alone

        killed = await self.hass.async_add_executor_job(self._terminate_stale_processes, self._protected_pids())
        if killed:
            _LOGGER.warning(
                "Terminated %d orphaned CuboAI go2rtc process(es) from a previous "
                "Home Assistant run that were still holding port %s.",
                killed,
                api_port,
            )

    async def _wait_for_port_free(self, port: int, timeout: float = 5.0) -> bool:
        """Wait (up to timeout) for a TCP port to become bindable.

        Returns True as soon as it is free (instantly if already free), False
        if still held after the timeout — in which case _resolve_ports falls
        back to another port (a genuinely foreign holder).
        """
        import asyncio

        steps = max(1, int(timeout / 0.25))
        for _ in range(steps):
            if await self.hass.async_add_executor_job(_port_bindable, port):
                return True
            await asyncio.sleep(0.25)
        return await self.hass.async_add_executor_job(_port_bindable, port)

    def _terminate_stale_processes(self, protected_pids: set[int] | None = None) -> int:
        """SIGTERM (then SIGKILL) every process running our go2rtc binary.

        Runs in an executor. Linux /proc only — on other platforms there is
        nothing to reclaim because HAOS/container is the deployment target.

        `protected_pids` (from _protected_pids(), computed on the event loop)
        are spared: our own child plus every OTHER entry's live go2rtc. Matching
        on the binary path alone would sweep up a second account's healthy
        instance, since it runs the very same binary.
        """
        import signal
        import time

        protected = set(protected_pids or ())
        if self.process is not None:
            protected.add(self.process.pid)

        def _pids() -> list[int]:
            pids = []
            try:
                entries = os.listdir("/proc")
            except OSError:
                return pids
            for name in entries:
                if not name.isdigit():
                    continue
                pid = int(name)
                if pid in protected:
                    continue
                try:
                    with open(f"/proc/{pid}/cmdline", "rb") as f:
                        argv0 = f.read().split(b"\0", 1)[0].decode(errors="replace")
                except OSError:
                    continue
                if argv0 == self._binary_path:
                    pids.append(pid)
            return pids

        stale = _pids()
        for pid in stale:
            try:
                os.kill(pid, signal.SIGTERM)
            except OSError:
                pass
        if stale:
            time.sleep(1.0)
            for pid in _pids():  # anything that ignored SIGTERM
                try:
                    os.kill(pid, signal.SIGKILL)
                except OSError:
                    pass
        return len(stale)

    async def _resolve_ports(self):
        """Resolve the ports go2rtc will ACTUALLY be able to bind.

        On Home Assistant OS the built-in go2rtc already occupies TCP 8555
        (its WebRTC listener), so our RTSP listener silently failed to bind
        while the API kept answering — every RTSP consumer then got
        'connection reset by peer' (issue #80). The API port needs the same
        treatment: with :1985 taken, go2rtc's whole streaming API is dead and
        the frame/WebRTC requests land on a stranger's socket (issue #84).
        Verify the configured ports are free BEFORE starting and self-heal to
        nearby free ones, then publish the effective ports so the
        camera/sensor attributes (and therefore the card) all point at the
        right place.
        """
        from .utils import find_available_port

        desired_rtsp = int(self._options.get("rtsp_port", 8555))
        desired_webrtc = 8556
        desired_api = DESIRED_API_PORT

        pinned_rtsp = desired_rtsp != 8555  # user set a non-default port (NVR)

        def _resolve():
            rtsp = desired_rtsp
            if not _port_bindable(rtsp):
                # start() has already reclaimed our own instance and waited (up
                # to 30s) for a PINNED port to release, so if it is still
                # unbindable here the holder is genuinely FOREIGN. Hop anyway as
                # a last resort (an unbound RTSP listener fails silently — issue
                # #80), but say so loudly: for a pinned port this is the only
                # case that changes the NVR's URL, and it means a real conflict.
                if pinned_rtsp:
                    _LOGGER.error(
                        "Configured RTSP port %s is held by another process and could not be "
                        "reclaimed; falling back to a free port — your NVR/recorder URL will "
                        "change. Choose an rtsp_port nothing else uses to keep it stable.",
                        desired_rtsp,
                    )
                rtsp = find_available_port(start_port=desired_rtsp + 1)
            webrtc = desired_webrtc
            if webrtc == rtsp or not _port_bindable(webrtc):
                webrtc = find_available_port(start_port=desired_webrtc + 2)
            api = desired_api
            if not _port_bindable(api):
                api = find_available_port(start_port=desired_api + 1, max_port=desired_api + 100)
            return rtsp, webrtc, api

        rtsp_port, webrtc_port, api_port = await self.hass.async_add_executor_job(_resolve)

        if rtsp_port != desired_rtsp:
            _LOGGER.warning(
                "RTSP port %s is already in use (typically Home Assistant's built-in "
                "go2rtc WebRTC listener) — using port %s instead. The camera and card "
                "follow automatically via the rtsp_port attribute.",
                desired_rtsp,
                rtsp_port,
            )
        if api_port != desired_api:
            _LOGGER.warning(
                "go2rtc API port %s is already in use by another process — using "
                "port %s instead. The camera, sensors and card follow automatically.",
                desired_api,
                api_port,
            )

        self._rtsp_port = rtsp_port
        self._webrtc_port = webrtc_port
        self._api_port = api_port
        # Single source of truth for every port consumer (camera
        # stream_source/snapshots, entity attributes, and through them the card).
        # Recorded PER ENTRY — with two entries the domain-global keys were
        # last-writer-wins, so entry A's consumers followed entry B's go2rtc.
        #
        # It lives in a DOMAIN-level `_ports_by_entry` map rather than in the
        # entry's own hass.data[DOMAIN][entry_id] store, because
        # async_unload_entry POPS that store: on a reload the record would be
        # gone, _own_last_ports() would return (None, None), and start() would
        # skip waiting for our own previous RTSP port to release — letting a
        # self-healed port hop again on every reload (issue #80/#84).
        #
        # The global keys stay as a legacy mirror for any reader that has no
        # entry id to hand; effective_ports() prefers the per-entry value.
        domain_data = self.hass.data.setdefault(DOMAIN, {})
        if self._entry_id is not None:
            domain_data.setdefault("_ports_by_entry", {})[self._entry_id] = {
                "rtsp": rtsp_port,
                "api": api_port,
            }
        domain_data["rtsp_port_effective"] = rtsp_port
        domain_data["api_port_effective"] = api_port
        await self._sync_webrtc_integration_url(api_port)
        return rtsp_port, webrtc_port

    def _ha_own_hosts(self) -> set[str]:
        """Host names in Home Assistant's internal and external URL settings.

        Covers what `_is_this_host` cannot see from inside a container on
        bridge networking, where the host's LAN IP is not bindable and its
        name may not resolve. `hass.config.api.local_ip` would add nothing:
        HA reads it from a socket in its own network namespace (the
        container's 172.x address), which the bind check already recognises.
        """
        from urllib.parse import urlparse

        hosts: set[str] = set()
        config = getattr(self.hass, "config", None)
        for value in (getattr(config, "internal_url", None), getattr(config, "external_url", None)):
            if isinstance(value, str) and value:
                try:
                    name = urlparse(value).hostname
                except ValueError:
                    name = None
                if name:
                    hosts.add(name.lower())
        return hosts

    async def _sync_webrtc_integration_url(self, api_port: int) -> None:
        """Follow our API port in the WebRTC Camera integration's stored URL.

        AlexxIT's WebRTC Camera integration can be pointed at this go2rtc by
        URL, and that URL is a FIXED string in its config entry. Our own
        consumers read `api_port_effective` and follow a self-heal
        automatically — that integration cannot, so a hop leaves the card
        showing 'Cannot connect to host <ip>:1985' while every other camera
        surface in Home Assistant keeps working (verified live: the hop broke
        only the card).

        Only a URL that clearly points at US is touched: the port must be in
        the range this manager hands out. A URL on any other port belongs to a
        different go2rtc and is left alone.
        """
        try:
            from urllib.parse import urlparse, urlunparse

            entries = self.hass.config_entries.async_entries("webrtc")
        except Exception:
            return  # integration not installed — nothing to keep in sync

        for entry in entries:
            url = (entry.data or {}).get("url")
            if not url:
                continue  # using its own embedded go2rtc, not ours
            try:
                parsed = urlparse(url)
                port = parsed.port
            except Exception:
                continue
            if port is None or not (DESIRED_API_PORT <= port <= DESIRED_API_PORT + 100):
                continue  # not a port we manage: someone else's server
            # Our API listens on loopback only, so a URL naming this host by
            # its LAN address or name (http://192.168.x.x:1985) can no longer
            # connect, even from Home Assistant itself. WebRTC Camera runs in
            # this same process, so loopback reaches us. A URL naming another
            # machine keeps its host: that is not us.
            host = parsed.hostname or ""
            if host.lower() in self._ha_own_hosts() or await _is_this_host(host):
                host = "127.0.0.1"
            elif host:
                # In a container on bridge networking the host's LAN IP is not
                # bindable and `homeassistant.local` may not resolve, so a URL
                # for this host can look like another machine. Say so rather
                # than leave the card failing silently.
                _LOGGER.warning(
                    "WebRTC Camera integration points at %s. If that is this Home "
                    "Assistant, change its URL to http://127.0.0.1:%s: the CuboAI "
                    "go2rtc API listens on 127.0.0.1 only.",
                    url,
                    api_port,
                )
            if port == api_port and host == parsed.hostname:
                continue  # already correct
            new_netloc = f"[{host}]:{api_port}" if ":" in host else f"{host}:{api_port}"
            if parsed.username:
                cred = parsed.username + (f":{parsed.password}" if parsed.password else "")
                new_netloc = f"{cred}@{new_netloc}"
            new_url = urlunparse(parsed._replace(netloc=new_netloc))
            _LOGGER.warning(
                "WebRTC Camera integration points at %s, but our go2rtc API is on "
                "127.0.0.1 port %s — updating it to %s so the card keeps working.",
                url,
                api_port,
                new_url,
            )
            self.hass.config_entries.async_update_entry(entry, data={**entry.data, "url": new_url})
            self.hass.async_create_task(self.hass.config_entries.async_reload(entry.entry_id))

    async def _generate_config(self):
        """Generate the go2rtc.yaml file."""
        rtsp_port = getattr(self, "_rtsp_port", None) or self._options.get("rtsp_port", 8555)
        webrtc_port = getattr(self, "_webrtc_port", 8556)
        api_port = getattr(self, "_api_port", DESIRED_API_PORT)
        config = {
            "api": {
                # Loopback only. go2rtc's API has no authentication: on all
                # interfaces anyone on the LAN could read this config (camera
                # TUTK credentials, the NVR password), pull snapshots and
                # live A/V, and use the talk-back stream. Every consumer is
                # in-process and already uses 127.0.0.1 (camera entities, the
                # ONVIF/Protect bridge, the published go2rtc_server attribute).
                # The card's player, AlexxIT's WebRTC Camera, runs inside HA too;
                # a stored URL naming this host by LAN IP is moved to 127.0.0.1
                # by _sync_webrtc_integration_url (what broke the first attempt).
                # Alternate port avoids conflict with the HA go2rtc add-on.
                "listen": f"127.0.0.1:{api_port}",
            },
            "rtsp": {
                "listen": f":{rtsp_port}",
            },
            "webrtc": {
                "listen": f":{webrtc_port}",
            },
        }

        if self._options.get("enable_debug_logs"):
            # exec:debug is the load-bearing one — go2rtc logs each stderr line of an
            # exec producer at debug level on the exec module, so the Python stream
            # engine's diagnostics ([mpegts] codec line, [clean_gop] desync/resync,
            # [health] metrics, FICENSUS, connection errors) all land in go2rtc.log.
            # rtsp/streams at debug show consumer negotiation, producer start/stop and
            # probe results. NOTE: exec:debug also logs the producer command lines,
            # which contain the camera's TUTK credentials (same as this yaml file) —
            # users must redact go2rtc.log before sharing, see the issue template.
            config["log"] = {
                "level": "info",
                "exec": "debug",
                "rtsp": "debug",
                "streams": "debug",
                # ffmpeg:debug logs the full ffmpeg command go2rtc spawns for the
                # transcode producer — decisive for #85-type reports: it shows
                # whether the H.264 transcode (libx264) is actually in the
                # pipeline or the stream is a plain copy.
                "ffmpeg": "debug",
            }

        # NVR mode: protect the RTSP listener with credentials so external
        # recorders (HiLook/Hikvision, Synology, Frigate, ...) can consume the
        # stream securely. go2rtc applies the credentials to internal
        # consumers (its ffmpeg re-encoders) automatically.
        if self._options.get("nvr_enabled") and self._options.get("nvr_password"):
            config["rtsp"]["username"] = self._options.get("nvr_username") or "cuboai"
            config["rtsp"]["password"] = self._options["nvr_password"]
            from .const import protect_nvr_credentials_differ

            if protect_nvr_credentials_differ(self._options):
                _LOGGER.warning(
                    "The NVR stream username and password differ from the UniFi Protect ones. "
                    "Protect signs in to the stream with its own, so it is refused and its picture "
                    "freezes. Set both to the same username and password in Configure, or clear "
                    "the NVR stream password."
                )
        # This file is fully REGENERATED here, not merged into: `config` is built
        # from scratch above and `_write` truncates. That is what makes a stale
        # cuboai_* entry impossible — a stream we no longer generate simply is not
        # written again. (An earlier comment here described a merge, and a loop
        # tried to prune stale entries from `config["streams"]`; since that key was
        # always empty at that point, the loop could never run. Removed rather than
        # made real: the file lives inside the integration directory and is ours to
        # own, and re-reading it would risk resurrecting exactly the stale entries
        # the loop was meant to remove.)
        if getattr(self, "_vaapi_enabled", False):
            device = self._options.get(OPT_VAAPI_DEVICE, "")
            config["ffmpeg"] = {
                "cuboai_vaapi": (
                    f"-vaapi_device {device} -fflags nobuffer -flags low_delay -timeout {{timeout}} "
                    "-user_agent go2rtc/ffmpeg -rtsp_flags prefer_tcp -i {input}"
                ),
                "h264/vaapi": VAAPI_H264_ARGS,
            }
        config["streams"] = dict(self._streams)
        _LOGGER.info("go2rtc config written with streams: %s", sorted(self._streams))

        def _write():
            os.makedirs(os.path.dirname(self._config_path), exist_ok=True)
            with open(self._config_path, "w") as f:
                yaml.dump(config, f)

        await self.hass.async_add_executor_job(_write)

    async def start(self):
        """Start the go2rtc subprocess."""

        def _binary_ready() -> bool:
            if not os.path.exists(self._binary_path):
                return False
            # Ensure binary is executable
            try:
                os.chmod(self._binary_path, 0o755)
            except Exception:
                pass
            return True

        if not await self.hass.async_add_executor_job(_binary_ready):
            _LOGGER.error("go2rtc binary not found at %s. Stream cannot start.", self._binary_path)
            return

        # Stop any previous instance FIRST so the port probe below doesn't
        # mistake our own listeners for a conflict and hop ports on reload.
        if self.process:
            await self.stop()

        # Reclaim ports from an orphaned go2rtc of a previous HA run before
        # probing, so we bind our usual ports instead of hopping (issue #84).
        # The desired port is not the only place an orphan can sit: a previous
        # run may itself have SELF-HEALED to another port (api_port_effective),
        # and an orphan there would otherwise never be reclaimed — it would
        # keep its TUTK sessions against the camera forever while we happily
        # bind the desired port.
        await self._reclaim_stale_instance(DESIRED_API_PORT)
        # OUR entry's last effective port, not the domain-global one: with two
        # entries the global value may be the sibling's live port, and
        # reclaiming that would tear down a healthy second account.
        previous_rtsp, last_effective = self._own_last_ports()
        if last_effective and last_effective != DESIRED_API_PORT:
            await self._reclaim_stale_instance(last_effective)

        # A just-terminated go2rtc (orphan kill, or our own stop() on reload)
        # needs a moment for the OS to RELEASE the port — probing immediately
        # sees it still bound and hops (e.g. 1985→1986), which strands the
        # WebRTC frontend and HomeKit on the old port ("Cannot connect to
        # …:1985" — their go2rtc URL is fixed config that knows nothing of the
        # hop). 15s, not the 5s default: with live consumers attached (a phone
        # streaming), the dying instance holds the port well past 5s — observed
        # live on a reload. Returns instantly when the port is already free, so
        # the longer ceiling costs nothing on a clean start.
        await self._wait_for_port_free(DESIRED_API_PORT, timeout=15.0)

        # The SAME race applies to the RTSP port, and it hurts more: an NVR
        # stores the port in its channel config, so a hop is permanent and
        # silent — the recorder simply reports the host unreachable forever
        # (observed live: a restart moved RTSP 8557 -> 8558 and stayed there,
        # while the integration's own sensors correctly followed the new port
        # and only the external recorder was stranded).
        #
        # Wait only for the port our OWN previous instance was using. Waiting
        # on the desired port unconditionally would burn the full timeout on
        # every start for the common case where 8555 belongs to Home
        # Assistant's built-in go2rtc and is never coming free.
        # Read from _own_last_ports() above — the domain-global key can belong to
        # another entry, and waiting on a live sibling's port would burn the
        # timeout every start.
        if previous_rtsp:
            await self._wait_for_port_free(int(previous_rtsp), timeout=15.0)

        # A user who PINNED a non-default rtsp_port (the NVR case: the recorder
        # stores the port, so a hop silently breaks recording until the URL is
        # re-copied) must get that EXACT port back on every start. The reclaim
        # above already SIGTERM/KILLed our own orphan by binary path, which
        # frees whatever RTSP port it held; wait for the pinned port itself to
        # release before _resolve_ports probes it, so it binds the pinned port
        # instead of hopping to desired+1 and staying there. 30s (not 15s): a
        # dying instance with a live consumer holds the listener longer, and the
        # wait returns instantly once free so a clean start pays nothing. Skipped
        # for the 8555 default — that belongs to HA's own go2rtc and never frees,
        # so waiting on it would burn the timeout every start (issue #80/#84).
        desired_rtsp = int(self._options.get("rtsp_port", 8555))
        if desired_rtsp != 8555:
            # The reclaim above keys on the API port, so it MISSES one of our own
            # orphans that is holding only the RTSP port (its API port already
            # free or reclaimed). That orphan holds the pinned port for its whole
            # life, not a transient teardown, so the wait alone can't recover it
            # and _resolve_ports would hop to desired+1 and stay there. If the
            # pinned port is busy, kill our own binary directly (matches only our
            # exact path — a FOREIGN holder is left for the loud fallback in
            # _resolve_ports), then wait for the release.
            # ...unless a live sibling entry legitimately owns it (two entries
            # pinned to the same port is user error — _resolve_ports says so
            # loudly — but it must never become "kill the other account").
            if not await self.hass.async_add_executor_job(
                _port_bindable, desired_rtsp
            ) and not self._port_held_by_live_sibling(desired_rtsp):
                await self.hass.async_add_executor_job(self._terminate_stale_processes, self._protected_pids())
            await self._wait_for_port_free(desired_rtsp, timeout=30.0)

        await self._resolve_ports()
        await self._resolve_codecs()
        await self._generate_config()

        log_file_path = os.path.join(os.path.dirname(self._config_path), "go2rtc.log")
        _LOGGER.info("Starting internal go2rtc streaming server (log: %s)...", log_file_path)
        try:
            debug_logs = self._options.get("enable_debug_logs", False)
            if debug_logs:

                def _open_log():
                    # A rename is right HERE and only here: no process holds the
                    # old inode yet, so this rotation is lossless. While go2rtc
                    # runs, _rotate_oversized_log has to copy-and-truncate instead.
                    if os.path.exists(log_file_path) and os.path.getsize(log_file_path) > LOG_MAX_BYTES:
                        backup_path = f"{log_file_path}.1"
                        if os.path.exists(backup_path):
                            os.remove(backup_path)
                        os.rename(log_file_path, backup_path)
                    return open(log_file_path, "a")

                log_file = await self.hass.async_add_executor_job(_open_log)
                # go2rtc's output goes through a pipe, not straight into the file:
                # at exec:debug it logs every engine command line, credentials
                # included, and go2rtc.log is what users attach to issues.
                read_fd, out = os.pipe()
            else:
                log_file = None
                out = asyncio.subprocess.DEVNULL

            self.process = await asyncio.create_subprocess_exec(
                self._binary_path, "-config", self._config_path, stdout=out, stderr=out
            )
            if log_file is not None:
                # The child holds its own copy of the write end; close ours so the
                # pump sees EOF when go2rtc exits.
                os.close(out)
                threading.Thread(
                    target=_pump_log, args=(read_fd, log_file), name="cuboai-go2rtc-log", daemon=True
                ).start()
            _LOGGER.info(f"go2rtc started with PID {self.process.pid}")

            # Health check — wait a moment then verify process is still alive
            await asyncio.sleep(1)
            if self.process.returncode is not None:
                _LOGGER.error(
                    "go2rtc exited immediately with code %s — check %s", self.process.returncode, log_file_path
                )
                self.process = None
        except Exception as e:
            _LOGGER.error(f"Failed to start go2rtc: {e}")

        # Arm the watchdog only for a process that actually survived the health
        # check above. Doing this AFTER the try/except means a start that threw
        # leaves no watchdog running against a process that never existed.
        if self.process is not None:
            self._started_at = time.monotonic()
            self._start_watchdog()

    # ── watchdog ──────────────────────────────────────────────────────────────

    def _start_watchdog(self) -> None:
        """(Re)arm the supervisor task for the current process.

        A BACKGROUND task, never hass.async_create_task: HA's bootstrap waits for
        every tracked task before it reports startup done, and this loop never
        finishes. Tracked, it held every restart until the bootstrap wrap-up
        timeout gave up on it ("Setup timed out for bootstrap waiting on
        _watchdog()", ~5 minutes; seen live 2026-10-03).
        """
        self._cancel_watchdog()
        self._watchdog_task = self.hass.async_create_background_task(
            self._watchdog(), f"cuboai go2rtc watchdog {self._entry_id}"
        )

    def _cancel_watchdog(self) -> None:
        """Disarm the supervisor.

        Skips cancelling the task we are RUNNING IN. The watchdog restarts
        go2rtc by calling start(), which calls stop() — so without this guard a
        restart would cancel the very task performing it, half way through, and
        leave go2rtc down for good. The task retires by itself right after
        start() has armed a fresh one.
        """
        task, self._watchdog_task = self._watchdog_task, None
        if task is not None and task is not asyncio.current_task() and not task.done():
            task.cancel()

    def _log_file_path(self) -> str:
        """Where go2rtc's stdout/stderr is written when debug logs are on."""
        return os.path.join(os.path.dirname(self._config_path), "go2rtc.log")

    def _rotate_oversized_log(self) -> int:
        """Roll go2rtc.log into go2rtc.log.1 if it has grown past the cap.

        Blocking — call from the executor. Returns the size rolled, or 0.

        COPY-then-TRUNCATE, never rename. go2rtc holds an inherited O_APPEND file
        descriptor on this inode for its whole life: a rename leaves it writing
        happily into the renamed backup, so the "rotation" would reclaim nothing
        and the next start would rotate an already-rotated file. Truncating the
        very inode it is holding does work, because O_APPEND recomputes the write
        offset from the file size on every write — the next line lands at byte 0
        rather than leaving a multi-megabyte hole.

        The lines written between the copy and the truncate are lost. That is an
        acceptable price for a debug log that would otherwise fill the disk, and
        it is why this only runs at the cap rather than continuously.
        """
        path = self._log_file_path()
        try:
            size = os.path.getsize(path)
        except OSError:
            return 0
        if size <= LOG_MAX_BYTES:
            return 0
        try:
            shutil.copyfile(path, f"{path}.1")
            os.truncate(path, 0)
        except OSError:
            _LOGGER.debug("Could not rotate %s", path, exc_info=True)
            return 0
        return size

    async def _maybe_rotate_log(self) -> None:
        """Enforce the log cap, without ever putting supervision at risk."""
        if not self._options.get("enable_debug_logs", False):
            return
        try:
            rolled = await self.hass.async_add_executor_job(self._rotate_oversized_log)
        except Exception:  # noqa: BLE001 - housekeeping must never kill the watchdog
            _LOGGER.debug("go2rtc log rotation check failed", exc_info=True)
            return
        if rolled:
            _LOGGER.info("go2rtc.log reached %.1f MB — rolled into go2rtc.log.1", rolled / (1024 * 1024))

    def _notify(self, title: str, message: str, suffix: str) -> None:
        """Raise a Home Assistant notification about the streaming engine.

        Best-effort and never fatal: a supervisor that cannot file a notice must
        still do its actual job, which is getting the camera back.
        """
        if not self._options.get(OPT_NOTIFY_ON_RESTART, NOTIFY_ON_RESTART_DEFAULT):
            return
        try:
            # Imported here, not at module scope: the test harness stubs
            # `homeassistant` as a plain module, so a top-level submodule import
            # breaks collection for every test that touches this package.
            from homeassistant.components import persistent_notification

            persistent_notification.async_create(
                self.hass,
                f"{message}\n\nYou can turn these notifications off in "
                "Settings → Devices & Services → CuboAI → Configure.",
                title=title,
                # Per entry and per kind, so a camera that restarts repeatedly
                # replaces its own notice instead of burying the dashboard.
                notification_id=f"cuboai_engine_{suffix}_{self._entry_id or 'default'}",
            )
        except Exception:  # noqa: BLE001 - never let a notice break recovery
            _LOGGER.debug("Could not create the go2rtc notification", exc_info=True)

    def _watchdog_should_restart(self, uptime: float) -> bool:
        """Whether a go2rtc that just exited after `uptime` seconds is worth
        respawning, updating the consecutive-failure budget as a side effect."""
        # A run that lasted a while was healthy; whatever killed it is worth
        # recovering from, and the failure budget starts over.
        if uptime >= WATCHDOG_MIN_HEALTHY_S:
            self._watchdog_restarts = 0
            return True
        self._watchdog_restarts += 1
        if self._watchdog_restarts >= WATCHDOG_MAX_RESTARTS:
            _LOGGER.error(
                "go2rtc died after only %.0fs, %s times in a row — not restarting it again. "
                "Reload the CuboAI integration once the cause is fixed; see %s",
                uptime,
                self._watchdog_restarts,
                os.path.join(os.path.dirname(self._config_path), "go2rtc.log"),
            )
            self._notify(
                "CuboAI streaming engine keeps crashing",
                f"The streaming engine died within {uptime:.0f} seconds of starting, "
                f"{self._watchdog_restarts} times in a row, so CuboAI has stopped restarting it. "
                "Your cameras will stay unavailable until this is fixed. "
                "Check go2rtc.log in config/custom_components/cuboai/bin/, then reload the "
                "CuboAI integration.",
                "gaveup",
            )
            return False
        return True

    async def _watchdog(self) -> None:
        """Restart go2rtc if it exits on its own.

        Runs until cancelled by stop(), or until it hands over to the fresh task
        that start() arms. Never raises into the event loop: an unexpected error
        here must not take the integration down with it.
        """
        try:
            while True:
                await asyncio.sleep(WATCHDOG_INTERVAL)
                if self.process is None:
                    # stop() ran without cancelling us (or start() failed).
                    # Nothing to supervise.
                    return
                if self.process.returncode is None:
                    # Alive: the only other standing job is keeping the debug log
                    # from eating the disk.
                    await self._maybe_rotate_log()
                    continue
                code = self.process.returncode
                # No start stamp should be impossible here (start() sets it
                # before arming us). Treat it as a healthy run anyway: the
                # fail-safe direction is to bring the camera back.
                uptime = time.monotonic() - self._started_at if self._started_at else WATCHDOG_MIN_HEALTHY_S
                if not self._watchdog_should_restart(uptime):
                    return
                _LOGGER.warning("go2rtc exited on its own with code %s after %.0fs — restarting it", code, uptime)
                # start() arms a replacement watchdog; this one retires.
                await self.start()
                # Notified AFTER the restart so the message can state the
                # outcome rather than an intention — and so a restart that
                # itself fails is not announced as a recovery.
                if self.is_running:
                    self._notify(
                        "CuboAI streaming engine restarted",
                        f"The streaming engine stopped unexpectedly (exit code {code}) after "
                        f"{_humanize_uptime(uptime)} and CuboAI restarted it automatically. "
                        "Your cameras were unavailable for a few seconds. No action is needed — "
                        "this notice exists so a repeating crash does not go unnoticed.",
                        "restarted",
                    )
                return
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 - a supervisor must not die silently
            _LOGGER.exception("go2rtc watchdog stopped unexpectedly; go2rtc is no longer supervised")

    async def stop(self):
        """Stop the go2rtc subprocess."""
        # Disarm first: a watchdog that ticks between terminate() and the
        # process reference being cleared would see a dead process and respawn
        # the instance we are deliberately shutting down.
        self._cancel_watchdog()
        if self.process:
            _LOGGER.info("Stopping internal go2rtc streaming server...")
            try:
                self.process.terminate()
                await asyncio.wait_for(self.process.wait(), timeout=5.0)
            except TimeoutError:
                self.process.kill()
            except ProcessLookupError:
                pass
            finally:
                self.process = None
                self._started_at = None
                _LOGGER.info("go2rtc stopped.")

    # ── DVR playback ──────────────────────────────────────────────────────
    #
    # Recorded footage is served the same way as live: a go2rtc `exec:` producer
    # writing MPEG-TS. The difference is that a playback stream is transient —
    # it exists for one rewind request — so it is published through go2rtc's
    # REST API at request time instead of living in go2rtc.yaml.

    def playback_stream_name(self, device_id: str) -> str:
        """The go2rtc stream name a camera's recorded playback is served on."""
        return f"cuboai_dvr_{device_id}"

    def playback_rtsp_url(self, device_id: str) -> str:
        """Where Home Assistant should play the recorded stream from.

        Uses the port go2rtc actually bound, not the configured one: it
        self-heals to a free port when the configured one is taken (HA's own
        go2rtc often holds 8555), and pointing at the configured port then
        reaches nothing — no producer is ever spawned and no frames arrive.
        This is the same resolution the live camera entity uses.
        """
        # Our OWN bound port first: with two entries the domain-global key can
        # be the sibling's, which would send this entry's playback to the other
        # account's go2rtc, where the stream does not exist.
        rtsp_port = (
            getattr(self, "_rtsp_port", None) or self._own_last_ports()[0] or self._options.get("rtsp_port", 8555)
        )
        return f"rtsp://127.0.0.1:{rtsp_port}/{self.playback_stream_name(device_id)}"

    async def async_start_playback(self, cam: dict, start_epoch: int, seconds: int) -> str:
        """Request playback of `start_epoch` (UTC) for `cam`; returns its URL.

        Writes the moment to the camera's state file, which the already-declared
        DVR producer reads when a viewer connects.

        Note that nothing is stopped here. An earlier version of this docstring
        claimed a previous producer was stopped first, but the body deliberately
        does not do that — see the comment below on why go2rtc's DELETE is the
        wrong tool. A producer left over from an earlier request keeps serving
        that older moment until it ends; the next producer to start reads the
        file written here.
        """
        import json

        dev_id = cam.get("device_id")
        state_path = self.hass.config.path(f"cuboai_playback_{dev_id}.json")
        payload = {"start_epoch": int(start_epoch), "seconds": int(seconds)}

        def _write() -> None:
            with open(state_path, "w", encoding="utf-8") as handle:
                json.dump(payload, handle)

        await self.hass.async_add_executor_job(_write)
        # Deliberately NOT deleting the stream here. go2rtc's DELETE removes the
        # stream itself — not just its producer — and this one is declared in
        # the config, so deleting it made every later request 404 until go2rtc
        # restarted. go2rtc already starts a fresh producer, which reads the
        # file just written, when the next viewer connects.
        _LOGGER.info("Playback requested for %s from %s (%ss)", dev_id, start_epoch, seconds)
        return self.playback_rtsp_url(dev_id)

    async def async_stop_playback(self, device_id: str) -> None:
        """Clear a camera's playback request.

        Note this does NOT call go2rtc's DELETE: that removes the declared
        stream rather than just its producer, and it would then 404 until
        go2rtc restarted. Removing the state file is enough — the producer
        stops at end of footage, and without a request it refuses to start.
        """
        state_path = self.hass.config.path(f"cuboai_playback_{device_id}.json")

        def _remove() -> None:
            try:
                os.remove(state_path)
            except FileNotFoundError:
                pass

        await self.hass.async_add_executor_job(_remove)


def _pump_log(read_fd: int, log_file) -> None:
    """go2rtc's output into go2rtc.log, a line at a time, with secrets removed.

    Runs in its own thread and ends when go2rtc exits (EOF on the pipe). Camera
    ids stay whole (redact.secrets): diagnostics read this file by camera id.
    It keeps reading even if a write fails, so go2rtc can never block on a full
    pipe.
    """
    with os.fdopen(read_fd, "rb") as source, log_file:
        for raw in iter(source.readline, b""):
            try:
                log_file.write(redact.secrets(raw.decode("utf-8", "replace")))
                log_file.flush()
            except Exception:  # noqa: BLE001 - never stop draining the pipe
                pass
