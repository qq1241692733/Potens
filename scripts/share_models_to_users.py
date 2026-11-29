#!/usr/bin/env python3
"""Copy the administrator's model catalog into each account's own settings.

Ordinary accounts resolve models from ``data/users/<uid>/user/settings/
model_catalog.json`` and never from the shared admin catalog — that is the
security rule which keeps the administrator's API keys out of other people's
option lists. The flip side is that a fresh ordinary account has no usable
provider at all.

For a small deployment that *wants* everyone on the same key (a public/shared
account, a handful of colleagues), the supported way to express that is to give
each account the same catalog file. This script does exactly that, offline, with
no application change:

    python scripts/share_models_to_users.py --dry-run
    python scripts/share_models_to_users.py              # only missing files
    python scripts/share_models_to_users.py --force      # overwrite existing

Re-run it after the administrator changes models, otherwise the copies drift.

The copied file contains real credentials. It lives in the same per-user tree
that the account's own settings page already owns, and the web UI redacts
secrets on read, but anyone with shell access to the data volume can see it —
the same is true of the admin copy.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import shutil
import sys


def load_json(path: Path, default: dict) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else default
    except FileNotFoundError:
        return default
    except Exception as exc:  # malformed file should stop the script, not skip it
        raise SystemExit(f"无法解析 {path}: {exc}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", default="data", help="部署的 data 目录（默认 ./data）")
    parser.add_argument("--force", action="store_true", help="覆盖已存在的用户配置")
    parser.add_argument("--dry-run", action="store_true", help="只打印将要做的事")
    args = parser.parse_args(argv)

    data_dir = Path(args.data_dir).resolve()
    admin_catalog = data_dir / "user" / "settings" / "model_catalog.json"
    if not admin_catalog.is_file():
        print(f"找不到管理员配置：{admin_catalog}", file=sys.stderr)
        print("先以管理员身份登录并在「设置 → 模型」里添加一个可用的模型服务。", file=sys.stderr)
        return 1

    catalog = load_json(admin_catalog, {})
    profiles = (catalog.get("services", {}).get("llm", {}) or {}).get("profiles", []) or []
    if not profiles:
        print("管理员配置里还没有任何 LLM 档案，复制过去也是空的；先用管理员账号配置模型。")
        return 1

    users_file = data_dir / "system" / "auth" / "users.json"
    users = load_json(users_file, {})
    if not users:
        print(f"没有账号记录（{users_file}），先创建账号。")
        return 1

    copied = skipped = 0
    for username, record in users.items():
        if not isinstance(record, dict):
            continue
        if str(record.get("role") or "user") == "admin":
            print(f"- {username}: 管理员，跳过")
            continue
        user_id = str(record.get("id") or "")
        if not user_id:
            print(f"- {username}: 记录缺少 id，跳过")
            continue
        target = data_dir / "users" / user_id / "user" / "settings" / "model_catalog.json"
        if target.exists() and not args.force:
            print(f"- {username}: 已有个人配置，跳过（--force 可覆盖）")
            skipped += 1
            continue
        print(f"- {username}: {'将写入' if args.dry_run else '写入'} {target}")
        if not args.dry_run:
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(admin_catalog, target)
        copied += 1

    print(f"完成：{'待' if args.dry_run else ''}复制 {copied} 个，跳过 {skipped} 个。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
