"""The texts inside the camera card and the timeline card.

English is the key of the table, so what goes wrong is silent: a text that is reworded in the
code but not in the table, or one that never went through `cuboaiT`, shows in English on an
otherwise translated card.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess

import pytest

from tests.card_texts import CARD, card_texts

SRC = CARD.read_text(encoding="utf-8")
CODE = SRC.replace(card_texts(), "")
# The repeat button's helper sits next to the table but uses it like any other code.
HELPERS = card_texts()[card_texts().index("let cuboaiTextLang") :]

STRING = r"""(?:'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")"""
CALL = re.compile(rf"(?<!function )\bcuboaiT\(\s*({STRING}(?:\s*\+\s*{STRING})*)?")
# The alert types come from the camera, so the code has no list of them.
ALERT_TYPES = {"Not in bed", "Baby detected", "Face cover", "Cry", "Cough", "Temperature", "Unknown"}

needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")


def _node(body):
    out = subprocess.run(
        ["node", "-"], input=body, capture_output=True, text=True, encoding="utf-8", check=False, timeout=60
    )
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


@pytest.fixture(scope="module")
def tables():
    return _node(card_texts() + "console.log(JSON.stringify(CUBOAI_TEXT));")


def _texts_in_code():
    found = set()
    for source in (CODE, HELPERS):
        for match in CALL.finditer(source):
            if match.group(1):
                parts = re.findall(STRING, match.group(1))
                found.add("".join(re.sub(r"\\(.)", r"\1", part[1:-1]) for part in parts))
    mic = CODE[CODE.index("const CUBOAI_MIC_TEXT = {") : CODE.index("const CUBOAI_MIC_ALIAS")]
    for value in re.findall(rf"^\s+\w+: ({STRING}),$", mic, re.M):
        found.add(re.sub(r"\\(.)", r"\1", value[1:-1]))
    return found - {""}


def test_every_lookup_is_a_plain_text_the_table_can_be_checked_against():
    """Two lookups are not: the microphone's messages (read above) and the alert types."""
    dynamic = [CODE[m.end() :].split(")")[0] for m in CALL.finditer(CODE) if not m.group(1)]
    assert sorted(dynamic) == ["CUBOAI_MIC_TEXT[k]", "t.charAt(0"]


@needs_node
def test_every_language_has_every_text_and_nothing_else(tables):
    wanted = _texts_in_code() | ALERT_TYPES
    assert len(wanted) > 150
    for language, table in tables.items():
        assert wanted - set(table) == set(), f"{language}: missing"
        assert set(table) - wanted == set(), f"{language}: no longer used"


@needs_node
def test_placeholders_and_markup_survive_translation(tables):
    for language, table in tables.items():
        for text, translated in table.items():
            for pattern in (r"\{\w+\}", r"</?\w+>", r"&\w+;"):
                assert sorted(re.findall(pattern, text)) == sorted(re.findall(pattern, translated)), (language, text)
            # Some of these stand inside a quoted HTML attribute.
            assert '"' not in translated and (">" not in translated or "<b>" in text), (language, text)


def test_no_visible_text_goes_around_the_table():
    """Element text, attributes and assigned texts written as plain English."""
    code = re.sub(r"^\s*(//|\*|/\*).*$", "", CODE, flags=re.M)
    code = re.sub(r"<style>.*?</style>", "", code, flags=re.S)
    plain = set()
    for pattern in (
        r"<(?:h3|p|div|span|label|option|button)\b[^<>]*>([^<>${}`]*[A-Za-z]{2,}[^<>${}`]*)</",
        r"""\b(?:title|placeholder|aria-label)="([^"$]*[A-Za-z]{2,}[^"$]*)\"""",
        r"""textContent = ['"`]([^'"`${]*[A-Za-z]{2,}[^'"`${]*)['"`]""",
        r"""confirm\(['"`]([^'"`]*)""",
    ):
        plain |= {text.strip() for text in re.findall(pattern, code)}
    # Product names, and a select that is no longer in the panel.
    assert plain == {
        "YouTube",
        "Spotify",
        "-- Create New Playlist --",
    }


@needs_node
def test_the_language_is_the_users_and_english_is_the_fallback():
    got = _node(
        card_texts()
        + """
const say = (hass) => { cuboaiSetLanguage(hass); return cuboaiT('{n} songs', { n: 3 }); };
console.log(JSON.stringify({
  before: cuboaiT('Save'),
  de: say({ locale: { language: 'de' }, language: 'en' }),
  region: say({ language: 'de-CH' }),
  kept: say({}),
  fr: say({ language: 'fr' }),
  proto: say({ language: 'constructor' }),
  en: say({ language: 'en-GB' }),
  unknown: (cuboaiSetLanguage({ language: 'de' }), cuboaiT('Not in the table')),
  dollar: cuboaiT('Library + playlist "{name}"', { name: '$& {name}' }),
}));
"""
    )
    assert got == {
        "before": "Save",
        "de": "3 Lieder",
        "region": "3 Lieder",
        "kept": "3 Lieder",
        "fr": "3 songs",
        "proto": "3 songs",
        "en": "3 songs",
        "unknown": "Not in the table",
        "dollar": "Bibliothek + Playlist „$& {name}“",
    }


@needs_node
def test_dates_keep_the_browsers_format_unless_the_language_differs():
    """An English card keeps the format it always had, whatever the browser's language."""
    got = _node(
        card_texts()
        + """
const at = (ui, browser) => {
  Object.defineProperty(globalThis, 'navigator', { value: { language: browser }, configurable: true });
  cuboaiSetLanguage({ language: ui });
  return cuboaiDateLocale();
};
console.log(JSON.stringify([at('en', 'de-DE'), at('de', 'de-AT'), at('de', 'en-US'), at('fr', 'en-US')]));
"""
    )
    assert got == [[], [], "de", []]


@needs_node
def test_alert_types_are_named_and_a_new_type_still_shows():
    label = CODE[CODE.index("  _eventLabel(type) {") :]
    label = "function " + label[: label.index("\n  }\n") + 4].strip()
    got = _node(
        card_texts()
        + label
        + """
cuboaiSetLanguage({ language: 'de' });
console.log(JSON.stringify(['CUBO_ALERT_NOT_IN_BED', 'CUBO_ALERT_FACE_COVER', 'CUBO_ALERT_NEW_KIND', ''].map(_eventLabel)));
"""
    )
    assert got == ["Nicht im Bett", "Gesicht bedeckt", "New kind", "Unbekannt"]
