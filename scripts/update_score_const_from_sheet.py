"""Google スプレッドシートの譜面定数表から score_const.json を更新する。

GitHub Actions から定期実行する想定（.github/workflows/update-score-const-from-sheet.yml）。
レベル「11」〜「15+〜14+」のシートを読み、曲名と難易度で score_const.json と突き合わせる。

- 既存の譜面は譜面定数（const）だけを上書きする。曲名・難易度・レベルは変更しない
- score_const.json にない譜面は新規に追加する（レベルは譜面定数から求める）
- 曲名の表記が大きく異なる曲は、曲名変換辞書（scripts/title_aliases.json）で score_const.json 側の曲名に置き換えて突き合わせる
- 同名の譜面が複数ある場合は、シートの譜面定数から求めたレベルと score_const.json のレベルが一致するものに絞り込む
- それでも1つに決められない譜面は何もしない

使い方:
    python scripts/update_score_const_from_sheet.py [--dry-run]

--dry-run を付けると取得と突き合わせだけを行い、score_const.json は書き換えない。
"""

import argparse
import csv
import io
import json
import logging
import re
import sys
import time
import unicodedata
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DST = ROOT / "score_const.json"
# 曲名変換辞書（シート側の曲名 → score_const.json 側の曲名）
ALIASES_FILE = ROOT / "scripts" / "title_aliases.json"

SPREADSHEET_ID = "16WWwB2fx9wiBHbO1F_tyDaAPagRS8rsyYHFbmmariEs"
EXPORT_URL = "https://docs.google.com/spreadsheets/d/{id}/export?format=csv&gid={gid}"

# 取得するシート（シート名 → gid）。シート名はログ表示用で、取得には gid を使う
SHEETS = {
    "15+〜14+": 607247191,
    "14": 1614592040,
    "13+": 995212684,
    "13": 1830291633,
    "12+": 664628079,
    "12": 967700523,
    "11+": 1430431771,
    "11": 964137998,
}

# シートの見出し
TITLE_HEADER = "曲名"
DIFFICULTY_HEADER = "難易度"
CONST_HEADER = "新定数"

# シートの難易度表記 → score_const.json の難易度表記
DIFFICULTIES = {
    "BASIC": "Basic",
    "ADVANCED": "Advanced",
    "EXPERT": "Expert",
    "MASTER": "Master",
    "LUNATIC": "Lunatic",
}

# 取得失敗時の再試行回数と間隔（秒）、1回あたりの制限時間（秒）
FETCH_RETRIES = 3
FETCH_RETRY_DELAY = 10
FETCH_TIMEOUT = 60

logger = logging.getLogger("update_score_const_from_sheet")


@dataclass(frozen=True)
class SheetRow:
    """スプレッドシートの1譜面分の行"""

    title: str
    difficulty: str  # score_const.json の表記（例: Master）
    const: float


@dataclass
class MergeResult:
    """突き合わせの結果"""

    data: list[dict]
    # (曲名, 難易度, 変更前, 変更後)
    updated: list[tuple[str, str, float, float]] = field(default_factory=list)
    # 追加した譜面
    added: list[dict] = field(default_factory=list)
    # (曲名, 難易度, 理由)
    skipped: list[tuple[str, str, str]] = field(default_factory=list)


def fetch_csv(gid: int) -> str:
    """シートを CSV で取得する。失敗した場合は間隔を空けて再試行する。"""
    url = EXPORT_URL.format(id=SPREADSHEET_ID, gid=gid)
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    for attempt in range(1, FETCH_RETRIES + 1):
        try:
            with urllib.request.urlopen(request, timeout=FETCH_TIMEOUT) as response:
                return response.read().decode("utf-8")
        except OSError as error:
            if attempt == FETCH_RETRIES:
                raise RuntimeError(f"{url} の取得に失敗しました: {error}") from error
            logger.warning("取得に失敗したため再試行します（%s/%s）: %s", attempt, FETCH_RETRIES, error)
            time.sleep(FETCH_RETRY_DELAY)
    raise AssertionError("ここには到達しない")


def find_blocks(header: list[str]) -> list[tuple[int, int, int]]:
    """見出し行から、横に並んだ表ごとの (曲名, 難易度, 新定数) の列番号を求める。

    シートは「曲名, 難易度, ジャンル, 旧, 新定数」の表が空列を挟んで横に並んでいる。
    """
    cells = [cell.strip() for cell in header]
    starts = [i for i, cell in enumerate(cells) if cell == TITLE_HEADER]
    if not starts:
        raise ValueError(f"見出しに「{TITLE_HEADER}」がありません")

    blocks = []
    for start, end in zip(starts, starts[1:] + [len(cells)]):
        block = cells[start:end]
        if DIFFICULTY_HEADER not in block or CONST_HEADER not in block:
            raise ValueError(f"見出しに「{DIFFICULTY_HEADER}」「{CONST_HEADER}」がない表があります: {block}")
        blocks.append((start, start + block.index(DIFFICULTY_HEADER), start + block.index(CONST_HEADER)))
    return blocks


def parse_const(text: str) -> float | None:
    """譜面定数を数値にする。数値でなければ None を返す。"""
    try:
        return round(float(text.strip()), 1)
    except ValueError:
        return None


def parse_sheet(text: str) -> list[SheetRow]:
    """シートの CSV から譜面の行を取り出す。

    曲名が空の行、難易度が分からない行、新定数が数値でない行（注記など）は読み飛ばす。
    1件も取り出せない場合は、シートの構成が変わったとみなして例外を送出する。
    """
    # BOM が残っていると先頭の「曲名」を見出しと判定できず、最初の表を読み落とすため除く
    reader = csv.reader(io.StringIO(text.lstrip("﻿")))
    header = next(reader, None)
    if header is None:
        raise ValueError("シートが空です")
    blocks = find_blocks(header)

    rows = []
    for line in reader:
        for title_col, difficulty_col, const_col in blocks:
            if const_col >= len(line):
                continue
            title = line[title_col].strip()
            difficulty = DIFFICULTIES.get(line[difficulty_col].strip().upper())
            const = parse_const(line[const_col])
            if title and difficulty and const is not None:
                rows.append(SheetRow(title, difficulty, const))

    if not rows:
        raise ValueError("譜面が1件も読み取れませんでした")
    return rows


def normalize_title(title: str) -> str:
    """表記ゆれを吸収して曲名を比較するための文字列を作る。

    全角・半角、アクセント記号の有無、引用符やチルダの種類、空白の有無、英字の大小の違いを無視する。
    """
    # アクセント記号（é → e、ȳ → y など）を除く。
    # 日本語の濁点・半濁点は U+3099/U+309A で範囲外のため、「が」が「か」になることはない
    text = unicodedata.normalize("NFD", title)
    text = re.sub(r"[̀-ͯ]", "", text)
    text = unicodedata.normalize("NFKC", text)
    text = text.replace("''", '"')
    text = re.sub(r"[‘’`´]", "'", text)
    text = re.sub(r"[“”]", '"', text)
    text = re.sub(r"[～〜]", "~", text)
    text = re.sub(r"\s+", "", text)
    return text.casefold()


def level_from_const(const: float) -> str:
    """譜面定数からレベル表記を求める（小数部が .7 以上なら「+」を付ける）。"""
    tenths = round(const * 10)
    level, decimal = divmod(tenths, 10)
    return f"{level}+" if decimal >= 7 else str(level)


def merge(existing: list[dict], sheet_rows: list[SheetRow], aliases: dict[str, str] | None = None) -> MergeResult:
    """スプレッドシートの譜面定数を score_const.json のデータに反映する。

    既存の譜面は const のみを上書きし、ないものは末尾に追加する。existing は変更しない。
    aliases は曲名変換辞書（シート側の曲名 → score_const.json 側の曲名）。
    """
    data = [dict(entry) for entry in existing]
    # 辞書も表記ゆれを吸収して引けるよう、正規化した曲名で持つ
    alias_map = {normalize_title(src): dst for src, dst in (aliases or {}).items()}

    # 突き合わせ用の索引（正規化した曲名と難易度 → data の位置）
    index: dict[tuple[str, str], list[int]] = {}
    for position, entry in enumerate(data):
        index.setdefault((normalize_title(entry["title"]), entry["difficulty"]), []).append(position)

    # 同じ譜面が複数のシートに載っている場合に備えてまとめる（出現順を保つ）
    grouped: dict[tuple[str, str], list[SheetRow]] = {}
    for row in sheet_rows:
        grouped.setdefault((normalize_title(row.title), row.difficulty), []).append(row)

    result = MergeResult(data)
    # 反映先が決まった譜面（data の位置 → シートの行）と、追加する譜面
    targets: dict[int, list[SheetRow]] = {}
    new_rows: list[SheetRow] = []
    for (title_key, difficulty), rows in grouped.items():
        row = rows[0]
        consts = sorted({r.const for r in rows})
        if len(consts) > 1:
            result.skipped.append((row.title, row.difficulty, f"スプレッドシート内で譜面定数が異なります {consts}"))
            continue

        alias = alias_map.get(title_key)
        lookup_key = (normalize_title(alias) if alias else title_key, difficulty)
        positions = index.get(lookup_key, [])
        if not positions:
            if alias:
                result.skipped.append((row.title, row.difficulty, f"辞書の変換先「{alias}」が score_const.json にありません"))
            else:
                new_rows.append(row)
            continue

        if len(positions) > 1:
            # 同名の譜面は、シートの譜面定数から求めたレベルで絞り込む
            level = level_from_const(row.const)
            positions = [position for position in positions if data[position]["level"] == level]
            if len(positions) != 1:
                reason = f"同名の譜面があり、レベル {level} で1つに絞り込めません（該当 {len(positions)} 件）"
                result.skipped.append((row.title, row.difficulty, reason))
                continue
        targets.setdefault(positions[0], []).append(row)

    for position, rows in targets.items():
        # 辞書や絞り込みの結果、別々の曲が同じ譜面に当たった場合はどちらが正しいか決められない
        if len(rows) > 1:
            for row in rows:
                result.skipped.append((row.title, row.difficulty, "ほかの曲と同じ譜面に突き合わせられました"))
            continue
        entry = data[position]
        const = rows[0].const
        if entry["const"] != const:
            result.updated.append((entry["title"], entry["difficulty"], entry["const"], const))
            entry["const"] = const

    for row in new_rows:
        added = {
            "title": row.title,
            "difficulty": row.difficulty,
            "level": level_from_const(row.const),
            "const": row.const,
        }
        data.append(added)
        result.added.append(added)
    return result


def load_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def load_aliases(path: Path) -> dict[str, str]:
    """曲名変換辞書を読み込む。中身が「曲名 → 曲名」の対応になっていなければ例外を送出する。"""
    aliases = load_json(path)
    if not isinstance(aliases, dict) or not all(
        isinstance(src, str) and isinstance(dst, str) for src, dst in aliases.items()
    ):
        raise ValueError(f"{path.name} は「シート側の曲名: score_const.json 側の曲名」の形式で記載してください")
    return aliases


def write_json(path: Path, data: list[dict]) -> None:
    """extract_score_const.py と同じ書式で書き出す。"""
    path.write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )


def fetch_sheet_rows() -> list[SheetRow]:
    """対象の全シートから譜面の行を取得する。"""
    rows = []
    for name, gid in SHEETS.items():
        sheet_rows = parse_sheet(fetch_csv(gid))
        logger.info("シート「%s」から %s 件を読み取りました", name, len(sheet_rows))
        rows.extend(sheet_rows)
    return rows


def log_result(result: MergeResult) -> None:
    for title, difficulty, before, after in result.updated:
        logger.info("更新: %s [%s] %s → %s", title, difficulty, before, after)
    for entry in result.added:
        logger.info("追加: %s [%s] %s (%s)", entry["title"], entry["difficulty"], entry["const"], entry["level"])
    for title, difficulty, reason in result.skipped:
        logger.warning("スキップ: %s [%s] %s", title, difficulty, reason)
    logger.info(
        "更新 %s 件 / 追加 %s 件 / スキップ %s 件",
        len(result.updated), len(result.added), len(result.skipped),
    )


def run(dry_run: bool) -> None:
    existing = load_json(DST)
    result = merge(existing, fetch_sheet_rows(), load_aliases(ALIASES_FILE))
    log_result(result)

    if dry_run:
        logger.info("dry-run のため書き込みません")
        return
    if result.data == existing:
        logger.info("%s に変更はありません", DST.name)
        return
    write_json(DST, result.data)
    logger.info("%s を書き換えました", DST.name)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="スプレッドシートの譜面定数表から score_const.json を更新する")
    parser.add_argument("--dry-run", action="store_true", help="取得と突き合わせだけを行い、書き込みはしない")
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
    try:
        run(args.dry_run)
    except Exception:
        logger.exception("譜面定数データの更新に失敗しました")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
