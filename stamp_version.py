#!/usr/bin/env python3
"""替樣式與程式檔的網址加上版本號（?v=...），讓訪客在更新後立刻拿到新檔。

用法:
  python3 stamp_version.py          更新所有版本號
  python3 stamp_version.py --check  只檢查，版本號過期時以 1 結束

版本號由 style.css、app.js、js/*.js 的內容算出，內容沒變就不會變。
合併到 main 後由 .github/workflows/stamp-version.yml 自動執行，平常不必手動跑。
"""
import hashlib
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
QUERY = r"(?:\?v=[0-9a-f]+)?"

# 每條規則的第 1 組是檔案路徑，第 2 組是結尾引號
IMPORT = re.compile(r'((?:\bfrom|\bimport)\s*\(?\s*["\']\.{1,2}/[^"\'?]+\.js)' + QUERY + r'(["\'])')
HTML_REF = re.compile(r'((?:href|src)="(?:style\.css|app\.js|js/[^"?]+\.js))' + QUERY + r'(")')
SW_ASSET = re.compile(r'("(?:style\.css|app\.js|js/[^"?]+\.js))' + QUERY + r'(")')
SW_CACHE = re.compile(r'(CACHE_NAME = "justtype-cache-)[^"]*(")')


def code_files(root):
    return [root / "style.css", root / "app.js", *sorted((root / "js").glob("*.js"))]


def read(path):
    return path.read_bytes().decode("utf-8")


def compute_version(root):
    digest = hashlib.sha256()
    for path in code_files(root):
        text = read(path)
        if path.suffix == ".js":
            text = IMPORT.sub(r"\1\2", text)  # 版本號本身不列入計算
        digest.update(f"{path.relative_to(root).as_posix()}\0{text}\0".encode("utf-8"))
    return digest.hexdigest()[:10]


def stamp(root, write=True):
    """回傳 (版本號, 需要更新的檔案)。"""
    version = compute_version(root)
    versioned = rf"\g<1>?v={version}\g<2>"
    rules = {path: [(IMPORT, versioned)] for path in code_files(root) if path.suffix == ".js"}
    rules[root / "index.html"] = [(HTML_REF, versioned)]
    rules[root / "sw.js"] = [(SW_ASSET, versioned), (SW_CACHE, rf"\g<1>{version}\g<2>")]

    changed = []
    for path, replacements in rules.items():
        before = after = read(path)
        for pattern, replacement in replacements:
            after = pattern.sub(replacement, after)
        if after != before:
            changed.append(path.relative_to(root).as_posix())
            if write:
                path.write_bytes(after.encode("utf-8"))
    return version, changed


if __name__ == "__main__":
    check = "--check" in sys.argv[1:]
    version, changed = stamp(ROOT, write=not check)
    print(f"version {version}: " + (", ".join(changed) if changed else "up to date"))
    sys.exit(1 if check and changed else 0)
