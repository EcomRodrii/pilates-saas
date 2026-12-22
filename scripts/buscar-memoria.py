#!/usr/bin/env python3

from pathlib import Path
import argparse
import os
import subprocess
import unicodedata
import re

parser = argparse.ArgumentParser(
    description="Busqueda local de memoria Tentare"
)
parser.add_argument("consulta", nargs="+")
parser.add_argument("--limit", type=int, default=5)
parser.add_argument("--memory-dir", type=Path)
parser.add_argument("--type", choices=["feedback", "project", "reference"])
args = parser.parse_args()

git_dir = subprocess.check_output(
    ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"],
    text=True
).strip()

repo = Path(git_dir).parent
project = str(repo).replace("/", "-")

claude_home = Path(
    os.environ.get("CLAUDE_CONFIG_DIR", str(Path.home() / ".claude"))
)

root = args.memory_dir or (claude_home / "projects" / project / "memory")

if not root.is_dir():
    parser.error("Directorio de memoria no encontrado")

def normalize(text):
    return "".join(
        c for c in unicodedata.normalize("NFD", text.lower())
        if not unicodedata.combining(c)
    )

terms = set(re.findall(r"[a-z0-9]+", normalize(" ".join(args.consulta))))
terms -= {"de", "la", "el", "los", "las", "en", "y", "con", "para", "del"}

if not terms:
    parser.error("Introduce terminos de busqueda validos")

results = []
skipped = 0

for path in root.glob("*.md"):
    if path.name == "MEMORY.md" or path.name.startswith("indice-"):
        continue

    try:
        if path.is_symlink() or not path.is_file():
            skipped += 1
            continue

        with path.open("rb") as handle:
            raw = handle.read(1024 * 1024 + 1)

        if len(raw) > 1024 * 1024:
            skipped += 1
            continue

        text = raw.decode("utf-8", errors="replace")

    except OSError:
        skipped += 1
        continue
    header = re.match(r"\A---\s*\n(.*?)\n---", text, re.S)
    meta = header.group(1) if header else ""

    def field(key):
        match = re.search(
            r"^[ \t]*" + key + r":[ \t]*(.+)$", meta, re.M
        )
        return match.group(1).strip().strip("\"'") if match else ""

    kind = field("type")
    desc = field("description")

    if args.type and kind != args.type:
        continue

    name = normalize(path.stem)
    description = normalize(desc)
    body = normalize(text)

    score = sum(
        5 * (term in name)
        + 3 * (term in description)
        + (term in body)
        for term in terms
    )

    if score:
        results.append((score, path.name, kind, desc))

results.sort(key=lambda x: (-x[0], x[1]))

print("Coincidencias:", len(results))
print("Archivos omitidos:", skipped)

for score, name, kind, desc in results[:max(1, min(args.limit, 30))]:
    print(f"\n[{score}] {name} ({kind})")
    print(desc[:300])
