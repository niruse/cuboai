"""The card's text table and lookup, cut out of the card for tests that run part of it in Node."""

from __future__ import annotations

from pathlib import Path

CARD = Path(__file__).resolve().parent.parent / "custom_components" / "cuboai" / "www" / "cuboai-card.js"


def card_texts() -> str:
    src = CARD.read_text(encoding="utf-8")
    return src[src.index("// ── The cards' own texts ──") : src.index("// ── end of the cards' own texts ──")]
