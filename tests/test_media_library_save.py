"""The music library file survives an interrupted save and an unreadable file.

The custom songs and playlists exist only in `.storage/cuboai_media.json`. A save
must never leave that file empty or cut off, and a file that cannot be read must
be kept aside instead of being overwritten by the next save.
"""

import json
import os
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from custom_components.cuboai import media_library
from custom_components.cuboai.media_library import CuboMediaLibrary

SONGS = [{"title": "Lullaby one", "url": "https://example.com/one.mp3"}]
PLAYLISTS = [{"name": "Night", "songs": ["Lullaby one"]}]


def _library(tmp_path) -> CuboMediaLibrary:
    hass = SimpleNamespace(
        config=SimpleNamespace(path=lambda *parts: os.path.join(str(tmp_path), *parts)),
        loop=MagicMock(),
        data={},
    )
    os.makedirs(tmp_path / ".storage", exist_ok=True)
    return CuboMediaLibrary(hass)


def _stored(tmp_path):
    return tmp_path / ".storage" / "cuboai_media.json"


def _names(tmp_path):
    return sorted(os.listdir(tmp_path / ".storage"))


def test_save_round_trips_and_leaves_no_temporary_file(tmp_path):
    library = _library(tmp_path)
    library.update_custom_songs(SONGS)
    library.update_playlists(PLAYLISTS)
    library.update_settings({"cam": {"shuffle": True}})

    assert _names(tmp_path) == ["cuboai_media.json"]

    reloaded = _library(tmp_path)
    reloaded._load()
    assert reloaded.get_data() == {
        "custom_songs": SONGS,
        "playlists": PLAYLISTS,
        "settings": {"cam": {"shuffle": True}},
    }


def test_interrupted_save_keeps_the_previous_library(tmp_path, monkeypatch):
    library = _library(tmp_path)
    library.update_custom_songs(SONGS)
    before = _stored(tmp_path).read_bytes()

    def cut_off(data, f, **kwargs):
        f.write('{"custom_songs": [{"title": "Lull')
        raise OSError("No space left on device")

    monkeypatch.setattr(media_library.json, "dump", cut_off)
    library.update_custom_songs(SONGS + [{"title": "Lullaby two", "url": "https://example.com/two.mp3"}])
    monkeypatch.undo()

    assert _stored(tmp_path).read_bytes() == before
    assert _names(tmp_path) == ["cuboai_media.json"]

    reloaded = _library(tmp_path)
    reloaded._load()
    assert reloaded.get_data()["custom_songs"] == SONGS


def test_failed_move_keeps_the_previous_library(tmp_path, monkeypatch):
    library = _library(tmp_path)
    library.update_custom_songs(SONGS)
    before = _stored(tmp_path).read_bytes()

    def refuse(src, dst):
        raise OSError("Read-only file system")

    monkeypatch.setattr(media_library.os, "replace", refuse)
    library.update_playlists(PLAYLISTS)
    monkeypatch.undo()

    assert _stored(tmp_path).read_bytes() == before
    assert _names(tmp_path) == ["cuboai_media.json"]


@pytest.mark.parametrize(
    "content",
    ["[]", '{"custom_songs": [{"title": "Lull', "", '"text"', "null"],
    ids=["list", "cut-off", "empty", "string", "null"],
)
def test_unreadable_file_loads_as_default_and_is_kept_aside(tmp_path, content):
    _stored(tmp_path).parent.mkdir(parents=True, exist_ok=True)
    _stored(tmp_path).write_text(content, encoding="utf-8")

    library = _library(tmp_path)
    library._load()

    assert library.get_data() == {"custom_songs": [], "playlists": [], "settings": {}}
    corrupt = tmp_path / ".storage" / "cuboai_media.json.corrupt"
    assert corrupt.read_text(encoding="utf-8") == content
    # The unreadable file itself is copied, never removed.
    assert _stored(tmp_path).read_text(encoding="utf-8") == content

    library.update_custom_songs(SONGS)
    assert json.loads(_stored(tmp_path).read_text(encoding="utf-8"))["custom_songs"] == SONGS
    assert corrupt.read_text(encoding="utf-8") == content


def test_file_missing_keys_loads_with_defaults(tmp_path):
    _stored(tmp_path).parent.mkdir(parents=True, exist_ok=True)
    _stored(tmp_path).write_text(json.dumps({"custom_songs": SONGS}), encoding="utf-8")

    library = _library(tmp_path)
    library._load()

    assert library.get_data() == {"custom_songs": SONGS, "playlists": [], "settings": {}}
    assert _names(tmp_path) == ["cuboai_media.json"]


def test_missing_file_loads_as_default_without_a_copy(tmp_path):
    library = _library(tmp_path)
    library._load()

    assert library.get_data() == {"custom_songs": [], "playlists": [], "settings": {}}
    assert _names(tmp_path) == []
