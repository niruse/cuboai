"""The speaker reads a song's title only from a real Spotify address.

A Spotify song plays from its YouTube match: the speaker reads the Spotify page's <title> and
searches it on YouTube. The check for "is this a Spotify link" was the text "spotify.com"
anywhere in the media id, and that id was then requested as it was. Now only an http(s) link
whose host is open.spotify.com is requested, always over https, and at most 512 KB is read.

Every test names the mutation it kills.
"""

from __future__ import annotations

import importlib.util
import sys
import time
import urllib.request
from pathlib import Path
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parent.parent

# playlists.py has no Home Assistant imports: load it on its own, so these run anywhere.
_spec = importlib.util.spec_from_file_location("cuboai_playlists_title", ROOT / "custom_components/cuboai/playlists.py")
pl = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(pl)

TRACK = "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC"
PAGE = b"<html><head><title>Twinkle Star - song and lyrics by The Sample Band | Spotify</title></head></html>"

NOT_SPOTIFY = [
    "file:///x#spotify.com",
    "file://open.spotify.com/etc/hostname",
    "ftp://open.spotify.com/track/x",
    "http://192.0.2.1/?spotify.com",
    "http://192.0.2.1/open.spotify.com/track/x",
    "https://spotify.com.example.test/track/x",
    "https://open.spotify.com.example.test/track/x",
    "https://example.test/#https://open.spotify.com/track/x",
    "https://open.spotify.com@example.test/track/x",
    "https://notopen.spotify.com/track/x",
    "open.spotify.com/track/x",
    "http://[spotify.com",
    "",
    None,
]


class _Resp:
    def __init__(self, body):
        self.body = body
        self.asked = None

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def read(self, n=-1):
        self.asked = n
        return self.body if n is None or n < 0 else self.body[:n]


@pytest.fixture
def web(monkeypatch):
    """urllib.request.urlopen stand-in: records every address asked for, answers with PAGE."""
    seen = SimpleNamespace(urls=[], resp=_Resp(PAGE))

    def _urlopen(req, *a, **kw):
        seen.urls.append(req.full_url if hasattr(req, "full_url") else str(req))
        return seen.resp

    monkeypatch.setattr(urllib.request, "urlopen", _urlopen)
    return seen


@pytest.mark.parametrize(
    ("url", "page"),
    [
        (TRACK, TRACK),
        (TRACK + "?si=abc", TRACK + "?si=abc"),
        ("https://open.spotify.com/intl-he/track/4uLU6hMCjMI75M1A2tKUQC", None),
        ("https://OPEN.Spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", TRACK),
        # Always asked over https, and a port or a fragment never reaches the request.
        ("http://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", TRACK),
        ("https://open.spotify.com:8443/track/4uLU6hMCjMI75M1A2tKUQC#x", TRACK),
        ("  " + TRACK + "  ", TRACK),
    ],
)
def test_a_real_spotify_link_is_accepted(url, page):
    """Kill: refuse everything (no Spotify song would play), or keep http / the port."""
    assert pl.spotify_page_url(url) == (page or url)


@pytest.mark.parametrize("url", NOT_SPOTIFY)
def test_text_that_only_mentions_spotify_is_refused(url):
    """Kill: the old substring check, a suffix check on the host, or no scheme check."""
    assert pl.spotify_page_url(url) is None


@pytest.mark.parametrize("url", NOT_SPOTIFY)
def test_nothing_is_requested_for_a_refused_link(web, url):
    """Kill: fetch first and check afterwards."""
    assert pl.spotify_title(url) is None
    assert web.urls == []


def test_the_title_of_a_real_link_is_read(web):
    """Kill: the lookup itself (a Spotify song would no longer find its YouTube match)."""
    assert pl.spotify_title(TRACK) == "Twinkle Star  The Sample Band"
    assert web.urls == [TRACK]


def test_the_read_is_capped(web):
    """A title past the cap is not found, and read() is asked for the cap, not for everything.

    Kill: read() with no limit."""
    web.resp = _Resp(b" " * pl.MAX_TITLE_PAGE + PAGE)
    assert pl.spotify_title(TRACK) is None
    assert web.resp.asked == pl.MAX_TITLE_PAGE


def test_a_page_without_a_title_gives_none(web):
    web.resp = _Resp(b"<html></html>")
    assert pl.spotify_title(TRACK) is None


# ---- the speaker (needs the Home Assistant stubs or the real package) ----


@pytest.fixture
def speaker(monkeypatch, tmp_path, web):
    pytest.importorskip("homeassistant")
    from custom_components.cuboai import media_player

    asked = []

    class YoutubeDL:
        def __init__(self, opts):
            self.opts = opts

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def extract_info(self, url, download=False):
            asked.append(url)
            if not url.startswith("ytsearch1:"):
                raise Exception("ERROR: Unsupported URL")
            return {"entries": [{"url": "https://rr1.googlevideo.com/song"}]}

    monkeypatch.setitem(sys.modules, "yt_dlp", SimpleNamespace(YoutubeDL=YoutubeDL))
    monkeypatch.setattr(time, "sleep", lambda s: None)
    monkeypatch.setattr(media_player, "_internal_base_url", lambda hass: "http://ha:8123")

    async def _job(fn, *a):
        return fn(*a)

    mp = object.__new__(media_player.CuboAIMediaPlayer)
    mp.hass = SimpleNamespace(
        data={"cuboai": {"youtube_cache_enabled": False}},
        config=SimpleNamespace(path=lambda *parts: str(tmp_path.joinpath(*parts))),
        async_add_executor_job=_job,
    )
    return mp, asked


async def test_the_speaker_resolves_a_spotify_song_through_its_title(speaker, web):
    """Kill: drop the title lookup from the speaker."""
    mp, asked = speaker
    assert await mp._extract_media_url(TRACK) == "https://rr1.googlevideo.com/song"
    assert web.urls == [TRACK]
    assert asked == ["ytsearch1:Twinkle Star  The Sample Band"]


@pytest.mark.parametrize(
    "media_id",
    ["file:///x#spotify.com", "http://192.0.2.1/?spotify.com", "https://spotify.com.example.test/track/x"],
)
async def test_the_speaker_requests_nothing_for_a_link_that_is_not_spotify(speaker, web, media_id):
    """The item is reported as not playable, as any link yt-dlp cannot use.

    Kill: request the media id as it is (the old code)."""
    mp, asked = speaker
    with pytest.raises(ValueError):
        await mp._extract_media_url(media_id)
    assert web.urls == []
