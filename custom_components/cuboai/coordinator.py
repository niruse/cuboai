import asyncio
import logging
import time
from datetime import timedelta

import aiofiles.os
import aiohttp
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api.async_api import (
    download_image,
    get_camera_profiles_raw,
    get_camera_state,
    get_n_alerts_paged,
    get_subscription_info,
)
from .auth import async_refresh_entry_tokens
from .const import DEFAULT_UPDATE_INTERVAL, DOMAIN
from .utils import log_to_file

_LOGGER = logging.getLogger(__name__)


#: Fields of HistorySensors worth surfacing, and the unit each carries.
_HISTORY_FIELDS = (
    "baby_present",
    "noise",
    "motion",
    "wellbeing",
    "baby_event",
    "privacy",
    "temperature_c",
    "humidity_pct",
)


def _history_payload(hist) -> dict:
    """Flatten a HistorySensors into plain data the entities can read.

    Every field keeps its own `age_s`, `stale` and `available` alongside the
    value. That is deliberate: this is a baby monitor, and a 40-minute-old
    "baby present" rendered as if it were live is the exact failure this API is
    built to prevent — so the age travels with the value rather than being
    dropped here.
    """
    out: dict = {"stale": bool(getattr(hist, "stale", False))}
    fetched = getattr(hist, "fetched_at", None)
    out["fetched_at"] = fetched.isoformat() if fetched else None
    for name in _HISTORY_FIELDS:
        reading = getattr(hist, name, None)
        if reading is None:
            continue
        out[name] = {
            "value": reading.value,
            "age_s": reading.age_s,
            "available": reading.available,
            "stale": reading.stale,
            "note": reading.note,
            "unit": reading.unit,
            "ts_utc": reading.ts_utc.isoformat() if reading.ts_utc else None,
        }
    return out


class _SettingsNotDue(Exception):
    """Raised inside _fetch_local_data to step over a settings read that is not due."""


# The settings reads run on every Nth scheduled poll (and on every refresh that
# was asked for, see _settings_read_due).
SETTINGS_EVERY_POLLS = 5

# Per-camera UID tracking of optional IOCTLs that the camera firmware leaves
# unanswered while keeping the session alive ("no response to IOCTL ...").
# Older firmware (e.g. CuboAi 1.0.1761) lacks several newer IOCTLs; each miss
# waits ~8 s, which otherwise pushes a full poll past the 20 s coordinator
# timeout and discards all already-read sensor values.
#
# To prevent a single slow reply on a busy 3.x camera from silencing an entity
# until restart, an IOCTL is only skipped after UNSUPPORTED_IOCTL_THRESHOLD
# consecutive unanswered polls, resets immediately on any answer, and is
# re-probed after UNSUPPORTED_IOCTL_REPROBE_SECONDS so firmware updates or
# transient mis-marks heal on their own.
UNSUPPORTED_IOCTL_THRESHOLD = 3
UNSUPPORTED_IOCTL_REPROBE_SECONDS = 6 * 3600.0
_MAX_REPROBES_PER_POLL = 1
_INITIAL_DISCOVERY_TIMEOUT_S = 90.0

# uid -> ioctl_name -> consecutive unanswered count (cleared on any answer)
_IOCTL_MISS_COUNTS: dict[str, dict[str, int]] = {}
# uid -> ioctl_name -> monotonic timestamp when marked unsupported
_UNSUPPORTED_IOCTLS: dict[str, dict[str, float]] = {}
# uid -> how many discovery-budget polls have been attempted (recorded before
# each poll runs so an offline camera only ever gets the long timeout once)
_DISCOVERY_POLL_ATTEMPTS: dict[str, int] = {}


def _is_unsupported_ioctl_error(err: Exception) -> bool:
    """Return True only when the session stayed alive and the camera ignored the IOCTL.

    `ioctl()` raises `"no response to IOCTL ... (session alive — not reconnecting)"`
    when the camera kept sending ACKs/keepalives yet ignored the opcode, and raises
    `"no response to IOCTL ..."` WITHOUT `"session alive"` when the session went
    silent and failed reconnects (e.g. weak Wi-Fi). Only the first indicates an
    unimplemented opcode.
    """
    msg = str(err)
    return "no response to IOCTL" in msg and "session alive" in msg


def _should_skip_ioctl(
    uid: str,
    ioctl_name: str,
    now: float | None = None,
    reprobe_budget: list[int] | None = None,
) -> bool:
    """Return True if `ioctl_name` is currently marked unsupported for `uid`.

    Once UNSUPPORTED_IOCTL_REPROBE_SECONDS has elapsed, the mark expires so the
    next poll re-probes the IOCTL (healing after a firmware update or false mark).
    When `reprobe_budget` is supplied, at most `reprobe_budget[0]` expired marks
    are released per poll so several marks expiring together cannot push a normal
    20 s poll over its timeout.
    """
    marked = _UNSUPPORTED_IOCTLS.get(uid)
    if not marked or ioctl_name not in marked:
        return False
    now = time.monotonic() if now is None else now
    if now - marked[ioctl_name] >= UNSUPPORTED_IOCTL_REPROBE_SECONDS:
        if reprobe_budget is not None:
            if reprobe_budget[0] <= 0:
                return True
            reprobe_budget[0] -= 1
        marked.pop(ioctl_name, None)
        # Keep the count one miss below the threshold so a still-unsupported
        # IOCTL refreshes its cooldown on a single unanswered re-probe while a
        # successful answer resets it to 0.
        _IOCTL_MISS_COUNTS.setdefault(uid, {})[ioctl_name] = UNSUPPORTED_IOCTL_THRESHOLD - 1
        return False
    return True


def _record_ioctl_success(uid: str, ioctl_name: str) -> None:
    """Clear any consecutive miss count or unsupported mark once an IOCTL answers."""
    if uid in _IOCTL_MISS_COUNTS:
        _IOCTL_MISS_COUNTS[uid].pop(ioctl_name, None)
    if uid in _UNSUPPORTED_IOCTLS:
        _UNSUPPORTED_IOCTLS[uid].pop(ioctl_name, None)


def _record_ioctl_failure(uid: str, ioctl_name: str, err: Exception, now: float | None = None) -> None:
    """Increment the unanswered miss count and mark unsupported at threshold."""
    if not _is_unsupported_ioctl_error(err):
        return
    counts = _IOCTL_MISS_COUNTS.setdefault(uid, {})
    count = counts.get(ioctl_name, 0) + 1
    counts[ioctl_name] = count
    if count >= UNSUPPORTED_IOCTL_THRESHOLD:
        marked = _UNSUPPORTED_IOCTLS.setdefault(uid, {})
        newly_marked = ioctl_name not in marked
        marked[ioctl_name] = time.monotonic() if now is None else now
        if newly_marked:
            hours = int(UNSUPPORTED_IOCTL_REPROBE_SECONDS // 3600)
            _LOGGER.debug(
                "CuboAI %s: marking IOCTL %s unsupported after %d unanswered polls (re-probing in %dh)",
                uid,
                ioctl_name,
                count,
                hours,
            )
            log_to_file(
                f"Marking IOCTL {ioctl_name} unsupported for {uid} after {count} unanswered polls "
                f"(re-probing in {hours}h)"
            )


def _has_pending_ioctl_probes(uid: str) -> bool:
    """Return True if a connected camera is mid-way through counting unanswered IOCTLs."""
    counts = _IOCTL_MISS_COUNTS.get(uid)
    if not counts:
        return False
    return any(0 < count < UNSUPPORTED_IOCTL_THRESHOLD for count in counts.values())


def _consume_local_fetch_timeout(
    uid: str,
    history_sensors_enabled: bool,
    *,
    fetch_settings: bool = False,
) -> float:
    """Return the local poll timeout, granting the discovery budget only while needed.

    - Recorded before the poll runs so an offline or unreachable camera (which
      has no live-session IOCTL misses) gets the 90 s timeout strictly once.
    - A reachable legacy camera that already recorded live-session unanswered
      IOCTLs (0 < miss_count < UNSUPPORTED_IOCTL_THRESHOLD) keeps the discovery
      budget for up to UNSUPPORTED_IOCTL_THRESHOLD polls (and up to
      2 * UNSUPPORTED_IOCTL_THRESHOLD when `fetch_settings` is due, covering the
      settings IOCTLs polled every 5th cycle) so polls don't time out and blank
      sensors to `unknown` before the unsupported marks land.
    """
    attempts = _DISCOVERY_POLL_ATTEMPTS.get(uid, 0)
    max_attempts = UNSUPPORTED_IOCTL_THRESHOLD * (2 if fetch_settings else 1)
    if attempts == 0 or (attempts < max_attempts and _has_pending_ioctl_probes(uid)):
        _DISCOVERY_POLL_ATTEMPTS[uid] = attempts + 1
        return _INITIAL_DISCOVERY_TIMEOUT_S
    return 40.0 if history_sensors_enabled else 20.0


def _fetch_local_data(
    uid,
    account,
    password,
    camera_ip=None,
    fetch_extras=True,
    is_retry=False,
    history_sensors=False,
    history_cache=None,
    fetch_settings=True,
):
    """Synchronous function to fetch local data via TUTK.

    history_cache is a dict the CALLER keeps alive across polls. Without it,
    get_history_sensors() falls back to caching on the session object — and
    since every poll builds a fresh session, its built-in "failed pull returns
    the last-good reading re-aged" degradation never engages: one failed RDT
    pull meant a full unavailable gap on every history sensor (observed as
    ~50% dead air on the dashboard timelines).

    fetch_settings=False leaves out the four reads of values that only change
    when somebody changes them (night-light brightness, cry detection, cough
    detection, lullaby volume/timer). Their keys are then absent and the
    coordinator carries the last reading forward. See _settings_read_due.
    """
    from .utils import log_to_file

    log_to_file(f"Starting _fetch_local_data for UID={uid}, IP={camera_ip}")
    try:
        from .tutk.cuboai_messages import CuboAIClient
        from .tutk.cuboai_session import get_session
    except ImportError as e:
        log_to_file(f"ImportError in _fetch_local_data: {e}")
        return {}

    data = {}
    try:
        import time

        # Keep total worst-case time under the coordinator's asyncio timeout so a
        # cancelled poll doesn't leave this thread running for minutes (leaking one
        # executor thread per poll cycle when the camera is unreachable).
        for attempt in range(2):
            try:
                with get_session(
                    uid,
                    account,
                    password,
                    camera_ip=camera_ip if camera_ip else None,
                    defer_stream_start=False,
                    defer_video_start_late=False,
                    # auto_discover_lib=False: pure is the guaranteed backend everywhere in this
                    # integration. An auto-discovered libIOTCAPIs_ALL (async_ensure_dependencies
                    # downloads one into libs/<arch>/) would otherwise put SOME sessions on the
                    # native backend while switch.py/light.py and the streamers stay pure. Only an
                    # explicit lib_path/CUBOAI_LIB selects native.
                    auto_discover_lib=False,
                ) as sess:
                    client = CuboAIClient(sess)
                    # Cap expired-mark re-probes per poll so marks that expire
                    # together after 6 h stagger across polls inside the 20 s budget.
                    reprobe_budget = [_MAX_REPROBES_PER_POLL]

                    # Cleaned up experimental blocks

                    try:
                        hw = client.get_hw_control()
                        data["night_light_on"] = hw.night_light_on_off == 1
                        data["status_light_on"] = hw.status_light_on_off == 1
                        data["wifi_quality"] = hw.wifi_quality
                        data["night_vision"] = hw.night_vision_control
                        data["video_v_flip"] = hw.video_v_flip_control == 1
                        data["ssid"] = hw.ssid
                        data["stand_type"] = hw.stand_type
                        data["camera_angle"] = hw.camera_angle
                        lw = {}
                        if not _should_skip_ioctl(uid, "lightweight_status", reprobe_budget=reprobe_budget):
                            try:
                                lw = client.get_lightweight_status()
                                _record_ioctl_success(uid, "lightweight_status")
                            except Exception as e:
                                _record_ioctl_failure(uid, "lightweight_status", e)
                                log_to_file(f"Failed to get lightweight status for firmware: {e}")
                        data["firmware_version"] = lw.get("firmware", hw.fw_version if hw.fw_version else "Unknown")

                        try:
                            # get_temp_humidity is only the fallback for a value the
                            # lightweight status did not carry, so it is not asked for
                            # when both are there: one camera round trip less per poll
                            # (#149).
                            temp = lw.get("temp_c")
                            humid = lw.get("humidity_pct")
                            if temp is None or humid is None:
                                th = client.get_temp_humidity()
                                temp = temp if temp is not None else th.temperature
                                humid = humid if humid is not None else th.humidity

                            if temp is not None and -20 <= temp <= 60:
                                data["temperature"] = temp
                            if humid is not None and 0 <= humid <= 100:
                                data["humidity"] = humid
                        except Exception as e:
                            log_to_file(f"Failed to get temp_humidity: {e}")

                        try:
                            if not fetch_settings or _should_skip_ioctl(
                                uid, "light_style", reprobe_budget=reprobe_budget
                            ):
                                raise _SettingsNotDue
                            # Night-light brightness (percent). The camera reports it on
                            # GET_LIGHT_STYLE @24; nothing was reading it, so
                            # `local["brightness"]` was never populated at all — the
                            # Night Light Brightness number fell back to a hardcoded 100
                            # regardless of the camera, and the light entity reported no
                            # brightness despite advertising ColorMode.BRIGHTNESS.
                            from .tutk.cuboai_messages import build_get_light_style, parse_light_style

                            _rt, _raw = sess.ioctl(*build_get_light_style())
                            _record_ioctl_success(uid, "light_style")
                            _style = parse_light_style(_raw)
                            if _style.get("brightness") is not None:
                                data["brightness"] = _style["brightness"]
                        except _SettingsNotDue:
                            pass
                        except Exception as e:
                            _record_ioctl_failure(uid, "light_style", e)
                            log_to_file(f"Failed to get light style: {e}")

                        try:
                            data["sleep_mode_on"] = client.get_sleep_mode().get("enabled")
                        except Exception as e:
                            log_to_file(f"Failed to get sleep_mode: {e}")

                        try:
                            if fetch_settings and not _should_skip_ioctl(
                                uid, "cry_detect", reprobe_budget=reprobe_budget
                            ):
                                cry_res = client.get_cry_detect_status()
                                _record_ioctl_success(uid, "cry_detect")
                                data["cry_detect"] = cry_res.get("enabled")
                                data["cry_detect_sensitivity"] = cry_res.get("sensitivity")
                        except Exception as e:
                            _record_ioctl_failure(uid, "cry_detect", e)
                            log_to_file(f"Failed to get cry_detect: {e}")

                        try:
                            if not _should_skip_ioctl(uid, "sleep_safety", reprobe_budget=reprobe_budget):
                                ss_status = client.get_sleep_safety_status()
                                _record_ioctl_success(uid, "sleep_safety")
                                data["sleep_safety"] = ss_status.get("enabled")
                                data["baby_presence"] = ss_status.get("baby_presence_alert")
                                # The camera distinguishes "Covered Face and Rollover" from
                                # "Covered Face Only"; the sensor's On/Off hides that, and its
                                # `raw_value` attribute read a key nothing ever wrote.
                                data["sleep_safety_mode"] = ss_status.get("mode")
                                data["sleep_safety_mode_desc"] = ss_status.get("mode_desc")
                        except Exception as e:
                            _record_ioctl_failure(uid, "sleep_safety", e)
                            log_to_file(f"Failed to get sleep_safety: {e}")

                        try:
                            if fetch_settings and not _should_skip_ioctl(
                                uid, "cough_detect", reprobe_budget=reprobe_budget
                            ):
                                data["cough_detect"] = client.get_cough_status().get("enabled")
                                _record_ioctl_success(uid, "cough_detect")
                        except Exception as e:
                            _record_ioctl_failure(uid, "cough_detect", e)
                            log_to_file(f"Failed to get cough_detect: {e}")

                        try:
                            if not _should_skip_ioctl(uid, "mat_info", reprobe_budget=reprobe_budget):
                                mat = client.get_mat_info()
                                _record_ioctl_success(uid, "mat_info")
                                data["mat_state"] = mat.get("state")
                                data["mat_battery"] = mat.get("battery")
                                data["mat_bpm"] = mat.get("bpm")
                        except Exception as e:
                            _record_ioctl_failure(uid, "mat_info", e)
                            log_to_file(f"Failed to get mat info: {e}")

                        try:
                            if not _should_skip_ioctl(uid, "smart_temp_info", reprobe_budget=reprobe_budget):
                                temp_info = client.get_smart_temp_info()
                                _record_ioctl_success(uid, "smart_temp_info")
                                data["smart_temp"] = temp_info.get("temp_c")
                                data["smart_temp_battery"] = temp_info.get("battery")
                        except Exception as e:
                            _record_ioctl_failure(uid, "smart_temp_info", e)
                            log_to_file(f"Failed to get smart temp info: {e}")

                        try:
                            if not _should_skip_ioctl(uid, "session_stats", reprobe_budget=reprobe_budget):
                                stats = client.get_session_stats()
                                _record_ioctl_success(uid, "session_stats")
                                mode = stats.get("mode")
                                if mode:
                                    data["connection_mode"] = mode
                                else:
                                    # The IOCTL answered but its body carried no parseable JSON,
                                    # so there is no mode in it. Leave the key UNSET so the merge
                                    # in _fetch_all carries the last known mode forward — exactly
                                    # what the except branch below already relies on.
                                    #
                                    # Writing None here instead dropped the Connection Mode sensor
                                    # to `unknown` for one poll and back again. Measured on a live
                                    # camera over 12h: 200 flaps, each lasting a median of 64.6s
                                    # (one poll interval), for a value that never actually changed
                                    # from "lan". "Unknown" is never true here anyway — this GET
                                    # only returns at all because the local session is up.
                                    log_to_file(
                                        "[CuboAICoordinator] session stats carried no mode "
                                        f"(raw_len={stats.get('raw_len')}); keeping the last known value"
                                    )
                        except Exception as e:
                            _record_ioctl_failure(uid, "session_stats", e)
                            log_to_file(f"Failed to get session stats: {e}")

                        try:
                            if fetch_extras and not _should_skip_ioctl(uid, "wifi", reprobe_budget=reprobe_budget):
                                wifi = client.get_wifi()
                                _record_ioctl_success(uid, "wifi")
                                data["wifi_ip"] = wifi.get("ip")
                                data["wifi_mac"] = wifi.get("mac")
                                data["wifi_rssi"] = wifi.get("strength")
                                data["wifi_noise"] = wifi.get("noise")
                                data["wifi_channel"] = wifi.get("channel")
                        except Exception as e:
                            _record_ioctl_failure(uid, "wifi", e)
                            log_to_file(f"Failed to get wifi info: {e}")

                        try:
                            if fetch_extras and not _should_skip_ioctl(uid, "hw_policy", reprobe_budget=reprobe_budget):
                                policy = client.get_hw_policy()
                                _record_ioctl_success(uid, "hw_policy")
                                data["temp_alert_high"] = policy.get("temp_high_c")
                                data["temp_alert_low"] = policy.get("temp_low_c")
                                data["humi_alert_high"] = policy.get("humi_high_pct")
                                data["humi_alert_low"] = policy.get("humi_low_pct")
                        except Exception as e:
                            _record_ioctl_failure(uid, "hw_policy", e)
                            log_to_file(f"Failed to get hw policy: {e}")

                        try:
                            if fetch_extras and not _should_skip_ioctl(
                                uid, "smart_temp_config", reprobe_budget=reprobe_budget
                            ):
                                st_cfg = client.get_smart_temp_config()
                                _record_ioctl_success(uid, "smart_temp_config")
                                data["fever_alert_high"] = st_cfg.get("high_temp_c")
                                data["fever_alert_low"] = st_cfg.get("low_temp_c")
                        except Exception as e:
                            _record_ioctl_failure(uid, "smart_temp_config", e)
                            log_to_file(f"Failed to get smart temp config: {e}")

                        try:
                            if not _should_skip_ioctl(uid, "connected_users", reprobe_budget=reprobe_budget):
                                users = client.get_connected_users()
                                _record_ioctl_success(uid, "connected_users")
                                data["connected_users"] = users.get("count", 0)
                        except Exception as e:
                            _record_ioctl_failure(uid, "connected_users", e)
                            log_to_file(f"Failed to get connected users: {e}")

                    except Exception as e:
                        import traceback

                        log_to_file(f"Failed to get hw control: {e}\n{traceback.format_exc()}")

                    try:
                        lullaby_status_skipped = _should_skip_ioctl(
                            uid, "lullaby_status", reprobe_budget=reprobe_budget
                        )
                        if not lullaby_status_skipped:
                            ls = client.get_lullaby_status()
                            _record_ioctl_success(uid, "lullaby_status")
                            data["lullaby_playing"] = ls.is_playing
                            data["lullaby_song"] = ls.current_song_uuid

                        try:
                            if (
                                not fetch_settings
                                or lullaby_status_skipped
                                or _should_skip_ioctl(uid, "lullaby_schedule", reprobe_budget=reprobe_budget)
                            ):
                                raise _SettingsNotDue
                            # get_lullaby_schedule() did not exist on CuboAIClient at all,
                            # so this raised AttributeError on EVERY poll. The except below
                            # swallowed it and the old hardcoded `= 50` fallback made the
                            # result look like a real reading — the lullaby volume Home
                            # Assistant showed was never once the camera's.
                            sched = client.get_lullaby_schedule()
                            _record_ioctl_success(uid, "lullaby_schedule")
                            vol = sched.get("volume")
                            if vol is not None:
                                data["lullaby_volume"] = vol
                            # The camera's ACTUAL sleep timer, echoed on this same
                            # response (offset 8): 0 = repeat forever, 1800 = 30 min,
                            # 3600 = 60 min. It was being read and thrown away, so the
                            # Lullaby Timer number had nothing to reconcile against and
                            # showed only whatever Home Assistant last set locally —
                            # "30 minutes" while the camera was actually on repeat.
                            timer_mode = sched.get("timer_mode")
                            if timer_mode is not None:
                                data["lullaby_timer_name"] = sched.get("timer")
                                data["lullaby_timer_minutes"] = timer_mode // 60 if timer_mode else 0
                        except _SettingsNotDue:
                            pass
                        except Exception as e:
                            _record_ioctl_failure(uid, "lullaby_schedule", e)
                            # Do NOT invent a volume here. The previous fallback wrote a
                            # hardcoded 50, which the merge in _fetch_all then treated as
                            # a real reading and carried forward — so a failed schedule
                            # read silently reported the wrong volume instead of keeping
                            # the last known one.
                            log_to_file(f"Failed to get lullaby schedule: {e}")

                    except Exception as e:
                        import traceback

                        _record_ioctl_failure(uid, "lullaby_status", e)
                        log_to_file(f"Failed to get lullaby status: {e}\n{traceback.format_exc()}")

                    # The camera's own DVR history (s_log): baby-present, noise,
                    # motion, privacy. This is a different data source from
                    # everything above — an RDT pull rather than an instant GET —
                    # so it is opt-in, and a failure here must never cost us the
                    # rest of the poll.
                    if history_sensors:
                        try:
                            from .tutk import cuboai_sensors as _sensors

                            hist = _sensors.get_history_sensors(sess, cache=history_cache)
                            data["history"] = _history_payload(hist)
                        except Exception as e:
                            # Through the real logger, not log_to_file: this
                            # failure makes the history sensors go dark, and
                            # being invisible with the debug option off is how
                            # it hid for weeks.
                            import traceback

                            _LOGGER.warning(
                                "History pull failed (entities fall back to carry-forward): %s\n%s",
                                e,
                                traceback.format_exc(),
                            )

                    return data
            except Exception as conn_e:
                log_to_file(f"Connection attempt {attempt + 1} failed: {conn_e}")
                if attempt < 1:
                    time.sleep(2)
                else:
                    raise conn_e
    except OSError as e:
        import traceback

        error_msg = str(e)
        if ("__register_atfork" in error_msg or "Error relocating" in error_msg) and not is_retry:
            _LOGGER.warning("Missing glibc compat symbols in Alpine Linux. Attempting to install gcompat...")
            log_to_file("Missing glibc compat symbols. Running 'apk add --no-cache gcompat'...")
            import os

            res = os.system("apk add --no-cache gcompat")
            log_to_file(f"apk add returned: {res}")
            if res == 0:
                log_to_file("gcompat installed successfully. Retrying TUTK connection...")
                try:
                    import ctypes

                    try:
                        ctypes.CDLL("libgcompat.so.0", mode=ctypes.RTLD_GLOBAL)
                        log_to_file("Loaded libgcompat.so.0 globally.")
                    except Exception:
                        try:
                            ctypes.CDLL("libgcompat.so", mode=ctypes.RTLD_GLOBAL)
                            log_to_file("Loaded libgcompat.so globally.")
                        except Exception as gerr2:
                            log_to_file(f"Failed to load libgcompat.so: {gerr2}")

                    return _fetch_local_data(
                        uid,
                        account,
                        password,
                        camera_ip,
                        fetch_extras,
                        is_retry=True,
                        history_sensors=history_sensors,
                        history_cache=history_cache,
                    )
                except Exception as retry_e:
                    log_to_file(f"Alpine retry failed: {retry_e}\n{traceback.format_exc()}")
        log_to_file(f"Failed to connect to camera via TUTK for local polling: {e}\n{traceback.format_exc()}")
    except Exception as e:
        import traceback

        log_to_file(f"Failed to connect to camera via TUTK for local polling: {e}\n{traceback.format_exc()}")
    return data


class CuboAICoordinator(DataUpdateCoordinator):
    """Class to manage fetching data from CuboAI API centrally."""

    def __init__(self, hass, entry, access_token, refresh_token, user_agent):
        """Initialize."""
        interval = int(entry.options.get("update_interval", entry.data.get("update_interval", DEFAULT_UPDATE_INTERVAL)))
        super().__init__(
            hass,
            _LOGGER,
            name=DOMAIN,
            update_interval=timedelta(seconds=interval),
        )
        self._entry = entry
        self._access_token = access_token
        self._refresh_token = refresh_token
        self._user_agent = user_agent
        self._session: aiohttp.ClientSession | None = None
        # Per-device history caches, kept alive ACROSS polls and handed to
        # get_history_sensors() — this is what lets a failed DVR pull serve
        # the last-good record re-aged instead of an unavailable gap.
        # Keyed by device_id and only ever touched by that device's own fetch,
        # so the concurrent poll cannot make two cameras share one cache.
        self._history_caches: dict[str, dict] = {}

        # Bounds how many cameras talk to the LAN at once now that the poll runs
        # them concurrently (see _local_fetch). A no-op for 1-4 cameras.
        self._local_fetch_slots = asyncio.Semaphore(4)
        # Per camera: when its last local poll started, and how many polls in a
        # row left the settings reads out (absent = the next poll reads them).
        self._last_local_poll: dict[str, float] = {}
        self._settings_skipped: dict[str, int] = {}

        # Alert photos live outside `www` (which Home Assistant serves without
        # a login) and are handed out with signed addresses: see images.py.
        # Set up on the first poll, because it reads the disk.
        self._alert_images = None
        self._alert_images_error_logged = False
        self._images_dir = self.hass.config.path("cuboai_images")

    async def _ensure_alert_images(self) -> None:
        """Prepare the private photo folder, move photos out of `www`, register the view.

        Runs whether or not photos are downloaded: an install that turned the
        download off still has its old photos in the public folder.
        """
        if self._alert_images is not None:
            return
        try:
            from .images import async_setup_alert_images

            self._alert_images = await async_setup_alert_images(self.hass)
            self._images_dir = self._alert_images.directory
        except Exception as e:
            # Tried again at the next poll; said once.
            if not self._alert_images_error_logged:
                self._alert_images_error_logged = True
                _LOGGER.error("Alert photos are unavailable: their folder could not be prepared (%s)", e)

    def _image_url(self, filename: str) -> str | None:
        """The signed address of a stored photo; None until the folder is ready."""
        return self._alert_images.url(filename) if self._alert_images is not None else None

    async def _get_session(self) -> aiohttp.ClientSession:
        """Get or create an aiohttp session."""
        if self._session is None or self._session.closed:
            self._session = aiohttp.ClientSession()
        return self._session

    async def async_close(self):
        """Close the session."""
        if self._session and not self._session.closed:
            await self._session.close()

    @property
    def download_images(self) -> bool:
        return self._entry.options.get("download_images", self._entry.data.get("download_images", True))

    @property
    def history_sensors_enabled(self) -> bool:
        """Whether to pull the camera's DVR history on each poll.

        Off by default: it is an RDT read rather than an instant GET, so it
        makes the local poll noticeably slower and is only worth paying for if
        the baby-present / noise / motion sensors are actually wanted.
        """
        return bool(self._entry.options.get("history_sensors", self._entry.data.get("history_sensors", False)))

    @property
    def hours_back(self) -> int:
        return int(self._entry.options.get("hours_back", self._entry.data.get("hours_back", 12)))

    @property
    def max_alerts(self) -> int:
        return int(self._entry.options.get("alerts_count", self._entry.data.get("alerts_count", 5)))

    @property
    def max_saved_photos(self) -> int:
        return int(self._entry.options.get("max_saved_photos", self._entry.data.get("max_saved_photos", 10)))

    def _cleanup_old_images(self, device_id, limit):
        """Cleanup old images, keeping only the latest N per device."""
        from pathlib import Path

        try:
            files = sorted(
                Path(self._images_dir).glob(f"{device_id}_*.jpg"),
                key=lambda f: f.stat().st_mtime,
                reverse=True,
            )
            for old_file in files[limit:]:
                try:
                    old_file.unlink(missing_ok=True)
                except Exception:
                    pass
        except Exception as e:
            log_to_file(f"[CuboAICoordinator] Error cleaning images for {device_id}: {e}")

    async def _refresh_tokens(self, session):
        """Single centralized token refresh."""
        log_to_file("[CuboAICoordinator] Refreshing tokens centrally")
        self._access_token, self._refresh_token = await async_refresh_entry_tokens(
            self.hass, self._entry, self._user_agent, session
        )
        log_to_file("[CuboAICoordinator] Tokens successfully refreshed and saved")

    async def _async_update_data(self) -> dict:
        """Fetch all data for all cameras in a single pass."""
        session = await self._get_session()
        try:
            return await self._fetch_all(session)
        except aiohttp.ClientResponseError as e:
            if e.status == 401:
                log_to_file(f"[CuboAICoordinator] Access token expired during update: {e}")
                await self._refresh_tokens(session)
                return await self._fetch_all(session)
            log_to_file(f"[CuboAICoordinator] ClientResponseError: {e}")
            raise UpdateFailed(f"API error: {e}")
        except (ConfigEntryAuthFailed, UpdateFailed):
            # Already a coordinator-level failure with a useful message (e.g.
            # every camera failed) — don't re-wrap it as "Unexpected error".
            raise
        except Exception as e:
            import traceback

            log_to_file(f"[CuboAICoordinator] Unexpected error: {e}\n{traceback.format_exc()}")
            raise UpdateFailed(f"Unexpected error: {e}")

    @staticmethod
    def _raise_if_unauthorized(*results):
        """Re-raise a 401 from gathered results so the token-refresh path runs.

        All API calls below use return_exceptions=True, which would otherwise
        swallow the 401 and leave the integration polling with a dead token
        until the next HA restart.
        """
        for res in results:
            if isinstance(res, aiohttp.ClientResponseError) and res.status == 401:
                raise res

    def _persist_learned_ips(self, learned_ips: dict) -> None:
        """Write every auto-discovered camera IP in ONE options update.

        Two constraints meet here. Concurrency: each camera used to do its own
        read-modify-write of entry.options, so simultaneous discoveries dropped
        all but the last. And async_update_options in __init__.py only skips the
        (mid-poll, coordinator-killing) reload when EVERY changed key is a
        camera_ip_* that was previously empty — so this must build a fresh dict,
        re-check each key is still unset, write nothing else, and not fire at all
        when there is nothing to learn.
        """
        if not learned_ips:
            return
        new_options = dict(self._entry.options)
        applied = {}
        for device_id, ip in learned_ips.items():
            key = f"camera_ip_{device_id}"
            if not new_options.get(key):
                new_options[key] = ip
                applied[device_id] = ip
        if not applied:
            return
        self.hass.config_entries.async_update_entry(self._entry, options=new_options)
        _LOGGER.info("Automatically discovered camera IP(s) in options: %s", applied)

    def _settings_read_due(self, device_id, now=None) -> bool:
        """Whether this poll also reads the settings that rarely change.

        A poll made ~14 camera round trips one after another and took 10-11 s
        on a Cubo Plus (#149). Four of them read values that only change when
        somebody changes them, so they are read on the first poll, on every
        SETTINGS_EVERY_POLLS-th scheduled poll, and on every refresh that
        arrives early: one that starts well before a full interval has passed
        was asked for (after a command from Home Assistant, or by the user),
        and that is exactly when a fresh reading matters. A change made in the
        CuboAI app shows up at the next full read.
        """
        import time

        now = time.monotonic() if now is None else now
        last = self._last_local_poll.get(device_id)
        self._last_local_poll[device_id] = now
        try:
            interval = self.update_interval.total_seconds()
        except (AttributeError, TypeError):
            interval = 0
        asked_for = last is not None and (now - last) < interval * 0.8
        skipped = self._settings_skipped.get(device_id)
        if skipped is None or asked_for or skipped >= SETTINGS_EVERY_POLLS - 1:
            self._settings_skipped[device_id] = 0
            return True
        self._settings_skipped[device_id] = skipped + 1
        return False

    async def _local_fetch(self, device_id, uid, account, password, camera_ip, fetch_extras):
        """The blocking TUTK read for one camera, bounded and timed out.

        The semaphore is acquired OUTSIDE the timeout on purpose: wrapping
        "wait for a slot, then talk to the camera" in one wait_for would let a
        queued camera burn its whole budget in the queue and time out having
        never contacted the camera.

        The bound exists for the LAN, not the executor — HA's pool has 64
        threads, but each PureSession opens a 4 MB-buffer socket and bursts UDP
        discovery probes, and N of those at once is what makes polls flaky on
        congested Wi-Fi. It is a no-op at the realistic 1-4 cameras.

        NOTE: get_session is pinned to the pure-Python backend
        (auto_discover_lib=False). The native TUTKSession holds a process-wide
        lock for a whole session, so re-enabling it would serialise every camera
        here and undo the concurrency this method exists to provide.
        """
        if not uid:
            return {}
        fetch_settings = self._settings_read_due(device_id)
        result = None
        async with self._local_fetch_slots:
            try:
                result = await asyncio.wait_for(
                    self.hass.async_add_executor_job(
                        _fetch_local_data,
                        uid,
                        account,
                        password,
                        camera_ip,
                        fetch_extras,
                        False,
                        self.history_sensors_enabled,
                        self._history_caches.setdefault(device_id, {}),
                        fetch_settings,
                    ),
                    # The DVR history pull rides RDT and is slower than the instant
                    # GETs, so give the poll more room when it is on — otherwise a
                    # timeout would throw away every other local sensor in the same
                    # call.
                    timeout=_consume_local_fetch_timeout(
                        uid, self.history_sensors_enabled, fetch_settings=fetch_settings
                    ),
                )
            finally:
                # A full read that did not come back is owed again at the next poll.
                if fetch_settings and not result:
                    self._settings_skipped.pop(device_id, None)
            return result

    async def _process_camera(self, camera, profiles_by_id, session, prev_cam):
        """Fetch and assemble ONE camera's data.

        Extracted from _fetch_all so the cameras run CONCURRENTLY: each one
        blocks up to 20s (40s with history sensors) on its local TUTK fetch, so
        three cameras run sequentially could exceed the whole 60s poll interval
        and leave every entity stale.

        Returns (device_id, cam_data, learned_ip). The learned IP is RETURNED,
        never written here: concurrent read-modify-write of entry.options would
        make the cameras clobber each other's discovery. _fetch_all merges them
        into a single update.
        """
        import json as _json

        device_id = camera["device_id"]
        uid = camera.get("uid")
        account = camera.get("account")
        password = camera.get("password")
        camera_ip = self._entry.options.get(f"camera_ip_{device_id}")
        if not camera_ip:
            camera_ip = camera.get("camera_ip")
        cam_data = {"profile": {}, "alerts": [], "latest_alert": None, "camera_state": {}, "local": {}}

        # 1. Profile Data (indexed once by _fetch_all, not rescanned per camera)
        item = profiles_by_id.get(device_id)
        if item is not None:
            profile_str = item.get("profile", "{}")
            try:
                profile = _json.loads(profile_str)
            except Exception:
                profile = {}

            gender = profile.get("gender")
            gender_text = "male" if gender == 0 else "female" if gender == 1 else "unknown"
            cam_data["profile"] = {
                "baby": profile.get("baby"),
                "birth": profile.get("birth"),
                "gender": gender_text,
                "device_id": device_id,
            }

        # Concurrently fetch alerts and state for this camera
        # prev_cam (this camera's payload from the previous poll) is passed in
        # rather than read from self.data: the cameras now run concurrently, and
        # a parameter keeps this method free of any shared-state read.
        prev_cam = prev_cam or {}
        old_local = prev_cam.get("local") or {}
        learned_ip = None
        try:
            fetch_extras = not bool(old_local.get("wifi_ip"))

            alerts_data, state_data, local_data = await asyncio.gather(
                asyncio.wait_for(
                    get_n_alerts_paged(
                        device_id, self._access_token, self._user_agent, self.max_alerts, self.hours_back, session
                    ),
                    timeout=15.0,
                ),
                asyncio.wait_for(
                    get_camera_state(device_id, self._access_token, self._user_agent, session), timeout=10.0
                ),
                self._local_fetch(device_id, uid, account, password, camera_ip, fetch_extras),
                return_exceptions=True,
            )
        except Exception as e:
            log_to_file(f"[CuboAICoordinator] Error gathering alerts/state/local for {device_id}: {e}")
            alerts_data, state_data, local_data = [], None, {}

        # An expired token must bubble up so _async_update_data refreshes it
        self._raise_if_unauthorized(alerts_data, state_data)

        # 2. Camera State
        if isinstance(state_data, BaseException):
            # A failed request says nothing about the camera: keep the last
            # known state instead of flipping the sensor to unknown and back.
            log_to_file(f"[CuboAICoordinator] State fetch failed for {device_id}, keeping the last: {state_data}")
            cam_data["camera_state"] = prev_cam.get("camera_state") or {}
        elif state_data:
            cam_data["camera_state"] = state_data

        # local_data is a BaseException (timeout/crash) OR a dict that is empty
        # on failure (the executor fn swallows most errors and returns {}). Treat
        # "usable" as a truthy, non-exception dict so BOTH failure modes are caught.
        local_ok = bool(local_data) and not isinstance(local_data, BaseException)
        if isinstance(local_data, BaseException):
            log_to_file(f"[CuboAICoordinator] Local data fetch failed for {device_id}: {local_data}")
        elif local_ok:
            old_local_merged = old_local.copy()
            old_local_merged.update(local_data)
            cam_data["local"] = old_local_merged
            # Connection is working again — re-arm the no-IP warning
            self.hass.data.get(DOMAIN, {}).get("_ip_warned", set()).discard(device_id)

            # Auto-learn the camera's LAN IP now that we can reach it, so future
            # restarts connect directly without broadcast discovery. RETURNED,
            # not written: the cameras run concurrently and each write here was a
            # read-modify-write of entry.options, so two cameras learning an IP
            # in the same poll would drop one of them. _fetch_all merges.
            fetched_ip = local_data.get("wifi_ip")
            if fetched_ip and not self._entry.options.get(f"camera_ip_{device_id}"):
                learned_ip = fetched_ip

        # This poll produced no FRESH history payload — either the whole
        # local fetch failed (local_ok False resets "local" to {}), or the
        # fetch worked but the history pull inside it failed (in which case
        # the merge above carried the OLD payload with a FROZEN age_s that
        # would never expire). Both get the same treatment: rebuild from
        # the last pulled record, RE-AGED to now and marked stale. The
        # sensors' own 15-minute freshness gate then expires it honestly —
        # a transient failed poll no longer punches an unavailable gap
        # into every timeline lane, but carried data can't outlive 15 min.
        if self.history_sensors_enabled and not (local_ok and "history" in local_data):
            try:
                from .tutk import cuboai_sensors as _sensors

                carried = _sensors.history_sensors_from_cache(self._history_caches.get(device_id))
                if carried is not None:
                    cam_data.setdefault("local", {})["history"] = _history_payload(carried)
                    _LOGGER.debug("History carry-forward served for %s", device_id)
                else:
                    _LOGGER.warning("History missing from poll for %s and carry-forward cache is empty", device_id)
            except Exception as e:
                import traceback

                _LOGGER.warning("History carry-forward failed for %s: %s\n%s", device_id, e, traceback.format_exc())

        if not local_ok and not camera_ip:
            # The pure-Python transport reaches the camera with a UNICAST probe to
            # its LAN IP — there is no broadcast auto-discovery, so with no IP set
            # the handshake fails ("no 0x2041") and local sensors + the stream stay
            # unavailable (issue #83). It is chicken-and-egg: the IP can only be
            # auto-learned AFTER a successful connection. Warn once per device.
            warned = self.hass.data.setdefault(DOMAIN, {}).setdefault("_ip_warned", set())
            if device_id not in warned:
                warned.add(device_id)
                _LOGGER.warning(
                    "CuboAI %s: local connection failed and no camera IP is set. Local sensors "
                    "and the camera stream need it. Set the camera's LAN IP under Settings -> "
                    "Devices & Services -> CuboAI -> Configure (the camera_ip field for this "
                    "camera) — find the address in your router's client list.",
                    device_id,
                )

        # 3. Alerts Processing
        if isinstance(alerts_data, BaseException):
            # A failed or timed-out request is not "no alerts": keep the last
            # list. Blanking it made the Last Alert sensor go unknown for one
            # poll and then report the same old alert again as a new change.
            # A request that succeeds with no alerts still empties the list.
            # Only alerts still inside the hours_back window are kept, the same
            # window a successful request asks for, so a long outage cannot
            # show an alert for longer than a working cloud would.
            log_to_file(f"[CuboAICoordinator] Alert fetch failed for {device_id}, keeping the last: {alerts_data}")
            since_ts = time.time() - self.hours_back * 60 * 60
            kept = [a for a in prev_cam.get("alerts") or [] if (a.get("ts") or 0) >= since_ts]
            cam_data["alerts"] = kept
            if kept:
                cam_data["latest_alert"] = max(kept, key=lambda a: a.get("ts", 0) or 0).get("type", "Unknown")
            alerts_data = []

        alert_dicts = []
        if alerts_data:
            # (the images directory is ensured once per poll in _fetch_all, not
            # per camera — download_image also creates it on its own)
            for alert in alerts_data:
                params = alert.get("params")
                if isinstance(params, str):
                    try:
                        params = _json.loads(params)
                    except Exception:
                        pass

                local_image_path = None
                if self.download_images and alert.get("image"):
                    filename = f"{device_id}_{alert.get('id')}.jpg"
                    # Alert images are immutable — never re-download one we
                    # already hold. Unconditional downloads meant every poll
                    # re-fetched the WHOLE alert list's images (with
                    # alerts_count 20, that is 20 cloud downloads a minute),
                    # and with max_saved_photos below alerts_count the
                    # pruner then deleted the oldest right after — a
                    # permanent download-and-delete loop whose visible
                    # symptom was broken thumbnails on older alerts.
                    import os as _os

                    if self._alert_images is None:
                        pass  # no private folder: never fall back to a public one
                    elif await aiofiles.os.path.exists(_os.path.join(self._images_dir, filename)):
                        local_image_path = self._image_url(filename)
                    else:
                        try:
                            await download_image(
                                alert.get("image"),
                                self._access_token,
                                self._user_agent,
                                self._images_dir,
                                filename,
                                session,
                            )
                            local_image_path = self._image_url(filename)
                        except Exception as e:
                            log_to_file(f"[CuboAICoordinator] Image download failed for {device_id}: {e}")

                alert_dicts.append(
                    {
                        "type": alert.get("type"),
                        "created": alert.get("created"),
                        "params": params,
                        "image": local_image_path,
                        "id": alert.get("id"),
                        "ts": alert.get("ts"),
                        "device_id": alert.get("device_id"),
                    }
                )

            if self.download_images:
                await self.hass.async_add_executor_job(self._cleanup_old_images, device_id, self.max_saved_photos)

            if alert_dicts:
                latest = max(alert_dicts, key=lambda a: a.get("ts", 0) or 0)
                cam_data["latest_alert"] = latest.get("type", "Unknown")

            cam_data["alerts"] = alert_dicts

        return device_id, cam_data, learned_ip

    async def _fetch_all(self, session) -> dict:
        """Single coordinated fetch of all data."""
        from homeassistant.util.dt import utcnow

        cameras = self._entry.data.get("cameras", [])
        if not cameras and "device_id" in self._entry.data:
            cameras = [{"device_id": self._entry.data["device_id"], "baby_name": self._entry.data["baby_name"]}]

        result = {"cameras": {}, "subscription": None, "last_updated": utcnow().isoformat()}

        # Concurrently fetch raw profiles for all cameras and subscription info
        try:
            profiles_raw, sub_info = await asyncio.gather(
                asyncio.wait_for(get_camera_profiles_raw(self._access_token, self._user_agent, session), timeout=10.0),
                asyncio.wait_for(get_subscription_info(self._access_token, self._user_agent, session), timeout=10.0),
                return_exceptions=True,
            )

            self._raise_if_unauthorized(profiles_raw, sub_info)

            if isinstance(sub_info, Exception):
                log_to_file(f"[CuboAICoordinator] Failed to fetch subscription: {sub_info}")
                result["subscription"] = None
            else:
                result["subscription"] = sub_info

            if isinstance(profiles_raw, Exception):
                log_to_file(f"[CuboAICoordinator] Failed to fetch profiles: {profiles_raw}")
                profiles_raw = []
        except aiohttp.ClientResponseError:
            raise
        except Exception as e:
            log_to_file(f"[CuboAICoordinator] Error fetching common data: {e}")
            profiles_raw = []

        # Index the shared profile blob once instead of rescanning it per camera
        profiles_by_id = {
            item["device_id"]: item for item in (profiles_raw or []) if isinstance(item, dict) and item.get("device_id")
        }
        # Snapshot the previous poll ONCE. self.data is only reassigned after
        # this method returns, but passing a snapshot keeps _process_camera free
        # of shared reads and gives the failure path something to carry forward.
        prev_cams = (self.data or {}).get("cameras", {}) if getattr(self, "data", None) else {}

        await self._ensure_alert_images()

        # Ensure the images directory once per poll rather than once per camera.
        if self.download_images and not await aiofiles.os.path.exists(self._images_dir):
            try:
                await aiofiles.os.makedirs(self._images_dir, exist_ok=True)
            except Exception as e:
                log_to_file(f"[CuboAICoordinator] Failed to create images dir: {e}")

        # Cameras run concurrently — see _process_camera. return_exceptions=True
        # is load-bearing: with it False, gather propagates the first error but
        # does NOT cancel the siblings, and since _async_update_data re-calls
        # _fetch_all after a 401 that would leave a full second set of TUTK
        # sessions running against the same cameras.
        outcomes = await asyncio.gather(
            *(self._process_camera(cam, profiles_by_id, session, prev_cams.get(cam["device_id"])) for cam in cameras),
            return_exceptions=True,
        )

        learned_ips: dict[str, str] = {}
        failures = []
        for cam, outcome in zip(cameras, outcomes):
            device_id = cam.get("device_id")
            if isinstance(outcome, BaseException):
                # A 401 must reach _async_update_data so it refreshes the token.
                if isinstance(outcome, aiohttp.ClientResponseError) and outcome.status == 401:
                    raise outcome
                failures.append(device_id)
                log_to_file(f"[CuboAICoordinator] Camera {device_id} failed this poll: {outcome}")
                _LOGGER.warning(
                    "CuboAI %s: poll failed (%s) — carrying the previous values forward", device_id, outcome
                )
                # Omitting the camera and giving it an empty dict look identical
                # to the entities (both blank them), so carry the last good
                # payload instead of punching a hole in every sensor.
                carried = prev_cams.get(device_id)
                if carried:
                    result["cameras"][device_id] = carried
                continue
            did, cam_data, learned_ip = outcome
            result["cameras"][did] = cam_data
            if learned_ip:
                learned_ips[did] = learned_ip

        if cameras and len(failures) == len(cameras):
            raise UpdateFailed(f"All {len(cameras)} camera(s) failed to update: {failures}")

        self._persist_learned_ips(learned_ips)
        return result
