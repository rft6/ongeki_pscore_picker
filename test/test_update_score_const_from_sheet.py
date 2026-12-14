"""scripts/update_score_const_from_sheet.py のテスト（実行: python -m unittest discover -s test -p "test_*.py"）"""

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import update_score_const_from_sheet as usfs  # noqa: E402
from update_score_const_from_sheet import SheetRow  # noqa: E402

# 実際のシートと同じく、表が空列を挟んで横に並んだ CSV
SHEET_CSV = (
    "曲名,難易度,ジャンル,旧,新定数,,曲名,難易度,ジャンル,旧,新定数\n"
    "曲A,MASTER,オンゲキ,14.6,14.7,,曲B,EXPERT,VARIETY,-,14.0\n"
    ",,,,,,\"曲C, 続き\",LUNATIC,LUNATIC,13.8,13.9\n"
    "定数の色づけルール,,,,,,,,,,\n"
    "曲D,MASTER,オンゲキ,13.0,-,,,,,,\n"
)


def entry(title: str, difficulty: str, level: str, const: float, id: int = 1) -> dict:
    return {"id": id, "title": title, "difficulty": difficulty, "level": level, "const": const}


class ParseSheetTest(unittest.TestCase):
    def test_横に並んだ表をすべて読み取る(self):
        rows = usfs.parse_sheet(SHEET_CSV)
        self.assertEqual(
            rows,
            [
                SheetRow("曲A", "Master", 14.7),
                SheetRow("曲B", "Expert", 14.0),
                SheetRow("曲C, 続き", "Lunatic", 13.9),
            ],
        )

    def test_注記や新定数が数値でない行は読み飛ばす(self):
        titles = [row.title for row in usfs.parse_sheet(SHEET_CSV)]
        self.assertNotIn("定数の色づけルール", titles)
        self.assertNotIn("曲D", titles)

    def test_BOM付きでも読み取れる(self):
        rows = usfs.parse_sheet("﻿" + SHEET_CSV)
        self.assertEqual(len(rows), 3)

    def test_見出しに曲名がない場合は例外(self):
        with self.assertRaises(ValueError):
            usfs.parse_sheet("タイトル,難易度,新定数\n曲A,MASTER,14.7\n")

    def test_見出しに新定数がない表がある場合は例外(self):
        with self.assertRaises(ValueError):
            usfs.parse_sheet("曲名,難易度,新定数,,曲名,難易度\n")

    def test_1件も読み取れない場合は例外(self):
        with self.assertRaises(ValueError):
            usfs.parse_sheet("曲名,難易度,ジャンル,旧,新定数\n")

    def test_空のシートは例外(self):
        with self.assertRaises(ValueError):
            usfs.parse_sheet("")


class NormalizeTitleTest(unittest.TestCase):
    def test_表記ゆれを同一視する(self):
        same_pairs = [
            ("ＧＯ！ＧＯ！ラブリズム♥", "GO！GO！ラブリズム♥"),
            ("Caliburne ～Story of the Legendary sword～", "Caliburne 〜Story of the Legendary sword〜"),
            ("Mornin’Bell", "Mornin' Bell"),
            ("キミは“見ていたね”？", 'キミは"見ていたね"？'),
            ("Party 4U ''holy nite mix''", 'Party 4U "holy nite mix"'),
            ("ミラージュ・フレイグランス", "ミラージュ･フレイグランス"),
            ("RE Aoharu", "Re Aoharu"),
            ("L'épilogue", "L'epilogue"),
            ("Nýx", "Nȳx"),
        ]
        for a, b in same_pairs:
            with self.subTest(a=a, b=b):
                self.assertEqual(usfs.normalize_title(a), usfs.normalize_title(b))

    def test_異なる曲名は区別する(self):
        self.assertNotEqual(usfs.normalize_title("Singularity"), usfs.normalize_title("Singularity -MJ-"))

    def test_濁点と半濁点は区別する(self):
        self.assertNotEqual(usfs.normalize_title("ガ"), usfs.normalize_title("カ"))
        self.assertNotEqual(usfs.normalize_title("パ"), usfs.normalize_title("ハ"))
        self.assertNotEqual(usfs.normalize_title("ﾊﾟ"), usfs.normalize_title("ﾊ"))


class LevelFromConstTest(unittest.TestCase):
    def test_小数部が7以上ならプラスを付ける(self):
        cases = {14.0: "14", 14.6: "14", 14.7: "14+", 14.9: "14+", 15.0: "15", 11.7: "11+"}
        for const, level in cases.items():
            with self.subTest(const=const):
                self.assertEqual(usfs.level_from_const(const), level)


class MergeTest(unittest.TestCase):
    def test_既存の譜面は譜面定数だけを上書きする(self):
        existing = [entry("曲Ａ", "Master", "14", 14.6)]
        result = usfs.merge(existing, [SheetRow("曲A", "Master", 14.7)])

        # 曲名・難易度・レベルは既存のまま
        self.assertEqual(result.data, [entry("曲Ａ", "Master", "14", 14.7)])
        self.assertEqual(result.updated, [("曲Ａ", "Master", 14.6, 14.7)])
        self.assertEqual(result.added, [])

    def test_既存のデータ自体は書き換えない(self):
        existing = [entry("曲A", "Master", "14", 14.6)]
        usfs.merge(existing, [SheetRow("曲A", "Master", 14.7)])
        self.assertEqual(existing[0]["const"], 14.6)

    def test_譜面定数が同じなら更新扱いにしない(self):
        existing = [entry("曲A", "Master", "14", 14.6)]
        result = usfs.merge(existing, [SheetRow("曲A", "Master", 14.6)])
        self.assertEqual(result.data, existing)
        self.assertEqual(result.updated, [])

    def test_難易度が違えば別の譜面として扱う(self):
        existing = [entry("曲A", "Expert", "12", 12.0)]
        result = usfs.merge(existing, [SheetRow("曲A", "Master", 14.7)])
        self.assertEqual(result.data[0], entry("曲A", "Expert", "12", 12.0))
        self.assertEqual(result.added, [entry("曲A", "Master", "14+", 14.7)])

    def test_ない譜面は末尾に追加する(self):
        existing = [entry("曲A", "Master", "14", 14.6)]
        result = usfs.merge(existing, [SheetRow("曲B", "Expert", 12.8), SheetRow("曲C", "Lunatic", 14.0)])
        self.assertEqual(
            result.data,
            [
                entry("曲A", "Master", "14", 14.6),
                entry("曲B", "Expert", "12+", 12.8, id=2),
                entry("曲C", "Lunatic", "14", 14.0, id=3),
            ],
        )

    def test_同名の譜面はレベルで絞り込む(self):
        existing = [entry("同名曲", "Master", "12", 12.0, id=1), entry("同名曲", "Master", "11+", 11.7, id=2)]
        result = usfs.merge(existing, [SheetRow("同名曲", "Master", 11.8)])
        self.assertEqual(
            result.data,
            [entry("同名曲", "Master", "12", 12.0, id=1), entry("同名曲", "Master", "11+", 11.8, id=2)],
        )
        self.assertEqual(result.skipped, [])

    def test_同名の譜面がレベルで絞り込めない場合は何もしない(self):
        existing = [entry("同名曲", "Master", "14", 14.3, id=1), entry("同名曲", "Master", "14", 14.1, id=2)]
        result = usfs.merge(existing, [SheetRow("同名曲", "Master", 14.4)])
        self.assertEqual(result.data, existing)
        self.assertEqual(len(result.skipped), 1)

    def test_同名の譜面に一致するレベルがない場合は追加もしない(self):
        existing = [entry("同名曲", "Master", "12", 12.0, id=1), entry("同名曲", "Master", "11+", 11.7, id=2)]
        result = usfs.merge(existing, [SheetRow("同名曲", "Master", 13.0)])
        self.assertEqual(result.data, existing)
        self.assertEqual(result.added, [])
        self.assertEqual(len(result.skipped), 1)

    def test_辞書で曲名を置き換えて突き合わせる(self):
        existing = [entry("曲名ー", "Master", "12", 12.3)]
        result = usfs.merge(existing, [SheetRow("曲名", "Master", 12.4)], {"曲名": "曲名ー"})
        self.assertEqual(result.data, [entry("曲名ー", "Master", "12", 12.4)])
        self.assertEqual(result.added, [])

    def test_辞書は表記ゆれを吸収して引く(self):
        existing = [entry("曲名ー", "Master", "12", 12.3)]
        result = usfs.merge(existing, [SheetRow("曲名！", "Master", 12.4)], {"曲名!": "曲名ー"})
        self.assertEqual(result.data, [entry("曲名ー", "Master", "12", 12.4)])

    def test_辞書と同名の譜面の絞り込みを組み合わせる(self):
        existing = [entry("同名曲", "Master", "14+", 14.8, id=1), entry("同名曲", "Master", "14", 14.3, id=2)]
        rows = [SheetRow("同名曲 -A-", "Master", 14.9), SheetRow("同名曲 -B-", "Master", 14.2)]
        aliases = {"同名曲 -A-": "同名曲", "同名曲 -B-": "同名曲"}
        result = usfs.merge(existing, rows, aliases)
        self.assertEqual(
            result.data,
            [entry("同名曲", "Master", "14+", 14.9, id=1), entry("同名曲", "Master", "14", 14.2, id=2)],
        )

    def test_辞書で曲IDを指定して同名曲を区別する(self):
        # レベルが同じため、レベルでは絞り込めない同名曲
        existing = [
            entry("同名曲", "Expert", "11+", 11.7, id=1),
            entry("同名曲", "Master", "14", 14.3, id=1),
            entry("同名曲", "Expert", "11+", 11.9, id=2),
            entry("同名曲", "Master", "14", 14.1, id=2),
        ]
        rows = [
            SheetRow("同名曲 -A-", "Master", 14.4),
            SheetRow("同名曲 -A-", "Expert", 11.8),
            SheetRow("同名曲 -B-", "Master", 14.0),
        ]
        result = usfs.merge(existing, rows, {"同名曲 -A-": 1, "同名曲 -B-": 2})
        self.assertEqual(
            result.data,
            [
                entry("同名曲", "Expert", "11+", 11.8, id=1),
                entry("同名曲", "Master", "14", 14.4, id=1),
                entry("同名曲", "Expert", "11+", 11.9, id=2),
                entry("同名曲", "Master", "14", 14.0, id=2),
            ],
        )
        self.assertEqual(result.skipped, [])

    def test_辞書の曲IDにその難易度がない場合は追加しない(self):
        existing = [entry("曲名", "Master", "14", 14.3, id=1)]
        result = usfs.merge(existing, [SheetRow("曲名 -A-", "Lunatic", 14.5)], {"曲名 -A-": 1})
        self.assertEqual(result.data, existing)
        self.assertEqual(len(result.skipped), 1)

    def test_辞書の曲IDがない場合は追加しない(self):
        existing = [entry("曲名", "Master", "14", 14.3, id=1)]
        result = usfs.merge(existing, [SheetRow("曲名 -A-", "Master", 14.5)], {"曲名 -A-": 99})
        self.assertEqual(result.data, existing)
        self.assertEqual(len(result.skipped), 1)

    def test_曲IDのない譜面がある場合は例外(self):
        existing = [{"title": "曲A", "difficulty": "Master", "level": "14", "const": 14.6}]
        with self.assertRaises(ValueError):
            usfs.merge(existing, [SheetRow("曲A", "Master", 14.7)])

    def test_追加する譜面には曲名ごとに新しい曲IDを振る(self):
        existing = [entry("曲A", "Master", "14", 14.6, id=5)]
        rows = [
            SheetRow("曲B", "Master", 14.7),
            SheetRow("曲C", "Master", 13.0),
            SheetRow("曲Ｂ", "Expert", 12.0),
        ]
        result = usfs.merge(existing, rows)
        self.assertEqual(
            result.added,
            [
                entry("曲B", "Master", "14+", 14.7, id=6),
                entry("曲C", "Master", "13", 13.0, id=7),
                entry("曲Ｂ", "Expert", "12", 12.0, id=6),
            ],
        )

    def test_既存の曲への難易度の追加は同じ曲IDを使う(self):
        existing = [entry("曲A", "Master", "14", 14.6, id=5), entry("曲Z", "Master", "12", 12.0, id=9)]
        result = usfs.merge(existing, [SheetRow("曲A", "Lunatic", 14.9)])
        self.assertEqual(result.added, [entry("曲A", "Lunatic", "14+", 14.9, id=5)])

    def test_同名曲への難易度の追加は新しい曲IDを振る(self):
        # どちらの曲の難易度か分からないため
        existing = [entry("同名曲", "Master", "14", 14.6, id=1), entry("同名曲", "Master", "13", 13.0, id=2)]
        result = usfs.merge(existing, [SheetRow("同名曲", "Lunatic", 14.9)])
        self.assertEqual(result.added, [entry("同名曲", "Lunatic", "14+", 14.9, id=3)])

    def test_辞書の変換先がない場合は追加しない(self):
        result = usfs.merge([], [SheetRow("曲名", "Master", 12.4)], {"曲名": "存在しない曲"})
        self.assertEqual(result.data, [])
        self.assertEqual(len(result.skipped), 1)

    def test_別々の曲が同じ譜面に当たった場合は何もしない(self):
        existing = [entry("曲名", "Master", "14", 14.3)]
        rows = [SheetRow("曲名 -A-", "Master", 14.4), SheetRow("曲名 -B-", "Master", 14.5)]
        result = usfs.merge(existing, rows, {"曲名 -A-": "曲名", "曲名 -B-": "曲名"})
        self.assertEqual(result.data, existing)
        self.assertEqual(len(result.skipped), 2)

    def test_シート内で譜面定数が食い違う場合は何もしない(self):
        existing = [entry("曲A", "Master", "14", 14.6)]
        rows = [SheetRow("曲A", "Master", 14.7), SheetRow("曲Ａ", "Master", 14.8)]
        result = usfs.merge(existing, rows)
        self.assertEqual(result.data, existing)
        self.assertEqual(len(result.skipped), 1)

    def test_シート内の重複が同じ譜面定数なら1件として扱う(self):
        rows = [SheetRow("曲B", "Master", 14.7), SheetRow("曲Ｂ", "Master", 14.7)]
        result = usfs.merge([], rows)
        self.assertEqual(result.data, [entry("曲B", "Master", "14+", 14.7)])


class RunTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dst = Path(tmp.name) / "score_const.json"
        self.aliases_file = Path(tmp.name) / "title_aliases.json"
        self.aliases_file.write_text("{}", encoding="utf-8")
        for name, value in (("DST", self.dst), ("ALIASES_FILE", self.aliases_file)):
            patcher = mock.patch.object(usfs, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def run_with(self, existing: list[dict], rows: list[SheetRow], dry_run: bool = False) -> None:
        usfs.write_json(self.dst, existing)
        with mock.patch.object(usfs, "fetch_sheet_rows", return_value=rows):
            usfs.run(dry_run)

    def test_変更があれば書き換える(self):
        self.run_with([entry("曲A", "Master", "14", 14.6)], [SheetRow("曲A", "Master", 14.7)])
        self.assertEqual(usfs.load_json(self.dst), [entry("曲A", "Master", "14", 14.7)])

    def test_曲名変換辞書を使って突き合わせる(self):
        self.aliases_file.write_text(json.dumps({"曲名": "曲名ー"}, ensure_ascii=False), encoding="utf-8")
        self.run_with([entry("曲名ー", "Master", "12", 12.3)], [SheetRow("曲名", "Master", 12.4)])
        self.assertEqual(usfs.load_json(self.dst), [entry("曲名ー", "Master", "12", 12.4)])

    def test_書き出しはextract_score_constと同じ書式(self):
        self.run_with([], [SheetRow("曲A", "Master", 14.0)])
        expected = json.dumps([entry("曲A", "Master", "14", 14.0)], ensure_ascii=False, indent=2) + "\n"
        self.assertEqual(self.dst.read_bytes().decode("utf-8"), expected)

    def test_変更がなければ書き換えない(self):
        existing = [entry("曲A", "Master", "14", 14.6)]
        usfs.write_json(self.dst, existing)
        mtime = self.dst.stat().st_mtime_ns
        with mock.patch.object(usfs, "fetch_sheet_rows", return_value=[SheetRow("曲A", "Master", 14.6)]), \
                mock.patch.object(usfs, "write_json") as write_json:
            usfs.run(dry_run=False)
        write_json.assert_not_called()
        self.assertEqual(self.dst.stat().st_mtime_ns, mtime)

    def test_dry_runでは書き換えない(self):
        existing = [entry("曲A", "Master", "14", 14.6)]
        self.run_with(existing, [SheetRow("曲A", "Master", 14.7)], dry_run=True)
        self.assertEqual(usfs.load_json(self.dst), existing)

    def test_取得に失敗した場合は書き換えずに終了コード1を返す(self):
        existing = [entry("曲A", "Master", "14", 14.6)]
        usfs.write_json(self.dst, existing)
        with mock.patch.object(usfs, "fetch_csv", side_effect=RuntimeError("取得失敗")), \
                self.assertLogs(usfs.logger, level="ERROR"):
            self.assertEqual(usfs.main([]), 1)
        self.assertEqual(usfs.load_json(self.dst), existing)


class LoadAliasesTest(unittest.TestCase):
    def load(self, text: str) -> dict:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "title_aliases.json"
            path.write_text(text, encoding="utf-8")
            return usfs.load_aliases(path)

    def test_曲名の対応を読み込む(self):
        self.assertEqual(self.load('{"曲名": "曲名ー"}'), {"曲名": "曲名ー"})

    def test_曲IDの指定を読み込む(self):
        self.assertEqual(self.load('{"曲名 -A-": {"id": 12}}'), {"曲名 -A-": 12})

    def test_形式が違う場合は例外(self):
        invalid = (
            '["曲名"]',
            '{"曲名": null}',
            '{"曲名": ["曲名ー"]}',
            '{"曲名": 12}',
            '{"曲名": {"id": "12"}}',
            '{"曲名": {"id": true}}',
            '{"曲名": {"id": 12, "title": "曲名ー"}}',
        )
        for text in invalid:
            with self.subTest(text=text), self.assertRaises(ValueError):
                self.load(text)

    def test_リポジトリの辞書を読み込める(self):
        aliases = usfs.load_aliases(usfs.ALIASES_FILE)
        self.assertIsInstance(aliases, dict)

    def test_リポジトリの辞書の変換先がscore_constにある(self):
        data = usfs.load_json(usfs.DST)
        usfs.validate_ids(data)
        ids = {entry["id"] for entry in data}
        titles = {usfs.normalize_title(entry["title"]) for entry in data}
        for src, dst in usfs.load_aliases(usfs.ALIASES_FILE).items():
            with self.subTest(src=src):
                if isinstance(dst, int):
                    self.assertIn(dst, ids)
                else:
                    self.assertIn(usfs.normalize_title(dst), titles)


class FetchSheetRowsTest(unittest.TestCase):
    def test_全シートを取得して連結する(self):
        with mock.patch.object(usfs, "fetch_csv", return_value=SHEET_CSV) as fetch_csv, \
                self.assertLogs(usfs.logger, level="INFO"):
            rows = usfs.fetch_sheet_rows()
        self.assertEqual(fetch_csv.call_count, len(usfs.SHEETS))
        self.assertEqual(len(rows), 3 * len(usfs.SHEETS))


if __name__ == "__main__":
    unittest.main()
