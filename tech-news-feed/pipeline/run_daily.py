"""Daily orchestrator: fetch sources, process with Gemini, and write JSON feeds."""

from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import yaml

from fetch_sources import fetch_all_sources
from process_feed import process_articles

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("run_daily")

ROOT_DIR = Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT_DIR / "config" / "sources.yaml"
FEEDBACK_PATH = ROOT_DIR / "config" / "feedback.json"
DATA_DIR = ROOT_DIR / "public" / "data"


def load_config() -> dict:
    with CONFIG_PATH.open("r", encoding="utf-8") as fh:
        return yaml.safe_load(fh)


def update_index_manifest(
    data_dir: Path,
    config: dict,
    today_str: str,
    today_count: int,
) -> None:
    retention_days = int(config.get("archive_retention_days", 45))
    cutoff_date = (datetime.now(timezone.utc) - timedelta(days=retention_days)).strftime("%Y-%m-%d")

    available_dates: list[dict] = []
    for path in sorted(data_dir.glob("????-??-??.json"), reverse=True):
        date_str = path.stem
        if date_str < cutoff_date:
            path.unlink(missing_ok=True)
            logger.info("Pruned expired archive file: %s", path.name)
            continue
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
            count = len(payload.get("articles", []))
        except Exception:
            count = 0
        available_dates.append({"date": date_str, "article_count": count})

    manifest = {
        "latest_date": today_str,
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "timezone": config.get("timezone", "Asia/Kolkata"),
        "categories": config.get("categories", []),
        "dates": available_dates,
        "latest_count": today_count,
    }
    (data_dir / "index.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )


def main() -> None:
    config = load_config()
    tz_name = config.get("timezone", "Asia/Kolkata")
    now_local = datetime.now(ZoneInfo(tz_name))
    today_str = now_local.strftime("%Y-%m-%d")

    DATA_DIR.mkdir(parents=True, exist_ok=True)

    raw_articles = fetch_all_sources(config)
    curated_articles = process_articles(raw_articles, config, feedback_path=FEEDBACK_PATH)

    daily_payload = {
        "date": today_str,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "timezone": tz_name,
        "article_count": len(curated_articles),
        "articles": curated_articles,
    }
    out_file = DATA_DIR / f"{today_str}.json"
    out_file.write_text(
        json.dumps(daily_payload, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    logger.info("Wrote %s (%d articles)", out_file, len(curated_articles))

    update_index_manifest(DATA_DIR, config, today_str, len(curated_articles))
    logger.info("Updated %s", DATA_DIR / "index.json")


if __name__ == "__main__":
    main()
