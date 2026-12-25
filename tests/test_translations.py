"""Entity names and states come from the translation files.

What can go wrong here is silent: a state without a translation shows its raw key
("in_crib") on a dashboard, a language file that lags behind shows English, and an
entity id built from a translated name leaves the card without its speaker.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from tests.test_history_sensors import _make_sensor

REPO = Path(__file__).resolve().parent.parent
CUBO = REPO / "custom_components" / "cuboai"
PLATFORMS = ("button", "camera", "light", "media_player", "number", "select", "sensor", "switch")
LANGUAGES = sorted(p.stem for p in (CUBO / "translations").glob("*.json"))


def _load(name):
    return json.loads((CUBO / name).read_text(encoding="utf-8"))


def _flat(node, path=()):
    if isinstance(node, dict):
        for key, value in node.items():
            yield from _flat(value, (*path, key))
    else:
        yield path, node


STRINGS = _load("strings.json")


def _keys_in_code(platform):
    src = (CUBO / f"{platform}.py").read_text(encoding="utf-8")
    keys = set(re.findall(r'_attr_translation_key = "(\w+)"', src))
    if platform == "sensor":
        table = src[src.index("HISTORY_SENSORS = (") :]
        keys |= set(re.findall(r'^    \("(\w+)", "', table[: table.index("\n)\n")], re.M))
    return keys


def test_english_is_the_same_in_both_files():
    assert _load("translations/en.json") == STRINGS


def test_german_is_there():
    assert "de" in LANGUAGES


@pytest.mark.parametrize("language", LANGUAGES)
def test_every_language_has_every_text_and_placeholder(language):
    english = dict(_flat(STRINGS))
    other = dict(_flat(_load(f"translations/{language}.json")))
    assert set(other) == set(english)
    for path, text in other.items():
        assert text.strip(), path
        assert sorted(re.findall(r"{\w+}", text)) == sorted(re.findall(r"{\w+}", english[path])), path


@pytest.mark.parametrize("platform", PLATFORMS)
def test_every_entity_in_the_code_has_an_entry_and_no_entry_is_left_over(platform):
    assert _keys_in_code(platform) == set(STRINGS["entity"][platform])


@pytest.mark.parametrize("platform", PLATFORMS)
def test_every_named_entity_fixes_its_entity_id(platform):
    """Without _object_id_name a German system would build ids from German names."""
    src = (CUBO / f"{platform}.py").read_text(encoding="utf-8")
    keyed = len(re.findall(r"_attr_translation_key = ", src))
    named = len(re.findall(r"_object_id_name = ", src))
    unnamed = len(re.findall(r"_attr_name = None", src))
    assert keyed == named + unnamed
    # A literal name would win over the translation.
    assert not re.findall(r'_attr_name = f?"', src)


def test_state_keys_are_ones_home_assistant_accepts():
    for platform in STRINGS["entity"].values():
        for key, entry in platform.items():
            for state in entry.get("state", {}):
                assert re.fullmatch(r"[a-z0-9]+(?:[-_][a-z0-9]+)*", state), (key, state)


def _library_notes():
    """Every note the bundled library can really produce for the coded fields."""
    src = (CUBO / "tutk" / "cuboai_sensors.py").read_text(encoding="utf-8")
    ns = {}
    exec("from typing import Optional\n" + src[src.index("_HIST_BP_LABELS = ") : src.index("def _now()")], ns)  # noqa: S102
    return {
        "baby_present": list(ns["_HIST_BP_LABELS"].values()),
        "motion": [ns["_motion_label"](n) for n in range(5)],
        "privacy": [ns["_privacy_label"](n) for n in range(3)],
        "wellbeing": [ns["_wellbeing_note"](n) for n in range(4)],
    }


@pytest.mark.parametrize("field", ["baby_present", "motion", "privacy", "wellbeing"])
def test_every_state_the_library_can_cause_is_translated(monkeypatch, field):
    texts = STRINGS["entity"]["sensor"][field]["state"]
    for note in _library_notes()[field]:
        reading = {"value": 1, "age_s": 5.0, "available": True, "stale": False, "note": note, "ts_utc": None}
        s = _make_sensor({field: reading}, monkeypatch, field=field)
        assert s.native_value in texts, note
        assert s.extra_state_attributes["note"] == note


def test_a_baby_present_zero_is_translated_too():
    assert "0" in STRINGS["entity"]["sensor"]["baby_present"]["state"]


def test_a_phrase_nobody_knows_yet_is_shown_as_it_is(monkeypatch):
    reading = {"value": 9, "age_s": 5.0, "available": True, "stale": False, "note": "new phrase", "ts_utc": None}
    assert _make_sensor({"privacy": reading}, monkeypatch, field="privacy").native_value == "new phrase"


def test_strong_motion_keeps_its_strength_in_the_attributes(monkeypatch):
    reading = {"value": 3, "age_s": 5.0, "available": True, "stale": False, "note": "strong (3)", "ts_utc": None}
    s = _make_sensor({"motion": reading}, monkeypatch, field="motion")
    assert s.native_value == "strong"
    assert s.extra_state_attributes["raw_value"] == 3


@pytest.mark.parametrize(
    ("cls", "field"),
    [
        ("CuboCryDetectSensor", "cry_detect"),
        ("CuboCoughDetectSensor", "cough_detect"),
        ("CuboSleepSafetySensor", "sleep_safety"),
    ],
)
def test_detection_settings_are_on_off_or_unknown(monkeypatch, cls, field):
    _make_sensor({}, monkeypatch)
    module = sys.modules["cuboai_pkg.sensor"]

    def state(local):
        coordinator = type("C", (), {"data": {"cameras": {"DEV1": {"local": local}}}})()
        return getattr(module, cls)(coordinator, "DEV1", "Zuzu").native_value

    assert state({field: True}) == "on"
    assert state({field: False}) == "off"
    assert state({}) is None


_SAME_STATE = """
const fs = require('fs');
globalThis.HTMLElement = class {};
globalThis.customElements = { get: () => undefined, define: () => {}, whenDefined: () => new Promise(() => {}) };
globalThis.window = globalThis;
globalThis.setTimeout = () => 0;
globalThis.document = { createElement: () => ({ style:{}, appendChild(){}, setAttribute(){}, addEventListener(){} }) };
new Function(fs.readFileSync(process.argv[2], 'utf8') + ';globalThis.__TL = CuboAITimelineCard;')();
const card = Object.create(globalThis.__TL.prototype);
const at = (n) => new Date((1000000 + n) * 1000);
const spans = (match, states) => card._spans(
  { match }, states.map((s, i) => ({ lu: 1000000 + i * 100, s })), at(0), at(states.length * 100),
).map((x) => [x.from / 1000 - 1000000, x.to / 1000 - 1000000]);
console.log(JSON.stringify({
  across: spans('in_crib', ['in crib', 'in_crib', 'not_in_crib', 'not in crib']),
  oldRow: spans('in crib', ['in crib', 'in_crib', 'not_in_crib', 'not in crib']),
  oldList: spans(['not in crib', '0'], ['0', 'not_in_crib', 'in_crib']),
  oldStrong: spans(['moving', 'strong (3)'], ['strong (2)', 'strong (3)', 'strong', 'still']),
  newStrong: spans('strong', ['strong (2)', 'strong (3)', 'strong', 'still']),
}));
"""


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_the_timeline_reads_old_and_new_states_as_one(tmp_path):
    """The night of the update is recorded half in the old states, half in the
    new ones, and rows written before it still name the old ones."""
    script = tmp_path / "same_state.js"
    script.write_text(_SAME_STATE, encoding="utf-8")
    out = subprocess.run(
        ["node", str(script), str(CUBO / "www" / "cuboai-card.js")],
        capture_output=True,
        text=True,
        check=True,
        timeout=60,
    )
    got = json.loads(out.stdout.strip().splitlines()[-1])
    assert got["across"] == [[0, 200]]
    assert got["oldRow"] == [[0, 200]]
    assert got["oldList"] == [[0, 200]]
    assert got["oldStrong"] == [[100, 300]], "a row for strong (3) must not pick up strong (2)"
    assert got["newStrong"] == [[0, 300]]
