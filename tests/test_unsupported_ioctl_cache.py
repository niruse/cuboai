"""Tests for per-camera unsupported IOCTL caching in the coordinator.

Older CuboAi firmware (e.g. 1.0.1761) does not implement several newer IOCTLs
and leaves them unanswered while keeping the session alive. Caching those
per-UID prevents repeated multi-second retries from pushing polls past the
coordinator's local fetch timeout.
"""

from custom_components.cuboai import coordinator


class TestUnsupportedIoctlCache:
    def test_unanswered_ioctl_error_is_cached(self):
        unsupported: set[str] = set()
        err = RuntimeError("IOCTL 0x0994 failed after retries: no response to IOCTL 0x0994 (session alive)")
        coordinator._record_if_unsupported(unsupported, "cough_detect", err)
        assert "cough_detect" in unsupported

    def test_transient_error_is_not_cached(self):
        unsupported: set[str] = set()
        coordinator._record_if_unsupported(unsupported, "cough_detect", TimeoutError("socket timed out"))
        coordinator._record_if_unsupported(unsupported, "wifi", OSError("network unreachable"))
        assert unsupported == set()

    def test_first_poll_gets_discovery_timeout_then_normal_timeout(self):
        uid = "TEST_UID_IOCTL_TIMEOUT"
        coordinator._UNSUPPORTED_IOCTLS.pop(uid, None)
        try:
            assert coordinator._local_fetch_timeout(uid, False) == coordinator._INITIAL_DISCOVERY_TIMEOUT_S
            assert coordinator._local_fetch_timeout(uid, True) == coordinator._INITIAL_DISCOVERY_TIMEOUT_S

            coordinator._UNSUPPORTED_IOCTLS[uid] = set()
            assert coordinator._local_fetch_timeout(uid, False) == 20.0
            assert coordinator._local_fetch_timeout(uid, True) == 40.0
        finally:
            coordinator._UNSUPPORTED_IOCTLS.pop(uid, None)
