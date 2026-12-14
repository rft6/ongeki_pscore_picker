"""OngekiScoreLog の楽曲リストから score_const.json を作成し、変更があればコミットしてプッシュする。

Windows のタスクスケジューラーから定期実行する想定（登録は scripts/register_update_task.ps1）。
実行ログは logs/update_score_const.log に出力する。

使い方:
    python scripts/update_score_const.py [--dry-run]

--dry-run を付けると取得と抽出だけを行い、score_const.json の書き換えと git 操作は行わない。
"""

import argparse
import json
import logging
import shutil
import subprocess
import sys
from logging.handlers import RotatingFileHandler
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXTRACT_SCRIPT = ROOT / "scripts" / "extract_score_const.py"
TMP_DIR = ROOT / "tmp"
DST = ROOT / "score_const.json"
LOG_FILE = ROOT / "logs" / "update_score_const.log"

URL = "https://ongeki-score.net/music"
BRANCH = "main"
COMMIT_MESSAGE = "譜面定数データを更新する"

# 取得失敗時の再試行回数と間隔（秒）、1回あたりの制限時間（秒）
FETCH_RETRIES = 3
FETCH_RETRY_DELAY = 10
FETCH_TIMEOUT = 120

# pythonw.exe から子プロセスを起動したときにコンソール画面が出ないようにする
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)

logger = logging.getLogger("update_score_const")


def git(*args: str) -> str:
    """リポジトリ直下で git を実行し、標準出力を返す。失敗時は例外を送出する。"""
    result = subprocess.run(
        ["git", *args],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        creationflags=NO_WINDOW,
    )
    if result.returncode != 0:
        raise RuntimeError(f"git {' '.join(args)} が失敗しました: {result.stderr.strip()}")
    return result.stdout.strip()


def fetch_html(url: str, output: Path) -> None:
    """curl でページを取得して output に保存する。

    Python 標準の urllib はユーザーエージェントで弾かれる（403）ため、Windows 標準の curl を使う。
    """
    result = subprocess.run(
        [
            "curl", "--fail", "--silent", "--show-error", "--location",
            "--retry", str(FETCH_RETRIES), "--retry-delay", str(FETCH_RETRY_DELAY),
            "--max-time", str(FETCH_TIMEOUT),
            "--output", str(output),
            url,
        ],
        capture_output=True,
        text=True,
        errors="replace",
        creationflags=NO_WINDOW,
    )
    if result.returncode != 0:
        raise RuntimeError(f"{url} の取得に失敗しました: {result.stderr.strip()}")


def load_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def extract_to(html_path: Path, json_path: Path) -> int:
    """extract_score_const.py で HTML から JSON を作成し、件数を返す。

    ページ構造の変化などで1件も取れなかった場合は、空のデータを使わないよう例外を送出する。
    """
    result = subprocess.run(
        [sys.executable, str(EXTRACT_SCRIPT), str(html_path), str(json_path)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        errors="replace",
        creationflags=NO_WINDOW,
    )
    if result.returncode != 0:
        raise RuntimeError(f"譜面定数データの抽出に失敗しました: {result.stderr.strip()}")
    count = len(load_json(json_path))
    if count == 0:
        raise RuntimeError("譜面定数データが1件も取得できませんでした")
    return count


def sync_with_remote() -> None:
    """リモートの最新状態に追従する。自動コミットで手元の作業を巻き込まないよう、怪しい状態なら中断する。"""
    branch = git("rev-parse", "--abbrev-ref", "HEAD")
    if branch != BRANCH:
        raise RuntimeError(f"{BRANCH} ブランチではないため中断します（現在: {branch}）")

    git("fetch", "origin", BRANCH)
    # 未プッシュのコミットがあると、それも一緒にプッシュしてしまうため中断する
    if int(git("rev-list", "--count", f"origin/{BRANCH}..HEAD")) > 0:
        raise RuntimeError("未プッシュのコミットがあるため中断します")
    if git("status", "--porcelain", "--", DST.name):
        raise RuntimeError(f"{DST.name} に未コミットの変更があるため中断します")

    git("merge", "--ff-only", f"origin/{BRANCH}")


def commit_and_push() -> bool:
    """score_const.json に変更があればコミットしてプッシュする。コミットしたかどうかを返す。"""
    if not git("status", "--porcelain", "--", DST.name):
        logger.info("%s に変更はありません", DST.name)
        return False

    # パスを指定して、ほかにステージ済みの変更があってもコミットに含めないようにする
    git("commit", "-m", COMMIT_MESSAGE, "--", DST.name)
    git("push", "origin", BRANCH)
    logger.info("%s の変更をコミットしてプッシュしました", DST.name)
    return True


def run(dry_run: bool) -> None:
    if not dry_run:
        sync_with_remote()

    TMP_DIR.mkdir(exist_ok=True)
    html_path = TMP_DIR / "score_const.html"
    json_path = TMP_DIR / "score_const.json"

    logger.info("%s を取得します", URL)
    fetch_html(URL, html_path)

    count = extract_to(html_path, json_path)
    logger.info("%s 件を抽出しました", count)

    if dry_run:
        # 作業ツリーは改行コードが変換されている場合があるため、バイト列ではなく内容で比較する
        changed = load_json(json_path) != load_json(DST)
        logger.info("dry-run のため書き込みません（%s: %s）", DST.name, "変更あり" if changed else "変更なし")
        return

    # 抽出結果の確認が済んでから置き換える
    shutil.copyfile(json_path, DST)
    commit_and_push()


def setup_logging() -> None:
    LOG_FILE.parent.mkdir(exist_ok=True)
    formatter = logging.Formatter("%(asctime)s [%(levelname)s] %(message)s")

    file_handler = RotatingFileHandler(LOG_FILE, maxBytes=1_000_000, backupCount=3, encoding="utf-8")
    file_handler.setFormatter(formatter)
    logger.addHandler(file_handler)

    # pythonw.exe で実行した場合は標準エラー出力がないためファイルにのみ出力する
    if sys.stderr is not None:
        stream_handler = logging.StreamHandler()
        stream_handler.setFormatter(formatter)
        logger.addHandler(stream_handler)

    logger.setLevel(logging.INFO)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="譜面定数データを更新する")
    parser.add_argument("--dry-run", action="store_true", help="取得と抽出だけを行い、書き込みと git 操作はしない")
    args = parser.parse_args(argv)

    setup_logging()
    try:
        run(args.dry_run)
    except Exception:
        logger.exception("譜面定数データの更新に失敗しました")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
