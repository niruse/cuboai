"""Song and playlist names reach the music panel as text, never as HTML.

The library holds names that come from YouTube / Spotify titles and from every Home Assistant
user, and the panel is built with innerHTML. Each value goes through `cuboaiEsc` first, so a
name with markup in it is shown as typed. Every test names the mutation it kills.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

CARD = Path(__file__).resolve().parent.parent / "custom_components" / "cuboai" / "www" / "cuboai-card.js"
SRC = CARD.read_text(encoding="utf-8")

needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")

# Library values (a song, a saved playlist, an "added by" name) inside a template placeholder.
LIBRARY_VALUE = re.compile(
    r"\$\{\s*(?:(?:song|pl|p|sObj)\.(?:name|title|url|category|addedBy|id)\b|sName\b|u\b)[^}]*\}"
)


def _esc(values):
    helper = SRC[SRC.index("function cuboaiEsc") : SRC.index("// Add a playlist to the library")]
    body = f"console.log(JSON.stringify({json.dumps(values)}.map(v => cuboaiEsc(v))));"
    out = subprocess.run(
        ["node", "-"], input=helper + body, capture_output=True, text=True, encoding="utf-8", check=True
    )
    return json.loads(out.stdout)


@needs_node
def test_markup_in_a_name_comes_back_as_text():
    """Kill: drop any one of the five characters from the escape."""
    tag, attr, quote = _esc(["<img src=x onerror=1>", '" onmouseover="x', "it's"])
    assert tag == "&lt;img src=x onerror=1&gt;"
    assert attr == "&quot; onmouseover=&quot;x"
    assert quote == "it&#39;s"
    for out in (tag, attr, quote):
        assert not re.search(r"[<>\"']", out)


@needs_node
def test_an_ampersand_is_escaped_first_and_only_once():
    """Kill: escape & after the others (a double escape), or not at all."""
    assert _esc(["Tom & Jerry", "&lt;", "a<b"]) == ["Tom &amp; Jerry", "&amp;lt;", "a&lt;b"]


@needs_node
def test_plain_names_and_missing_values_are_unchanged():
    """A normal name (Hebrew, digits, dashes) is shown as is; a missing one is empty, not 'undefined'.

    Kill: escape more than the five characters, or print null / undefined."""
    assert _esc(["שיר ערש – 3", "Artist - Title (Live)", None, 7]) == ["שיר ערש – 3", "Artist - Title (Live)", "", "7"]


def test_no_template_puts_a_library_value_into_html_unescaped():
    """Kill: a `${song.name}`, `${pl.name}`, `${p.name}`, `${sName}`, `${song.url}` or an
    "added by" placeholder without cuboaiEsc( in any line that builds HTML."""
    bare = []
    for number, line in enumerate(SRC.splitlines(), 1):
        if "<" not in line:
            continue  # not markup: textContent, a service call, a log line
        bare += [f"{number}: {found.group(0)}" for found in LIBRARY_VALUE.finditer(line)]
    assert bare == []


def test_the_check_above_sees_the_panel_templates():
    """The static check is only worth something while it matches the real templates.

    Kill: rename the template variables so the check passes on nothing."""
    for value in ("song.name", "song.url", "song.category", "song.addedBy", "pl.name", "pl.id", "p.name", "sName"):
        assert f"${{cuboaiEsc({value}" in SRC, value
    assert len(LIBRARY_VALUE.findall("<div title=\"${song.name}\">${pl.addedBy || 'System'}</div>")) == 2
    assert not LIBRARY_VALUE.search('<div title="${cuboaiEsc(song.name)}"></div>')
