#!/usr/bin/env python3
"""PTS clock (Part B) — turn per-AU TUTK FRAMEINFO into a clean presentation timeline for a
timestamped container (MPEG-TS, MSE/fMP4). Raw Annex-B carries no timestamps, so MSE invents
them from arrival timing and underruns; this maps the camera's real per-frame `timestamp_ms`
to monotonic PTS so MSE plays along currentTime without stalling.

Design:
  • RELATIVE base: base = first valid timestamp_ms; pts_ms = timestamp_ms - base (small values,
    no huge epoch numbers). The base is settable/shareable so a second track (audio) can be added
    later on the SAME epoch for A/V sync — no single-track assumption baked in.
  • STRICT monotonicity: PTS always increases; on a regression/duplicate, clamp to last+min_delta
    (MSE rejects non-monotonic DTS).
  • INVALID timestamps (~10% of AUs carry garbage ts_ms; flagged ts_valid=False): do NOT use the
    garbage — interpolate pts = last + nominal, nominal = running median of recent VALID inter-frame
    deltas (seed ~77 ms ≈ 13 fps), scaled by the frame_no gap when frame_no is trustworthy.
  • NO reordering (refs=1, no B-frames) → DTS = PTS. A PTS-only PES is correct.
  • Keyframe comes from the FRAMEINFO flag (authoritative); cross-checked against the NAL type.
  • 90 kHz container clock: pts_90k = pts_ms*90; a 64-bit internal counter keeps the relative
    timeline well-defined for a 24/7 monitor; the muxer masks to the 33-bit PES field (natural wrap).
"""
import collections


def _median(xs):
    s = sorted(xs); n = len(s)
    if n == 0:
        return None
    return s[n // 2] if n % 2 else 0.5 * (s[n // 2 - 1] + s[n // 2])


class PTSClock:
    HZ = 90000                                  # MPEG-TS 90 kHz clock

    def __init__(self, nominal_ms=77.0, min_delta_ms=1.0, base_ms=None,
                 median_window=64, max_plausible_delta_ms=1000.0):
        self._base_ms = base_ms                 # shared epoch (None → auto-set on first valid ts)
        self._last_pts_ms = None                # last assigned RELATIVE pts (monotone, float ms, 64-bit-safe)
        self._nominal_seed = float(nominal_ms)
        self._min_delta_ms = float(min_delta_ms)
        self._max_delta_ms = float(max_plausible_delta_ms)
        self._deltas = collections.deque(maxlen=median_window)   # recent VALID inter-frame deltas
        self._prev_valid_ts = None              # previous AU's absolute valid timestamp_ms
        self._prev_frame_no = None
        # diagnostics
        self.n = 0; self.n_interp = 0; self.n_clamp = 0; self.n_kf_mismatch = 0

    # — base / nominal (shareable for A/V sync) —
    def set_base(self, base_ms):
        if self._base_ms is None:
            self._base_ms = base_ms
    def shift_base(self, delta_ms):
        """Move an already-set epoch by delta_ms. Only AVTimeline calls this, and it shifts
        BOTH tracks' clocks by the same delta so the inter-track offset is preserved."""
        if self._base_ms is not None:
            self._base_ms += int(delta_ms)
    @property
    def base_ms(self):
        return self._base_ms
    def nominal_ms(self):
        m = _median(self._deltas)
        return m if m is not None else self._nominal_seed

    def feed(self, *, timestamp_ms, ts_valid, is_keyframe, frame_no=None, nal_keyframe=None):
        """Assign timing to one AU. Returns dict: pts_ms, pts_90k, dts_90k, keyframe, interpolated."""
        self.n += 1
        valid = bool(ts_valid) and timestamp_ms is not None

        if valid:
            if self._base_ms is None:
                self._base_ms = int(timestamp_ms)        # relative base = first valid timestamp
            raw = float(timestamp_ms - self._base_ms)
            # fold this valid inter-frame delta into the running nominal (normalised by frame_no gap)
            if self._prev_valid_ts is not None:
                d = float(timestamp_ms - self._prev_valid_ts)
                if frame_no is not None and self._prev_frame_no is not None:
                    fg = frame_no - self._prev_frame_no
                    if 1 <= fg <= 8 and d > 0:
                        d = d / fg
                if 0 < d < self._max_delta_ms:
                    self._deltas.append(d)
            self._prev_valid_ts = int(timestamp_ms)
            self._prev_frame_no = frame_no
        else:
            # invalid/garbage timestamp → interpolate from the last PTS by the nominal step,
            # scaled by the frame_no gap when frame_no looks trustworthy.
            self.n_interp += 1
            step = self.nominal_ms()
            if frame_no is not None and self._prev_frame_no is not None:
                fg = frame_no - self._prev_frame_no
                if 1 <= fg <= 8:
                    step = self.nominal_ms() * fg
                    self._prev_frame_no = frame_no       # advance frame_no even when ts is garbage
            base_pts = self._last_pts_ms if self._last_pts_ms is not None else 0.0
            raw = base_pts + step

        # first AU whose ts is invalid → start the timeline at 0 (base sets on the first valid ts)
        if self._base_ms is None and self._last_pts_ms is None:
            raw = 0.0

        # strict monotonicity
        if self._last_pts_ms is None:
            pts_ms = max(0.0, raw)
        elif raw < self._last_pts_ms + self._min_delta_ms:
            pts_ms = self._last_pts_ms + self._min_delta_ms
            self.n_clamp += 1
        else:
            pts_ms = raw
        self._last_pts_ms = pts_ms

        kf = bool(is_keyframe)
        if nal_keyframe is not None and bool(nal_keyframe) != kf:
            self.n_kf_mismatch += 1

        pts_90k = int(round(pts_ms * 90.0))      # 64-bit internal; muxer masks to 33-bit PES field
        return {
            'pts_ms': pts_ms,
            'pts_90k': pts_90k,
            'dts_90k': pts_90k,                  # DTS = PTS (refs=1, no B-frames, no reordering)
            'keyframe': kf,
            'interpolated': not valid,
        }

    def stats(self):
        return dict(n=self.n, interpolated=self.n_interp, clamped=self.n_clamp,
                    kf_mismatch=self.n_kf_mismatch, base_ms=self._base_ms,
                    nominal_ms=round(self.nominal_ms(), 1))


class AudioTimeline:
    """Turn a per-AU audio FRAMEINFO into an ABSOLUTE monotonic ms timestamp on the camera's
    unix-epoch clock — to feed a PTSClock that SHARES video's base (A/V sync).

    The camera's audio ts is second-resolution (`ts_sec`, the SAME epoch as video) with a garbage
    sub-second field. An AAC-LC frame lasts exactly 1024 samples (64 ms @16 kHz), so every frame
    is stamped one frame after the last, and `ts_sec` is used only to CHECK that cadence: the
    first frame of each camera second must land within RESYNC_MS of that second, otherwise the
    timeline steps back onto it.

    It used to restart the count at every camera second. 15.625 frames do not fit in a second,
    so a second holds 15 or 16 of them and the step into the next second was 104 ms or 40 ms
    instead of 64. A player that trusts the timestamps (Apple's HLS player, WebKit MSE) hears
    that as a short dropout every few seconds (#141). The check keeps what the restart was for:
    lost frames or a camera clock step cannot build into lasting A/V drift, they are corrected
    in one step once they pass RESYNC_MS.
    """
    AAC_SAMPLES_PER_FRAME = 1024
    # How far the cadence may sit from the camera's second before it is stepped back onto it.
    # A healthy stream stays within one frame (64 ms); this leaves room for three lost frames
    # and for a jittery second boundary, and is the most audio can trail video.
    RESYNC_MS = 250.0

    def __init__(self, sample_rate=16000, samples_per_frame=AAC_SAMPLES_PER_FRAME):
        self._spf = samples_per_frame
        self._frame_ms = 1000.0 * samples_per_frame / float(sample_rate)
        self._cur_sec = None
        self._next_ms = None                    # timestamp the next frame gets
        self._locked = False                    # the cadence has been checked against a second
        self._started = False                   # the first second boundary has been seen
        self.n_resync = 0

    def timestamp_ms(self, ts_sec, sample_rate=None):
        """Absolute ms for an audio AU whose FRAMEINFO carries ts_sec (and optionally sample_rate)."""
        if sample_rate:
            self._frame_ms = 1000.0 * self._spf / float(sample_rate)
        sec_ms = ts_sec * 1000.0
        if self._next_ms is None:
            self._next_ms = sec_ms              # the stream may start mid-second; fixed below
        elif ts_sec != self._cur_sec:
            # The first frame of a camera second starts within one frame of that second, so
            # here — and only here — the cadence can be measured against the camera clock.
            err = self._next_ms - sec_ms
            # Until the first boundary the start may have been anywhere in its second, and
            # a step made after a gap may have landed mid-second too. So the boundary after
            # either is held to a single frame, and only then is the cadence trusted.
            slack = self.RESYNC_MS if self._locked else self._frame_ms
            if -slack <= err <= self._frame_ms + slack:
                self._locked = True
            else:
                self._next_ms = sec_ms
                self.n_resync += self._started
                self._locked = False
            self._started = True
        self._cur_sec = ts_sec
        ms = self._next_ms
        self._next_ms += self._frame_ms
        return ms

    def skip(self):
        """One frame went by without a usable ts_sec: it still took a frame's time."""
        if self._next_ms is not None:
            self._next_ms += self._frame_ms


class AVTimeline:
    """Shared-base A/V PTS assignment — the single source of truth used by BOTH the live MPEG-TS
    streamer (cuboai_stream_video.mux_timed_stream) and the .mp4 recorder (cuboai_pure.record_video),
    so a captured clip holds the same A/V sync the live stream proved (~0.2 ms/min drift).

    video(fi): PTS from the camera FRAMEINFO timestamp_ms (interpolated when absent).
    audio(fi): PTS from the audio ts_sec via AudioTimeline (even 64 ms steps, checked each second).
    Both clocks SHARE one base, seeded ONLY from a VALID timestamp (the ts_valid gate) — never from a
    garbage ts, so it can't reproduce the base-shift bug. Separate PTSClock instances keep each track's
    monotonic timeline independent while the shared epoch preserves the inter-track offset.
    Returns the PTSClock dict (pts_ms, pts_90k, keyframe, interpolated) for each AU.
    """
    # A camera-clock step across a reconnect larger than this is treated as a clock change
    # (reboot, NTP correction) rather than real elapsed time. Far above per-frame jitter,
    # far below any reboot.
    REBASE_TOLERANCE_MS = 2000.0

    def __init__(self, audio_nominal_ms=64.0, clock=None):
        import time
        self._v = PTSClock()
        self._a = PTSClock(nominal_ms=audio_nominal_ms)
        self._atl = AudioTimeline()
        self._base = None
        self._clock = clock or time.time         # injectable for tests
        self._last_wall = None                   # wall time of the last video AU
        self._disc = False                       # a discontinuity was announced; resolve on next valid ts
        self.n_rebase = 0

    def _ensure_base(self, ts_ms):
        if self._base is None:
            self._base = int(ts_ms)
            self._v.set_base(self._base)
            self._a.set_base(self._base)

    def mark_discontinuity(self):
        """Announce that the camera session was re-established (a gap of unknown length).

        Normally nothing changes: the shared base is kept, so the next video PTS jumps forward
        by exactly the real outage — a genuine gap that fMP4/MSE consumers handle. The one case
        that needs help is a camera whose clock stepped (rebooted, NTP corrected) while we were
        away: its timestamps would land BEHIND the last PTS and the strict-monotonic clamp
        would then advance the timeline by +1 ms per frame forever — video at ~1/77 speed —
        or, for a forward step, jump hours ahead. So on the first valid video timestamp after
        this mark, compare where the camera clock says we are with where wall time says we
        should be; if they disagree by more than REBASE_TOLERANCE_MS, shift the SHARED base so
        PTS continues from last + real elapsed time. Both clocks shift together, so A/V sync
        is preserved.
        """
        self._disc = True

    def _maybe_rebase(self, ts_ms):
        if not self._disc:
            return
        self._disc = False
        if self._base is None or self._v._last_pts_ms is None or self._last_wall is None:
            return
        raw = float(ts_ms - self._base)
        expected = self._v._last_pts_ms + (self._clock() - self._last_wall) * 1000.0
        delta = raw - expected
        if abs(delta) > self.REBASE_TOLERANCE_MS:
            d = int(round(delta))
            self._base += d
            self._v.shift_base(d)
            self._a.shift_base(d)
            self.n_rebase += 1

    def video(self, fi, nal_keyframe=None):
        if fi is not None:
            if fi.get('ts_valid'):                       # only a VALID ts seeds the shared base
                self._ensure_base(fi['timestamp_ms'])
                self._maybe_rebase(fi['timestamp_ms'])
            r = self._v.feed(timestamp_ms=fi['timestamp_ms'], ts_valid=fi.get('ts_valid', False),
                             is_keyframe=fi.get('is_keyframe', False), frame_no=fi.get('frame_no'),
                             nal_keyframe=nal_keyframe)
        else:
            r = self._v.feed(timestamp_ms=None, ts_valid=False, is_keyframe=bool(nal_keyframe),
                             nal_keyframe=nal_keyframe)
        self._last_wall = self._clock()
        return r

    def audio(self, fi):
        if fi is not None and fi.get('ts_valid'):
            self._ensure_base(fi['ts_sec'] * 1000)
            ms = self._atl.timestamp_ms(fi['ts_sec'], fi.get('sample_rate'))
            return self._a.feed(timestamp_ms=ms, ts_valid=True, is_keyframe=True)
        self._atl.skip()                         # keep the cadence in step with the PTS below
        return self._a.feed(timestamp_ms=None, ts_valid=False, is_keyframe=True)

    def stats(self):
        d = self._v.stats()
        d['rebase'] = self.n_rebase
        d['audio_resync'] = self._atl.n_resync
        return d


# ── self-test (unit tests for the edge cases) ──────────────────────────────────
if __name__ == '__main__':
    def feed_seq(clock, seq):
        """seq items: (timestamp_ms, ts_valid, is_keyframe[, frame_no])"""
        out = []
        for it in seq:
            ts, v, kf = it[0], it[1], it[2]
            fn = it[3] if len(it) > 3 else None
            out.append(clock.feed(timestamp_ms=ts, ts_valid=v, is_keyframe=kf, frame_no=fn))
        return out

    # 1) relative base + steady cadence
    c = PTSClock()
    r = feed_seq(c, [(1780922252778, True, True, 100),
                     (1780922252845, True, False, 101),
                     (1780922252912, True, False, 102),
                     (1780922252978, True, False, 103)])
    assert r[0]['pts_ms'] == 0.0, r[0]
    assert [round(x['pts_ms']) for x in r] == [0, 67, 134, 200], r
    assert all(x['dts_90k'] == x['pts_90k'] for x in r)
    assert r[0]['pts_90k'] == 0 and r[1]['pts_90k'] == round(67 * 90)
    assert r[0]['keyframe'] and not r[1]['keyframe']
    print("1 relative base + cadence + DTS=PTS + kf: OK", [round(x['pts_ms']) for x in r])

    # 2) regression / duplicate → clamp to last + min_delta (strict monotonic)
    c = PTSClock(min_delta_ms=1.0)
    r = feed_seq(c, [(1000000, True, True), (1000077, True, False),
                     (1000077, True, False),    # duplicate ts
                     (1000050, True, False)])   # backward ts
    pts = [x['pts_ms'] for x in r]
    assert all(pts[i] < pts[i+1] for i in range(len(pts)-1)), pts
    assert c.n_clamp == 2, c.stats()
    print("2 monotonic clamp on dup/regression: OK", pts, "clamped=", c.n_clamp)

    # 3) invalid ts (~10%) → interpolate by running-median nominal, stays monotonic
    c = PTSClock(nominal_ms=77.0)
    seq = [(1000000, True, True, 0)]
    for i in range(1, 30):
        if i % 7 == 0:        # ~14% garbage timestamps
            seq.append((999999999, False, False, i))      # garbage ts, ts_valid False
        else:
            seq.append((1000000 + i * 66, True, False, i))  # real ~66ms cadence
    r = feed_seq(c, seq)
    pts = [x['pts_ms'] for x in r]
    assert all(pts[i] < pts[i+1] for i in range(len(pts)-1)), ("non-monotonic", pts)
    interp = [i for i, x in enumerate(r) if x['interpolated']]
    assert interp == [7, 14, 21, 28], interp
    # interpolated steps should be ~nominal (≈66 once the median learns the real cadence)
    for i in interp:
        step = pts[i] - pts[i-1]
        assert 50 < step < 90, (i, step)
    assert 60 <= c.nominal_ms() <= 70, c.nominal_ms()   # learned ≈66ms from valid deltas
    print("3 invalid-ts interpolation (monotonic, nominal learned):", c.stats())

    # 4) frame_no-scaled interpolation: a gap of 2 frames → ~2× step
    c = PTSClock(nominal_ms=66.0)
    r = feed_seq(c, [(1000000, True, True, 0), (1000066, True, False, 1),
                     (0, False, False, 3)])   # invalid ts, frame_no jumped by 2
    step = r[2]['pts_ms'] - r[1]['pts_ms']
    assert 120 < step < 140, ("frame_no-scaled step", step)
    print("4 frame_no-scaled interpolation (~2x):", round(step), "ms OK")

    # 5) 90kHz + 33-bit-mask sanity (muxer masks; clock stays 64-bit)
    c = PTSClock(base_ms=0)
    x = c.feed(timestamp_ms=100000000, ts_valid=True, is_keyframe=True)   # 100000 s
    assert x['pts_90k'] == 100000000 * 90
    assert (x['pts_90k'] & 0x1FFFFFFFF) != x['pts_90k']   # exceeds 33 bits → muxer wraps
    print("5 90kHz + 33-bit wrap awareness: OK pts_90k=", x['pts_90k'])

    # 6) multi-track shared base (A/V sync groundwork)
    base = 1780922252778
    v = PTSClock(base_ms=base); a = PTSClock(base_ms=base)
    rv = v.feed(timestamp_ms=base + 0,   ts_valid=True, is_keyframe=True)
    ra = a.feed(timestamp_ms=base + 10,  ts_valid=True, is_keyframe=True)
    assert rv['pts_ms'] == 0.0 and ra['pts_ms'] == 10.0   # same epoch → comparable timelines
    print("6 multi-track shared base: OK (video=0, audio=+10ms on same epoch)")

    # 7) AudioTimeline: 64ms AAC cadence; the first second boundary fixes a mid-second start
    at = AudioTimeline(sample_rate=16000)
    ms = [at.timestamp_ms(1000) for _ in range(5)]
    assert ms == [1000000.0, 1000064.0, 1000128.0, 1000192.0, 1000256.0], ms
    ms2 = [at.timestamp_ms(1001) for _ in range(2)]
    assert ms2 == [1001000.0, 1001064.0], ms2          # anchored to the first full camera second
    print("7 AudioTimeline cadence + first-boundary anchor: OK", ms[:3], "→", ms2[:2])

    # 8) once anchored, every step is one frame: no 40/104 ms step at a second boundary (#141)
    at = AudioTimeline(sample_rate=16000)
    at.timestamp_ms(999)
    seq = [at.timestamp_ms(1000 + int(k * 64 // 1000)) for k in range(1000)]
    steps = {round(b - a, 6) for a, b in zip(seq, seq[1:])}
    assert steps == {64.0} and at.n_resync == 0, (steps, at.n_resync)
    print("8 AudioTimeline even 64 ms steps across second boundaries: OK")

    # 9) audio through a SHARED-base PTSClock → monotonic PTS, A/V inter-track offset preserved
    base = 1780954281000                                 # audio's first ts (ms), shared epoch
    cv = PTSClock(); ca = PTSClock(nominal_ms=64.0)
    cv.set_base(base); ca.set_base(base)
    at = AudioTimeline(sample_rate=16000)
    ra0 = ca.feed(timestamp_ms=at.timestamp_ms(1780954281), ts_valid=True, is_keyframe=True)
    rv0 = cv.feed(timestamp_ms=1780954282000, ts_valid=True, is_keyframe=True)   # video +1s
    ra1 = ca.feed(timestamp_ms=at.timestamp_ms(1780954281), ts_valid=True, is_keyframe=True)
    assert ra0['pts_ms'] == 0.0 and rv0['pts_ms'] == 1000.0 and ra1['pts_ms'] == 64.0, (ra0, rv0, ra1)
    print("9 audio on shared base: OK (audio 0/64ms, video +1000ms — A/V offset preserved)")

    # 10) audio garbage-ts (lost trailer → ts_valid False) interpolates at the nominal cadence
    ca = PTSClock(base_ms=base, nominal_ms=64.0)
    r0 = ca.feed(timestamp_ms=base, ts_valid=True, is_keyframe=True)
    r1 = ca.feed(timestamp_ms=None, ts_valid=False, is_keyframe=True)            # no trailer → interp
    assert r1['interpolated'] and r1['pts_ms'] > r0['pts_ms'] and 50 < (r1['pts_ms'] - r0['pts_ms']) < 90
    print("10 audio garbage-ts interpolation: OK (interp step ~64ms, monotonic)")

    # 11) AVTimeline: ts_valid gate (a GARBAGE ts must NOT seed the base — the bug#1 guard) +
    #     shared-base A/V offset + audio re-anchor cadence
    av = AVTimeline()
    v0 = av.video({'timestamp_ms': 9_999_999_999, 'ts_valid': False, 'is_keyframe': True,
                   'frame_no': 0}, nal_keyframe=True)
    assert v0['pts_ms'] == 0.0 and av._base is None, ("garbage ts must not seed base", v0, av._base)
    a0 = av.audio({'ts_sec': 1780000000, 'ts_valid': True, 'sample_rate': 16000})   # seeds the base
    a1 = av.audio({'ts_sec': 1780000000, 'ts_valid': True, 'sample_rate': 16000})
    assert av._base == 1780000000000 and a0['pts_ms'] == 0.0 and a1['pts_ms'] == 64.0, (av._base, a0, a1)
    v1 = av.video({'timestamp_ms': 1780000001000, 'ts_valid': True, 'is_keyframe': True, 'frame_no': 5})
    assert v1['pts_ms'] == 1000.0, v1            # video +1s on the SAME epoch → A/V offset preserved
    print("11 AVTimeline: ts_valid base-gate (no garbage shift) + shared-base A/V offset: OK")

    print("\nALL PTSClock UNIT TESTS PASS")
