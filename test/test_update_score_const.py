"""scripts/update_score_const.py のテスト（実行: python -m unittest discover -s test -p "test_*.py"）"""

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import update_score_const as usc  # noqa: E402

# extract_score_const.py が読み取れる最小限の楽曲リストページ
ROW_HTML = """
<tr>
<td class="sort_title"><a href="/music/1">曲A &amp; B</a></td>
<td>MASTER</td>
<td class="sort_level">13+</td>
<td class="table-hidden-data sort_extra_level">13.7</td>
</tr>
"""


def make_page(rows: str) -> str:
    return f'<table><tbody class="list">{rows}</tbody></table>'


class FakeGit:
    """git() の代わりに、引数ごとに決めた出力を返して呼び出しを記録する。"""

    def __init__(self, outputs: dict[tuple, str] | None = None):
        self.outputs = outputs or {}
        self.calls: list[tuple] = []

    def __call__(self, *args: str) -> str:
        self.calls.append(args)
        return self.outputs.get(args, "")

    def called(self, *args: str) -> bool:
        return args in self.calls


def completed(returncode: int, stderr: str = "") -> subprocess.CompletedProcess:
    return subprocess.CompletedProcess(args=[], returncode=returncode, stdout="", stderr=stderr)


class FetchHtmlTest(unittest.TestCase):
    def test_curl_に_URL_と保存先を渡す(self):
        with mock.patch.object(usc.subprocess, "run", return_value=completed(0)) as run:
            usc.fetch_html("https://example.com/music", Path("out.html"))
        cmd = run.call_args.args[0]
        self.assertEqual(cmd[0], "curl")
        self.assertIn("--fail", cmd)
        self.assertEqual(cmd[cmd.index("--output") + 1], "out.html")
        self.assertEqual(cmd[-1], "https://example.com/music")

    def test_curl_が失敗したら例外にする(self):
        with mock.patch.object(usc.subprocess, "run", return_value=completed(22, "HTTP 403")):
            with self.assertRaisesRegex(RuntimeError, "HTTP 403"):
                usc.fetch_html("https://example.com/music", Path("out.html"))


class ExtractToTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.html = self.tmp / "page.html"
        self.json = self.tmp / "out.json"

    def test_抽出した件数を返す(self):
        self.html.write_text(make_page(ROW_HTML * 2), encoding="utf-8")
        self.assertEqual(usc.extract_to(self.html, self.json), 2)
        self.assertEqual(
            usc.load_json(self.json)[0],
            {"title": "曲A & B", "difficulty": "MASTER", "level": "13+", "const": 13.7},
        )

    def test_1件も取れなければ例外にする(self):
        self.html.write_text(make_page(""), encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "1件も"):
            usc.extract_to(self.html, self.json)

    def test_ページ構造が違えば例外にする(self):
        self.html.write_text("<html></html>", encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "抽出に失敗"):
            usc.extract_to(self.html, self.json)


class SyncWithRemoteTest(unittest.TestCase):
    def make_git(self, branch="main", ahead="0", status=""):
        return FakeGit({
            ("rev-parse", "--abbrev-ref", "HEAD"): branch,
            ("rev-list", "--count", "origin/main..HEAD"): ahead,
            ("status", "--porcelain", "--", "score_const.json"): status,
        })

    def test_問題なければリモートに追従する(self):
        git = self.make_git()
        with mock.patch.object(usc, "git", git):
            usc.sync_with_remote()
        self.assertTrue(git.called("fetch", "origin", "main"))
        self.assertTrue(git.called("merge", "--ff-only", "origin/main"))

    def test_main_ブランチでなければ中断する(self):
        git = self.make_git(branch="feature")
        with mock.patch.object(usc, "git", git):
            with self.assertRaisesRegex(RuntimeError, "ブランチ"):
                usc.sync_with_remote()
        self.assertFalse(git.called("merge", "--ff-only", "origin/main"))

    def test_未プッシュのコミットがあれば中断する(self):
        git = self.make_git(ahead="1")
        with mock.patch.object(usc, "git", git):
            with self.assertRaisesRegex(RuntimeError, "未プッシュ"):
                usc.sync_with_remote()
        self.assertFalse(git.called("merge", "--ff-only", "origin/main"))

    def test_score_const_json_に未コミットの変更があれば中断する(self):
        git = self.make_git(status=" M score_const.json")
        with mock.patch.object(usc, "git", git):
            with self.assertRaisesRegex(RuntimeError, "未コミット"):
                usc.sync_with_remote()
        self.assertFalse(git.called("merge", "--ff-only", "origin/main"))


class CommitAndPushTest(unittest.TestCase):
    def test_変更がなければコミットしない(self):
        git = FakeGit()
        with mock.patch.object(usc, "git", git):
            self.assertFalse(usc.commit_and_push())
        self.assertFalse(any(call[0] in ("commit", "push") for call in git.calls))

    def test_変更があれば_score_const_json_だけをコミットしてプッシュする(self):
        git = FakeGit({("status", "--porcelain", "--", "score_const.json"): " M score_const.json"})
        with mock.patch.object(usc, "git", git):
            self.assertTrue(usc.commit_and_push())
        self.assertTrue(git.called("commit", "-m", "譜面定数データを更新する", "--", "score_const.json"))
        self.assertTrue(git.called("push", "origin", "main"))


class RunTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.dst = self.tmp / "score_const.json"
        self.original = json.dumps([{"title": "旧データ"}])
        self.dst.write_text(self.original, encoding="utf-8")
        patches = [
            mock.patch.object(usc, "TMP_DIR", self.tmp / "tmp"),
            mock.patch.object(usc, "DST", self.dst),
            mock.patch.object(usc, "sync_with_remote"),
            mock.patch.object(usc, "commit_and_push"),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)

    def fake_fetch(self, page: str):
        def fetch(url: str, output: Path) -> None:
            output.write_text(page, encoding="utf-8")
        return mock.patch.object(usc, "fetch_html", side_effect=fetch)

    def test_抽出結果で置き換えてコミットする(self):
        with self.fake_fetch(make_page(ROW_HTML)):
            usc.run(dry_run=False)
        usc.sync_with_remote.assert_called_once()
        usc.commit_and_push.assert_called_once()
        self.assertEqual(usc.load_json(self.dst)[0]["title"], "曲A & B")

    def test_抽出に失敗したら_score_const_json_を書き換えない(self):
        with self.fake_fetch(make_page("")):
            with self.assertRaises(RuntimeError):
                usc.run(dry_run=False)
        usc.commit_and_push.assert_not_called()
        self.assertEqual(self.dst.read_text(encoding="utf-8"), self.original)

    def test_dry_run_では書き込みも_git_操作もしない(self):
        with self.fake_fetch(make_page(ROW_HTML)):
            usc.run(dry_run=True)
        usc.sync_with_remote.assert_not_called()
        usc.commit_and_push.assert_not_called()
        self.assertEqual(self.dst.read_text(encoding="utf-8"), self.original)


if __name__ == "__main__":
    unittest.main()
