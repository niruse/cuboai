"""A download that did not finish is never served from the song cache.

With "cache YouTube songs" on, a song is looked up in www/cuboai_cache by the hash of its link.
yt-dlp writes "<hash>.webm.part" (and sometimes "<hash>.webm.ytdl") while it downloads. When the
download was cut (a restart, a network drop) that file stayed, the lookup took it for the song and
handed the camera "/local/cuboai_cache/<hash>.part", an address that does not exist, on every play
until the cache was cleared. The lookup now skips unfinished files, so the song is downloaded again.

Every test names the mutation it kills.
"""

import hashlib
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

pytest.importorskip("homeassistant")

from custom_components.cuboai import media_player  # noqa: E402

SONG = "https://www.youtube.com/watch?v=abcdefghijk"
HASH = hashlib.md5(SONG.encode()).hexdigest()
CACHED = f"http://ha:8123/local/cuboai_cache/{HASH}.webm"


class _FakeYtDlp:
    """yt_dlp stand-in: a download writes the finished file, as the real one does."""

    def __init__(self, writes=True):
        self.calls = 0
        fake = self

        class YoutubeDL:
            def __init__(self, opts):
                self.opts = opts

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

            def extract_info(self, url, download=False):
                fake.calls += 1
                if download and writes:
                    Path(self.opts["outtmpl"].replace("%(ext)s", "webm")).write_bytes(b"song")
                return {"url": "https://rr1.googlevideo.com/stream"}

        self.YoutubeDL = YoutubeDL


@pytest.fixture
def cache_dir(tmp_path):
    path = tmp_path / "www" / "cuboai_cache"
    path.mkdir(parents=True)
    return path


@pytest.fixture
def rig(monkeypatch, tmp_path):
    def _make(writes=True):
        fake = _FakeYtDlp(writes)
        monkeypatch.setitem(sys.modules, "yt_dlp", fake)
        monkeypatch.setattr(media_player, "_internal_base_url", lambda hass: "http://ha:8123")

        async def _job(fn, *a):
            return fn(*a)

        mp = object.__new__(media_player.CuboAIMediaPlayer)
        mp.hass = SimpleNamespace(
            data={"cuboai": {"youtube_cache_enabled": True}},
            config=SimpleNamespace(path=lambda *parts: str(tmp_path.joinpath(*parts))),
            async_add_executor_job=_job,
        )
        return mp, fake

    return _make


@pytest.mark.parametrize("leftover", [".webm.part", ".webm.ytdl", ".f251.webm.part", ".tmp"])
def test_an_unfinished_download_is_not_a_cached_song(cache_dir, leftover):
    """Kill: take the first file that starts with the hash."""
    (cache_dir / f"{HASH}{leftover}").write_bytes(b"half")
    assert media_player._cached_song_name(str(cache_dir), HASH) is None


def test_the_finished_file_wins_over_a_leftover(cache_dir):
    """Kill: give up as soon as an unfinished file is seen."""
    (cache_dir / f"{HASH}.m4a.part").write_bytes(b"half")
    (cache_dir / f"{HASH}.webm").write_bytes(b"song")
    (cache_dir / f"{HASH}.webm.ytdl").write_bytes(b"{}")
    assert media_player._cached_song_name(str(cache_dir), HASH) == f"{HASH}.webm"


def test_another_song_and_a_missing_folder_are_not_a_hit(cache_dir, tmp_path):
    (cache_dir / "0123456789abcdef0123456789abcdef.webm").write_bytes(b"other")
    assert media_player._cached_song_name(str(cache_dir), HASH) is None
    assert media_player._cached_song_name(str(tmp_path / "missing"), HASH) is None


async def test_a_cut_download_is_downloaded_again_not_served(rig, cache_dir):
    """The bug itself. Kill: the cache lookup before the download accepts a ".part" file."""
    (cache_dir / f"{HASH}.webm.part").write_bytes(b"half")
    mp, fake = rig()
    assert await mp._extract_media_url(SONG) == CACHED
    assert fake.calls == 1


async def test_a_download_that_leaves_only_a_part_file_is_streamed(rig, cache_dir):
    """Kill: the lookup after the download accepts a ".part" file."""
    (cache_dir / f"{HASH}.webm.part").write_bytes(b"half")
    mp, fake = rig(writes=False)
    assert await mp._extract_media_url(SONG) == "https://rr1.googlevideo.com/stream"


async def test_a_finished_song_is_served_from_the_cache_without_a_download(rig, cache_dir):
    """Kill: the cache never hits."""
    (cache_dir / f"{HASH}.webm").write_bytes(b"song")
    mp, fake = rig()
    assert await mp._extract_media_url(SONG) == CACHED
    assert fake.calls == 0
