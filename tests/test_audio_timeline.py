"""Audio timestamps advance by exactly one AAC frame (issue #141).

The camera stamps audio with whole seconds only. The timeline used to restart
its frame count at every camera second, and since 15.625 frames of 64 ms do not
fit in a second, the step into the next second was 104 ms or 40 ms. Apple's HLS
player and WebKit MSE trust the timestamps and answered with a short audio
dropout every few seconds.

Pinned here: even 64 ms steps across second boundaries, and the things the
restart was there for -- a mid-second start, lost frames, a camera clock step
and a reconnect gap must not leave audio drifting away from video.
"""

import os
import sys

_TUTK = os.path.join(os.path.dirname(__file__), "..", "custom_components", "cuboai", "tutk")
sys.path.insert(0, os.path.abspath(_TUTK))

import cuboai_pts as P  # noqa: E402

FRAME = 64.0
T0 = 1_780_000_000          # a made-up camera second


def camera(n, start_ms=0.0, lose=()):
    """ts_sec of n consecutive 64 ms frames; the first starts start_ms into second T0."""
    return [T0 + int((start_ms + k * FRAME) // 1000) for k in range(n) if k not in lose]


def steps(values):
    return [round(b - a, 6) for a, b in zip(values, values[1:])]


def test_every_step_is_one_frame_across_second_boundaries():
    """Kill: the count restarting at each second (steps of 40 and 104 ms)."""
    at = P.AudioTimeline()
    out = [at.timestamp_ms(s) for s in camera(4000, start_ms=0.0)]      # ~4 minutes
    assert set(steps(out)) == {FRAME}
    assert at.n_resync == 0


def test_a_start_in_the_middle_of_a_second_is_fixed_once():
    """The first frame's place inside its second is unknown until the second turns."""
    at = P.AudioTimeline()
    out = [at.timestamp_ms(s) for s in camera(500, start_ms=700.0)]
    turn = next(i for i, s in enumerate(camera(500, start_ms=700.0)) if s == T0 + 1)
    assert out[turn] == (T0 + 1) * 1000.0
    assert set(steps(out[turn:])) == {FRAME}                # even from there on
    assert at.n_resync == 0                                  # the first fix is not a resync


def test_the_timeline_stays_on_the_camera_clock():
    """A frame's timestamp never leaves the second the camera stamped it with by more than a frame."""
    at = P.AudioTimeline()
    secs = camera(4000, start_ms=300.0)
    out = [at.timestamp_ms(s) for s in secs]
    first_full = secs.index(T0 + 1)
    for s, ms in list(zip(secs, out))[first_full:]:
        assert -FRAME <= ms - s * 1000.0 < 1000.0 + FRAME


def test_a_few_lost_frames_do_not_step_the_timeline():
    """One lost frame is 64 ms late audio, not a reason for an audible step."""
    at = P.AudioTimeline()
    out = [at.timestamp_ms(s) for s in camera(600, lose={100, 300})]
    assert set(steps(out)) == {FRAME}
    assert at.n_resync == 0


def test_many_lost_frames_are_corrected_in_one_step():
    """Kill: a free-running count that lets audio fall behind video for ever.

    The step lands on a second whose start was lost, so the second after it may
    correct once more; after that the cadence is even again.
    """
    at = P.AudioTimeline()
    secs = camera(900, lose=set(range(100, 120)))            # 1.28 s of audio lost
    out = [at.timestamp_ms(s) for s in secs]
    assert 1 <= at.n_resync <= 2
    for s, ms in list(zip(secs, out))[-200:]:
        assert -FRAME <= ms - s * 1000.0 < 1000.0 + FRAME   # back on the camera clock
    assert set(steps(out[-200:])) == {FRAME}


def test_a_camera_clock_step_is_followed():
    at = P.AudioTimeline()
    for s in camera(100):
        at.timestamp_ms(s)
    later = T0 + 3600                                        # the clock jumped an hour ahead
    assert at.timestamp_ms(later) == later * 1000.0
    earlier = T0 + 60                                        # and back again
    assert at.timestamp_ms(earlier) == earlier * 1000.0
    assert at.n_resync == 2


def test_audio_pts_through_the_shared_timeline_is_even():
    """What the muxer writes: the PTS of the audio track itself."""
    tl = P.AVTimeline()
    pts = [tl.audio({"ts_sec": s, "ts_valid": True, "sample_rate": 16000})["pts_ms"]
           for s in camera(2000, start_ms=0.0)]
    assert set(steps(pts)) == {FRAME}
    assert tl._a.n_clamp == 0


def test_a_frame_without_a_timestamp_keeps_the_cadence():
    """Kill: the frame after an unstamped one landing on top of it (a 1 ms step)."""
    tl = P.AVTimeline()
    secs = camera(200)
    pts = []
    for k, s in enumerate(secs):
        fi = None if k in (50, 51, 120) else {"ts_sec": s, "ts_valid": True}
        pts.append(tl.audio(fi)["pts_ms"])
    assert set(steps(pts)) == {FRAME}
    assert tl._a.n_clamp == 0
    assert tl.stats()["audio_resync"] == 0
