"""OngekiScoreLog の楽曲リスト(譜面定数)ページの HTML から、
曲名・難易度・レベル・譜面定数を JSON に書き出す。

使い方:
    python scripts/extract_score_const.py [入力HTML] [出力JSON]

引数を省略した場合は tmp/score_const.html を読み、プロジェクト直下の score_const.json に書き出す。
"""

import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SRC = ROOT / "tmp" / "score_const.html"
DEFAULT_DST = ROOT / "score_const.json"

ROW_RE = re.compile(
    r'<tr>\s*<td class="sort_title">.*?<a href="[^"]*">(?P<title>.*?)</a></td>'
    r"\s*<td>(?P<difficulty>[A-Za-z]+)</td>"
    r'\s*<td class="sort_level">(?P<level>[^<]*)</td>'
    r'.*?<td class="table-hidden-data sort_extra_level">(?P<const>[^<]*)</td>',
    re.S,
)


def extract(text: str) -> list[dict]:
    start = text.index('<tbody class="list">')
    end = text.index("</tbody>", start)
    tbody = text[start:end]

    rows = [
        {
            "title": html.unescape(m["title"]),
            "difficulty": m["difficulty"],
            "level": m["level"].strip(),
            "const": float(m["const"]),
        }
        for m in ROW_RE.finditer(tbody)
    ]

    tr_count = tbody.count("<tr>")
    if len(rows) != tr_count:
        raise ValueError(f"読み取れなかった行があります: {len(rows)} / {tr_count}")
    return rows


def main() -> None:
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SRC
    dst = Path(sys.argv[2]) if len(sys.argv) > 2 else DEFAULT_DST

    rows = extract(src.read_text(encoding="utf-8"))
    dst.write_text(
        json.dumps(rows, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    print(f"{len(rows)} 件を {dst} に書き出しました")


if __name__ == "__main__":
    main()
