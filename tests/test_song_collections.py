"""Built-in song collections in the card: the list is well-formed, the card is in sync with it,
and the card's filter shows the right songs per style and language."""

from __future__ import annotations

import importlib.util
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "tools" / "song_collections.json"
CARD = ROOT / "custom_components" / "cuboai" / "www" / "cuboai-card.js"
STYLES = {"sleep", "morning", "baby", "calm", "noise"}
SUNG = {"sleep", "morning", "baby"}
LANGS = {"he", "en", "ru"}


def _songs():
    return json.loads(SRC.read_text(encoding="utf-8"))["songs"]


def _gen():
    spec = importlib.util.spec_from_file_location("gen_song_collections", ROOT / "tools" / "gen_song_collections.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_every_entry_is_complete_and_unique():
    songs = _songs()
    ids = [s["id"] for s in songs]
    assert len(ids) == len(set(ids)), "a video appears twice"
    for s in songs:
        assert re.fullmatch(r"[A-Za-z0-9_-]{11}", s["id"]), s
        assert s["category"] in STYLES, s
        assert s["lang"] in LANGS | {"any"}, s
        assert s["name"].strip() and s["title"].strip() and s["channel"].strip(), s
        assert isinstance(s["seconds"], int) and 30 <= s["seconds"] <= 4 * 3600, s
        # sung songs are single songs, instrumental ones carry no language
        assert (s["lang"] == "any") == (s["category"] not in SUNG), s
        if s["category"] in SUNG:
            assert s["seconds"] <= 15 * 60, s


def test_each_language_has_every_sung_style_and_there_are_five_styles():
    songs = _songs()
    assert {s["category"] for s in songs} == STYLES
    for lang in LANGS:
        for style in SUNG:
            n = sum(1 for s in songs if s["lang"] == lang and s["category"] == style)
            assert n >= 4, f"{lang}/{style} has only {n} songs"
    for style in STYLES - SUNG:
        assert sum(1 for s in songs if s["category"] == style) >= 4, style


def test_card_is_in_sync_with_the_list():
    gen = _gen()
    raw = CARD.read_bytes().decode("utf-8")
    assert gen.build(raw, _songs()) == raw, "run python tools/gen_song_collections.py"


def test_collections_option_and_section_are_wired():
    src = CARD.read_text(encoding="utf-8")
    assert '<option value="collections">' in src
    assert "lullabiesHtml + collectionsHtml + customSongsHtml" in src
    assert 'filter === "collections") matchesCategory = false' in src
    # "Play all" plays exactly the songs the view shows, through the helper
    assert "this._collectionVisibleUrls = songs.map(s => cuboaiYoutubeUrl(s.id));" in src
    assert "cuboaiPlayAllCalls(this._speakerEntityId, this._collectionVisibleUrls || [], this._shuffleMode)" in src
    assert 'id="collectionPlayAllBtn"' in src


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_play_all_queues_every_shown_song_in_node():
    src = CARD.read_text(encoding="utf-8")
    block = src[src.index("// BEGIN CUBOAI_SONG_COLLECTIONS") : src.index("function cuboaiFindCameraState")]
    js = (
        block
        + """
const urls = ['u1', 'u2', 'u3', 'u4'];
const plain = cuboaiPlayAllCalls('media_player.x', urls, false);
let seq = [0.9, 0.1, 0.5]; let k = 0;
const shuffled = cuboaiPlayAllCalls('media_player.x', urls, true, () => seq[k++ % seq.length]);
console.log(JSON.stringify({
  plain, shuffledIds: shuffled.map(c => c.media_content_id),
  shuffledEnq: shuffled.map(c => c.enqueue),
  empty: cuboaiPlayAllCalls('media_player.x', [], true),
  untouched: urls.join(','),
}));
"""
    )
    out = subprocess.run(["node", "-"], input=js, capture_output=True, text=True, encoding="utf-8", check=True)
    r = json.loads(out.stdout)
    assert [c["media_content_id"] for c in r["plain"]] == ["u1", "u2", "u3", "u4"]
    assert [c["enqueue"] for c in r["plain"]] == ["replace", "add", "add", "add"]
    assert all(c["entity_id"] == "media_player.x" and c["media_content_type"] == "music" for c in r["plain"])
    assert sorted(r["shuffledIds"]) == ["u1", "u2", "u3", "u4"] and r["shuffledIds"] != ["u1", "u2", "u3", "u4"]
    assert r["shuffledEnq"] == ["replace", "add", "add", "add"]
    assert r["empty"] == [] and r["untouched"] == "u1,u2,u3,u4"


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_filter_by_style_language_and_search_in_node():
    src = CARD.read_text(encoding="utf-8")
    start = src.index("// BEGIN CUBOAI_SONG_COLLECTIONS")
    end = src.index("function cuboaiFindCameraState")
    block = src[start:end]
    js = (
        block
        + """
const L = [
  {lang:'he', category:'sleep', name:'נומי נומי', id:'aaaaaaaaaaa', seconds:120},
  {lang:'en', category:'sleep', name:'Twinkle', id:'bbbbbbbbbbb', seconds:120},
  {lang:'ru', category:'morning', name:'Зарядка', id:'ccccccccccc', seconds:120},
  {lang:'any', category:'sleep', name:'Music box', id:'ddddddddddd', seconds:1200},
];
const names = (a) => a.map(s => s.name).join('|');
console.log(JSON.stringify({
  heSleep: names(cuboaiCollectionSongs(L, 'sleep', 'he', '')),
  allSleep: names(cuboaiCollectionSongs(L, 'sleep', 'all', '')),
  ruSleep: names(cuboaiCollectionSongs(L, 'sleep', 'ru', '')),
  search: names(cuboaiCollectionSongs(L, 'sleep', 'all', 'TWINK')),
  ruMorning: names(cuboaiCollectionSongs(L, 'morning', 'ru', '')),
  uiHe: cuboaiUiLang({locale: {language: 'he'}}),
  uiRu: cuboaiUiLang({language: 'ru-RU'}),
  uiDe: cuboaiUiLang({locale: {language: 'de'}}),
  uiEn: cuboaiUiLang({locale: {language: 'fr'}}),
  url: cuboaiYoutubeUrl('aaaaaaaaaaa'),
  styles: CUBOAI_SONG_STYLES.length,
}));
const cfg = (c) => cuboaiCollectionConfig(c);
const vis = (c, style, lang) => names(cuboaiVisibleSongs(L, cfg(c), style, lang, ''));
console.log(JSON.stringify({
  dflt: cfg(undefined),
  hidden: cfg({show_song_collections: false}).show,
  hiddenStr: cfg({show_song_collections: 'false'}).show,
  noStyles: cfg({song_styles: []}).show,
  onlyHe: cfg({song_languages: ['he']}),
  csv: cfg({song_languages: 'ru, EN', song_styles: 'calm,bogus,sleep'}),
  defaults: cfg({default_song_style: 'noise', default_song_language: 'ru'}),
  badDefaults: cfg({song_styles: ['calm'], default_song_style: 'sleep', default_song_language: 'xx'}),
  visHeAll: vis({song_languages: ['he']}, 'sleep', 'all'),
  visNoLangs: vis({song_languages: []}, 'sleep', 'all'),
  visStyleOff: vis({song_styles: ['morning']}, 'sleep', 'all'),
  visHidden: vis({show_song_collections: false}, 'sleep', 'all'),
}));
"""
    )
    out = subprocess.run(["node", "-"], input=js, capture_output=True, text=True, encoding="utf-8", check=True)
    first, second = out.stdout.strip().splitlines()
    c = json.loads(second)
    assert c["dflt"] == {
        "show": True,
        "styles": ["sleep", "morning", "baby", "calm", "noise"],
        "langs": ["he", "en", "ru"],
        "defaultStyle": "sleep",
        "defaultLang": "all",
    }
    assert c["hidden"] is False and c["hiddenStr"] is False and c["noStyles"] is False
    assert c["onlyHe"]["langs"] == ["he"] and c["onlyHe"]["defaultLang"] == "he"
    assert c["csv"]["langs"] == ["en", "ru"] and c["csv"]["styles"] == ["sleep", "calm"]
    assert (c["defaults"]["defaultStyle"], c["defaults"]["defaultLang"]) == ("noise", "ru")
    assert (c["badDefaults"]["defaultStyle"], c["badDefaults"]["defaultLang"]) == ("calm", "all")
    assert c["visHeAll"] == "נומי נומי|Music box"  # other languages hidden, instrumental stays
    assert c["visNoLangs"] == "Music box"
    assert c["visStyleOff"] == "" and c["visHidden"] == ""
    r = json.loads(first)
    assert r["heSleep"] == "נומי נומי|Music box"
    assert r["allSleep"] == "נומי נומי|Twinkle|Music box"
    assert r["ruSleep"] == "Music box"
    assert r["search"] == "Twinkle"
    assert r["ruMorning"] == "Зарядка"
    assert (r["uiHe"], r["uiRu"], r["uiDe"], r["uiEn"]) == ("he", "ru", "de", "en")
    assert r["url"] == "https://www.youtube.com/watch?v=aaaaaaaaaaa"
    assert r["styles"] == 5


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_now_playing_shows_the_collection_song_name_in_node():
    src = CARD.read_text(encoding="utf-8")
    assert "else if (collectionName) title = collectionName;" in src
    block = src[src.index("// BEGIN CUBOAI_SONG_COLLECTIONS") : src.index("function cuboaiFindCameraState")]
    js = (
        block
        + """
const first = CUBOAI_SONG_COLLECTIONS[0];
console.log(JSON.stringify({
  watch: cuboaiCollectionSongName('https://www.youtube.com/watch?v=' + first.id),
  short: cuboaiCollectionSongName('https://youtu.be/' + first.id + '?feature=shared'),
  name: first.name,
  other: cuboaiCollectionSongName('https://www.youtube.com/watch?v=zzzzzzzzzzz'),
  none: cuboaiCollectionSongName(undefined),
}));
"""
    )
    out = subprocess.run(["node", "-"], input=js, capture_output=True, text=True, encoding="utf-8", check=True)
    r = json.loads(out.stdout)
    assert r["watch"] == r["name"] and r["short"] == r["name"]
    assert r["other"] is None and r["none"] is None


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_now_playing_shows_where_the_song_came_from_in_node():
    src = CARD.read_text(encoding="utf-8")
    # Play all and a playlist store their list; a single song clears it; Now Playing reads it
    assert "saveSharedSettings({ now_source: { kind: 'collection', style: shown.style, lang: shown.lang," in src
    assert "saveSharedSettings({ now_source: { kind: 'playlist', name: pl.name, urls: songs," in src
    assert "saveSharedSettings({ now_source: null });" in src
    assert "cuboaiNowSourceText(cuboaiNowSourceInfo(src, activeAttributes.media_content_id" in src
    block = src[src.index("// BEGIN CUBOAI_SONG_COLLECTIONS") : src.index("function cuboaiFindCameraState")]
    js = (
        block
        + """
const ru = CUBOAI_SONG_COLLECTIONS.filter(s => s.lang === 'ru' && s.category === 'sleep').map(s => cuboaiYoutubeUrl(s.id));
const col = { kind: 'collection', style: 'sleep', lang: 'ru', urls: ru };
const pl = { kind: 'playlist', name: 'test1', urls: ['https://youtu.be/aaaaaaaaaaa', 'https://youtu.be/bbbbbbbbbbb'] };
const names = { 'https://youtu.be/bbbbbbbbbbb': 'Song B' };
const info = cuboaiNowSourceInfo(col, ru[2], 'en');
console.log(JSON.stringify({
  info,
  textEn: cuboaiNowSourceText(info, 'en'),
  textHe: cuboaiNowSourceText(cuboaiNowSourceInfo(col, ru[2], 'he'), 'he'),
  last: cuboaiNowSourceInfo(col, ru[ru.length - 1], 'en'),
  shortUrl: cuboaiNowSourceInfo(col, 'https://youtu.be/' + ru[0].slice(-11), 'en').pos,
  playlist: cuboaiNowSourceText(cuboaiNowSourceInfo(pl, pl.urls[0], 'en', u => names[u] || null), 'en'),
  other: cuboaiNowSourceInfo(col, 'https://www.youtube.com/watch?v=zzzzzzzzzzz', 'en'),
  none: cuboaiNowSourceInfo(null, ru[0], 'en'),
  empty: cuboaiNowSourceText(null, 'en'),
  n: ru.length,
}));
"""
    )
    out = subprocess.run(["node", "-"], input=js, capture_output=True, text=True, encoding="utf-8", check=True)
    r = json.loads(out.stdout)
    assert (r["info"]["label"], r["info"]["pos"], r["info"]["total"]) == ("Sleep · Russian", 3, r["n"])
    assert len(r["info"]["next"]) == 3
    assert r["textEn"].startswith(f"From: Sleep · Russian · song 3 of {r['n']} — Next: ")
    assert r["textHe"].startswith(f"מתוך: שינה · רוסית · שיר 3 מתוך {r['n']}")
    assert r["last"]["pos"] == r["n"] and r["last"]["next"] == []
    assert r["shortUrl"] == 1
    assert r["playlist"] == "From: test1 · song 1 of 2 — Next: Song B"
    assert r["other"] is None and r["none"] is None and r["empty"] == ""
