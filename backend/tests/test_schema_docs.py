"""database/docs (schema reference and ERD) must match the models: regenerate with database/tools/gen_docs.py."""

import importlib.util
from pathlib import Path

GEN = Path(__file__).resolve().parents[2] / "database" / "tools" / "gen_docs.py"


def test_schema_docs_match_the_models():
    spec = importlib.util.spec_from_file_location("gen_docs", GEN)
    gen = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(gen)
    for path, text in gen.rendered().items():
        assert path.exists(), f"{path.name} is missing: run python database/tools/gen_docs.py"
        assert path.read_text(encoding="utf-8") == text, f"{path.name} is stale: run python database/tools/gen_docs.py"
