"""Tests for per-camera unsupported IOCTL caching in the coordinator.

Older CuboAi firmware (e.g. 1.0.1761) does not implement several newer IOCTLs
and leaves them unanswered while keeping the session alive. Caching those
per-UID after consecutive misses prevents repeated multi-second retries from
pushing polls past the coordinator's local fetch timeout, while protecting
current 3.x cameras from a single slow reply permanently silencing a sensor.
"""

import logging

from custom_components.cuboai import coordinator

_UNANSWERED_ALIVE = RuntimeError(
    "IOCTL 0x0994 failed after retries: no response to IOCTL 0x0994 (session alive — not reconnecting)"
)
_UNANSWERED_DROPPED = TimeoutError("IOCTL 0x0994 failed after retries: no response to IOCTL 0x0994")


def _clear_uid(uid: str) -> None:
    coordinator._IOCTL_MISS_COUNTS.pop(uid, None)
    coordinator._UNSUPPORTED_IOCTLS.pop(uid, None)
    coordinator._DISCOVERY_POLL_ATTEMPTS.pop(uid, None)


class TestUnsupportedIoctlCache:
    def test_single_miss_does_not_mark_unsupported(self):
        uid = "TEST_UID_SINGLE_MISS"
        _clear_uid(uid)
        try:
            coordinator._record_ioctl_failure(uid, "cough_detect", _UNANSWERED_ALIVE, now=100.0)
            assert coordinator._should_skip_ioctl(uid, "cough_detect", now=100.0) is False
            assert coordinator._IOCTL_MISS_COUNTS[uid]["cough_detect"] == 1
        finally:
            _clear_uid(uid)

    def test_consecutive_misses_at_threshold_mark_unsupported_and_log_once(self, caplog):
        uid = "TEST_UID_THRESHOLD"
        _clear_uid(uid)
        try:
            with caplog.at_level(logging.DEBUG, logger="custom_components.cuboai.coordinator"):
                for i in range(coordinator.UNSUPPORTED_IOCTL_THRESHOLD - 1):
                    coordinator._record_ioctl_failure(uid, "cough_detect", _UNANSWERED_ALIVE, now=100.0 + i)
                    assert coordinator._should_skip_ioctl(uid, "cough_detect", now=100.0 + i) is False

                # Reaching threshold marks unsupported and logs once
                coordinator._record_ioctl_failure(uid, "cough_detect", _UNANSWERED_ALIVE, now=200.0)
                assert coordinator._should_skip_ioctl(uid, "cough_detect", now=200.0) is True
                marked_logs = [r for r in caplog.records if "marking IOCTL cough_detect unsupported" in r.message]
                assert len(marked_logs) == 1

                # A repeated failure while already marked does not spam the log
                coordinator._record_ioctl_failure(uid, "cough_detect", _UNANSWERED_ALIVE, now=210.0)
                marked_logs = [r for r in caplog.records if "marking IOCTL cough_detect unsupported" in r.message]
                assert len(marked_logs) == 1
        finally:
            _clear_uid(uid)

    def test_answer_clears_miss_count_and_unsupported_mark(self):
        uid = "TEST_UID_CLEAR_ON_ANSWER"
        _clear_uid(uid)
        try:
            coordinator._record_ioctl_failure(uid, "sleep_safety", _UNANSWERED_ALIVE, now=100.0)
            coordinator._record_ioctl_failure(uid, "sleep_safety", _UNANSWERED_ALIVE, now=110.0)
            assert coordinator._IOCTL_MISS_COUNTS[uid]["sleep_safety"] == 2

            # One successful answer resets the counter
            coordinator._record_ioctl_success(uid, "sleep_safety")
            assert "sleep_safety" not in coordinator._IOCTL_MISS_COUNTS.get(uid, {})

            # Another single miss starts from 1 again, not 3
            coordinator._record_ioctl_failure(uid, "sleep_safety", _UNANSWERED_ALIVE, now=120.0)
            assert coordinator._should_skip_ioctl(uid, "sleep_safety", now=120.0) is False
            assert coordinator._IOCTL_MISS_COUNTS[uid]["sleep_safety"] == 1
        finally:
            _clear_uid(uid)

    def test_dropped_session_without_alive_suffix_is_not_counted(self):
        uid = "TEST_UID_DROPPED_SESSION"
        _clear_uid(uid)
        try:
            for _ in range(coordinator.UNSUPPORTED_IOCTL_THRESHOLD + 1):
                coordinator._record_ioctl_failure(uid, "sleep_safety", _UNANSWERED_DROPPED, now=100.0)
            assert coordinator._should_skip_ioctl(uid, "sleep_safety", now=100.0) is False
            assert uid not in coordinator._IOCTL_MISS_COUNTS
        finally:
            _clear_uid(uid)

    def test_transient_error_is_not_counted(self):
        uid = "TEST_UID_TRANSIENT"
        _clear_uid(uid)
        try:
            for _ in range(coordinator.UNSUPPORTED_IOCTL_THRESHOLD + 1):
                coordinator._record_ioctl_failure(uid, "cough_detect", TimeoutError("socket timed out"))
                coordinator._record_ioctl_failure(uid, "wifi", OSError("network unreachable"))
            assert coordinator._should_skip_ioctl(uid, "cough_detect") is False
            assert coordinator._should_skip_ioctl(uid, "wifi") is False
            assert uid not in coordinator._IOCTL_MISS_COUNTS
        finally:
            _clear_uid(uid)

    def test_reprobe_after_cooldown_allows_healing(self):
        uid = "TEST_UID_REPROBE"
        _clear_uid(uid)
        try:
            for i in range(coordinator.UNSUPPORTED_IOCTL_THRESHOLD):
                coordinator._record_ioctl_failure(uid, "mat_info", _UNANSWERED_ALIVE, now=1000.0 + i)
            assert coordinator._should_skip_ioctl(uid, "mat_info", now=1010.0) is True

            # Before cooldown expires, keep skipping
            just_before = 1002.0 + coordinator.UNSUPPORTED_IOCTL_REPROBE_SECONDS - 1.0
            assert coordinator._should_skip_ioctl(uid, "mat_info", now=just_before) is True

            # Once cooldown elapses, allow a re-probe
            after = 1002.0 + coordinator.UNSUPPORTED_IOCTL_REPROBE_SECONDS
            assert coordinator._should_skip_ioctl(uid, "mat_info", now=after) is False

            # If the re-probe answers (e.g. after a firmware update), it heals completely
            coordinator._record_ioctl_success(uid, "mat_info")
            assert coordinator._should_skip_ioctl(uid, "mat_info", now=after + 10.0) is False
            assert "mat_info" not in coordinator._IOCTL_MISS_COUNTS.get(uid, {})
        finally:
            _clear_uid(uid)

    def test_long_discovery_timeout_is_used_once_even_if_camera_is_offline(self):
        uid = "TEST_UID_TIMEOUT_ONCE"
        _clear_uid(uid)
        try:
            # First poll attempt gets the long timeout
            assert coordinator._consume_local_fetch_timeout(uid, False) == coordinator._INITIAL_DISCOVERY_TIMEOUT_S
            # Offline camera records no live IOCTL misses, so subsequent polls immediately get normal timeout
            assert uid not in coordinator._IOCTL_MISS_COUNTS
            assert coordinator._consume_local_fetch_timeout(uid, False) == 20.0
            assert coordinator._consume_local_fetch_timeout(uid, True) == 40.0
        finally:
            _clear_uid(uid)

    def test_connected_legacy_camera_keeps_discovery_timeout_until_threshold_then_drops(self):
        uid = "TEST_UID_LEGACY_DISCOVERY"
        _clear_uid(uid)
        try:
            # Poll 1..3: camera connects and records unanswered IOCTLs up to threshold
            for i in range(coordinator.UNSUPPORTED_IOCTL_THRESHOLD):
                assert coordinator._consume_local_fetch_timeout(uid, False) == coordinator._INITIAL_DISCOVERY_TIMEOUT_S
                coordinator._record_ioctl_failure(uid, "mat_info", _UNANSWERED_ALIVE, now=100.0 + i)
            # Poll 4+: threshold reached (and attempt cap hit) -> normal timeout
            assert coordinator._consume_local_fetch_timeout(uid, False) == 20.0
            assert coordinator._consume_local_fetch_timeout(uid, True) == 40.0
        finally:
            _clear_uid(uid)

    def test_multiple_expired_marks_reprobe_at_most_one_per_poll(self):
        uid = "TEST_UID_STAGGERED_REPROBE"
        _clear_uid(uid)
        try:
            names = ["lightweight_status", "mat_info", "smart_temp_info", "connected_users", "lullaby_status"]
            for name in names:
                for i in range(coordinator.UNSUPPORTED_IOCTL_THRESHOLD):
                    coordinator._record_ioctl_failure(uid, name, _UNANSWERED_ALIVE, now=1000.0 + i)

            # All 5 marks expire together after the 6-hour cooldown
            after = 1002.0 + coordinator.UNSUPPORTED_IOCTL_REPROBE_SECONDS

            # Poll A: only the first expired IOCTL is released for re-probing; the other 4 stay skipped
            budget_a = [coordinator._MAX_REPROBES_PER_POLL]
            probed_a = [
                n for n in names if not coordinator._should_skip_ioctl(uid, n, now=after, reprobe_budget=budget_a)
            ]
            assert probed_a == ["lightweight_status"]
            # Simulate it still being unanswered -> refreshes its 6 h cooldown on 1 miss
            coordinator._record_ioctl_failure(uid, "lightweight_status", _UNANSWERED_ALIVE, now=after + 1.0)

            # Poll B: next expired IOCTL is released, and lightweight_status is skipped again
            budget_b = [coordinator._MAX_REPROBES_PER_POLL]
            probed_b = [
                n
                for n in names
                if not coordinator._should_skip_ioctl(uid, n, now=after + 60.0, reprobe_budget=budget_b)
            ]
            assert probed_b == ["mat_info"]
        finally:
            _clear_uid(uid)

    def test_settings_poll_with_pending_misses_gets_bounded_discovery_timeout(self):
        uid = "TEST_UID_SETTINGS_PENDING"
        _clear_uid(uid)
        try:
            # Polls 1..3: always-polled IOCTLs reach threshold, while cough_detect only ran on poll 1 (count=1)
            for i in range(coordinator.UNSUPPORTED_IOCTL_THRESHOLD):
                assert (
                    coordinator._consume_local_fetch_timeout(uid, False, fetch_settings=(i == 0))
                    == coordinator._INITIAL_DISCOVERY_TIMEOUT_S
                )
                coordinator._record_ioctl_failure(uid, "mat_info", _UNANSWERED_ALIVE, now=100.0 + i)
                if i == 0:
                    coordinator._record_ioctl_failure(uid, "cough_detect", _UNANSWERED_ALIVE, now=100.0)

            # Normal poll (fetch_settings=False) stays at 20 s
            assert coordinator._consume_local_fetch_timeout(uid, False, fetch_settings=False) == 20.0

            # Settings polls (fetch_settings=True) with pending cough_detect still get discovery room until marked
            for i in range(coordinator.UNSUPPORTED_IOCTL_THRESHOLD - 1):
                assert (
                    coordinator._consume_local_fetch_timeout(uid, False, fetch_settings=True)
                    == coordinator._INITIAL_DISCOVERY_TIMEOUT_S
                )
                coordinator._record_ioctl_failure(uid, "cough_detect", _UNANSWERED_ALIVE, now=200.0 + i)

            # Once cough_detect is marked unsupported, settings polls drop to 20 s too
            assert coordinator._consume_local_fetch_timeout(uid, False, fetch_settings=True) == 20.0
        finally:
            _clear_uid(uid)
