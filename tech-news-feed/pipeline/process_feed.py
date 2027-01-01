"""Categorize, deduplicate, personalize, rank, and summarize raw articles using Gemini."""

from __future__ import annotations

import hashlib
import json
import logging
import math
import os
import re
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from dateutil import parser as date_parser
from google import genai
from pydantic import BaseModel, Field

from fetch_sources import RawArticle

logger = logging.getLogger(__name__)


class ProcessedArticleItem(BaseModel):
    """Structured Gemini output for a single article."""

    index: int = Field(description="0-based index of the article in the input batch.")
    category_id: str = Field(
        description="Matching category id from the provided list, or 'ignore' if off-topic."
    )
    summary: str = Field(
        description="Concise 2-sentence technical summary highlighting key facts or impact."
    )
    relevance_score: int = Field(
        ge=1, le=10, description="Relevance and technical signal score from 1 (low) to 10 (high)."
    )
    is_top_pick: bool = Field(
        description="True if this is a high-impact launch, engineering insight, or major news."
    )
    tags: list[str] = Field(
        description="1 to 3 short lowercase topic tags (e.g. 'sdv', 'foc', 'quantization')."
    )
    duplicate_of_index: int | None = Field(
        default=None,
        description="If this covers the exact same announcement as an earlier item in the batch, its index; else null.",
    )


class BatchProcessResponse(BaseModel):
    """Structured batch response from Gemini."""

    items: list[ProcessedArticleItem]


def _make_article_id(url: str) -> str:
    return hashlib.sha256(url.encode("utf-8")).hexdigest()[:12]


def _normalize_title(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", title.lower()).strip()


EXCLUSION_KEYWORDS = (
    "share price",
    "stock price",
    "target price",
    "buy rating",
    "sell rating",
    "quarterly results",
    "earnings call",
    "q1 results",
    "q2 results",
    "q3 results",
    "q4 results",
    "dividend",
    "market cap",
    "protest",
    "bike taxi",
    "auto rickshaw",
    "autorickshaw",
    "hunger strike",
    "traffic jam",
    "election",
    "parliament",
    "prime minister",
    "chief minister",
    "political party",
    "sales figures",
    "monthly sales",
    "dealership",
    "ex-showroom",
    "price hike",
    "facelift",
    "test drive",
    "car review",
)


def _matches_exclusion_keywords(article: RawArticle) -> bool:
    text = f"{article.title} {article.raw_content[:300]}".lower()
    return any(kw in text for kw in EXCLUSION_KEYWORDS)


def _load_feedback(feedback_path: Path | None) -> dict[str, list[dict[str, Any]]]:
    if not feedback_path or not feedback_path.exists():
        return {"likes": [], "dislikes": []}
    try:
        data = json.loads(feedback_path.read_text(encoding="utf-8"))
        return {
            "likes": list(data.get("likes", [])),
            "dislikes": list(data.get("dislikes", [])),
        }
    except Exception as exc:
        logger.warning("Failed to read feedback.json (%s); proceeding without it.", exc)
        return {"likes": [], "dislikes": []}


def _decay_weight(timestamp_str: str | None, half_life_days: float = 21.0) -> float:
    if not timestamp_str:
        return 1.0
    try:
        dt = date_parser.parse(timestamp_str)
        if not dt.tzinfo:
            dt = dt.replace(tzinfo=timezone.utc)
        age_days = max(0.0, (datetime.now(timezone.utc) - dt).total_seconds() / 86400.0)
        return math.exp(-age_days / half_life_days)
    except Exception:
        return 1.0


def _build_taste_profile(feedback: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
    source_scores: dict[str, float] = defaultdict(float)
    category_scores: dict[str, float] = defaultdict(float)
    tag_scores: dict[str, float] = defaultdict(float)

    for item in feedback.get("likes", []):
        w = 1.5 * _decay_weight(item.get("timestamp"))
        if item.get("source"):
            source_scores[item["source"]] += w
        if item.get("category_id"):
            category_scores[item["category_id"]] += w * 0.7
        for tag in item.get("tags", []):
            tag_scores[str(tag).lower()] += w

    for item in feedback.get("dislikes", []):
        w = -2.0 * _decay_weight(item.get("timestamp"))
        if item.get("source"):
            source_scores[item["source"]] += w * 0.7
        if item.get("category_id"):
            category_scores[item["category_id"]] += w * 0.4
        for tag in item.get("tags", []):
            tag_scores[str(tag).lower()] += w

    disliked_ids = {str(item.get("id")) for item in feedback.get("dislikes", []) if item.get("id")}
    return {
        "source_scores": dict(source_scores),
        "category_scores": dict(category_scores),
        "tag_scores": dict(tag_scores),
        "disliked_ids": disliked_ids,
        "recent_likes": feedback.get("likes", [])[:20],
        "recent_dislikes": feedback.get("dislikes", [])[:20],
    }


def _apply_personalization(
    article: dict[str, Any], taste: dict[str, Any]
) -> dict[str, Any]:
    delta = 0.0
    reasons: list[str] = []

    src_score = taste["source_scores"].get(article["source"], 0.0)
    if src_score != 0.0:
        delta += max(-1.5, min(1.5, src_score * 0.4))
        if src_score >= 1.0:
            reasons.append(article["source"])

    cat_score = taste["category_scores"].get(article["category_id"], 0.0)
    if cat_score != 0.0:
        delta += max(-1.0, min(1.0, cat_score * 0.25))

    best_tag: tuple[str, float] | None = None
    for tag in article.get("tags", []):
        t_score = taste["tag_scores"].get(tag.lower(), 0.0)
        if t_score != 0.0:
            delta += max(-1.5, min(1.5, t_score * 0.45))
            if t_score > 0.8 and (best_tag is None or t_score > best_tag[1]):
                best_tag = (tag, t_score)

    if best_tag:
        reasons.insert(0, f"#{best_tag[0]}")

    clamped_delta = max(-3.0, min(4.0, delta))
    personalized_score = round(article["relevance_score"] + clamped_delta, 2)
    article["personalized_score"] = personalized_score

    if reasons:
        article["recommend_reason"] = f"Boosted by {', '.join(reasons[:2])}"
    elif article.get("is_top_pick"):
        article["recommend_reason"] = "High-signal engineering pick"

    return article


def _fallback_categorize(article: RawArticle, categories: list[dict[str, Any]]) -> str:
    text = f"{article.title} {article.raw_content}".lower()
    keyword_map = {
        "physics-informed-ml": ["pinn", "physics-informed", "physics informed", "neural operator", "pde"],
        "motor-controls": ["motor", "bldc", "pmsm", "inverter", "foc", "field oriented", "actuator", "powertrain"],
        "edge-ai-inference": ["edge ai", "tinyml", "onnx", "tensorrt", "quantiz", "npu", "on-device", "inference"],
        "physical-ai": ["physical ai", "embodied", "robot", "humanoid", "sim-to-real", "manipulation", "vla"],
        "automotive": ["automotive", "vehicle", "ev ", "adas", "autonomous", "sdv", "mercedes", "kpit", "tata elxsi"],
        "embedded-systems": ["embedded", "rtos", "mcu", "firmware", "autosar", "can bus", "microcontroller", "fpga"],
        "controls": ["control", "mpc", "kalman", "pid", "state estimation", "closed-loop", "digital twin"],
        "deep-learning": ["deep learning", "transformer", "neural network", "llm", "diffusion", "foundation model"],
        "machine-learning": ["machine learning", "mlops", "dataset", "gradient", "classifier", "regression"],
    }
    valid_ids = {c["id"] for c in categories}
    for cat_id, keywords in keyword_map.items():
        if cat_id in valid_ids and any(kw in text for kw in keywords):
            return cat_id
    if article.default_category and article.default_category in valid_ids:
        return article.default_category
    return categories[0]["id"]


def _fallback_process(
    articles: list[RawArticle],
    categories: list[dict[str, Any]],
    taste: dict[str, Any],
) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    seen_titles: set[str] = set()
    for art in articles:
        if _matches_exclusion_keywords(art):
            continue
        art_id = _make_article_id(art.url)
        if art_id in taste["disliked_ids"]:
            continue
        norm_title = _normalize_title(art.title)
        if norm_title in seen_titles:
            continue
        seen_titles.add(norm_title)
        cat_id = _fallback_categorize(art, categories)
        snippet = art.raw_content[:260].strip()
        if len(art.raw_content) > 260:
            snippet += "..."
        item = {
            "id": art_id,
            "title": art.title,
            "url": art.url,
            "source": art.source_name,
            "published_at": art.published_at,
            "category_id": cat_id,
            "summary": snippet or art.title,
            "image_url": art.image_url,
            "relevance_score": 7 if "company-blog" in art.source_tags else 6,
            "is_top_pick": "company-blog" in art.source_tags,
            "tags": art.source_tags[:3],
        }
        results.append(_apply_personalization(item, taste))
    return results


def _process_batch_with_gemini(
    client: genai.Client,
    model_name: str,
    batch: list[RawArticle],
    categories: list[dict[str, Any]],
    exclusions: list[str],
    taste: dict[str, Any],
) -> list[ProcessedArticleItem]:
    cat_lines = "\n".join(
        f"- {c['id']}: {c['name']} — {c.get('description', '')}" for c in categories
    )
    exclusion_lines = "\n".join(f"- {rule}" for rule in exclusions) or "- None"

    likes_lines = "\n".join(
        f"- {x.get('title', '')} [{x.get('source', '')} | {', '.join(x.get('tags', []))}]"
        for x in taste["recent_likes"]
    )
    dislikes_lines = "\n".join(
        f"- {x.get('title', '')} [{x.get('source', '')} | {', '.join(x.get('tags', []))}]"
        for x in taste["recent_dislikes"]
    )
    taste_section = ""
    if likes_lines or dislikes_lines:
        taste_section = (
            "\nUser Taste Profile (learned from past Like / Remove clicks):\n"
            f"Liked examples (boost similar engineering depth/topics):\n{likes_lines or '- None yet'}\n"
            f"Disliked/Removed examples (demote or set category_id to 'ignore' for similar noise):\n"
            f"{dislikes_lines or '- None yet'}\n"
        )

    article_lines = "\n\n".join(
        f"[{idx}] Source: {art.source_name} | Tags: {', '.join(art.source_tags)}\n"
        f"Title: {art.title}\n"
        f"Excerpt: {art.raw_content[:900]}"
        for idx, art in enumerate(batch)
    )

    prompt = (
        "You are a technical news curator for an engineer specializing in automotive, "
        "motor controls, edge AI inference, physical AI, ML/DL, controls, embedded systems, "
        "and physics-informed ML.\n\n"
        "Allowed category IDs:\n"
        f"{cat_lines}\n\n"
        "Exclusion Rules (MUST set category_id to 'ignore' if an article matches any of these):\n"
        f"{exclusion_lines}\n"
        f"{taste_section}\n"
        "For each article below:\n"
        "1. Assign the single best `category_id` from the list above, or `'ignore'` if it matches "
        "any Exclusion Rule, resembles the user's Disliked examples, or is completely unrelated.\n"
        "   Note: Keep articles from company blogs (Coforge, Tata Elxsi, KPIT, Mercedes-Benz) "
        "ONLY when they relate to tech, engineering, software, mobility, or AI.\n"
        "2. Write a crisp 2-sentence technical `summary`.\n"
        "3. Rate `relevance_score` (1-10) factoring in the user's Liked examples, and set `is_top_pick` "
        "to true only for high-signal product launches, engineering deep dives, or major announcements (score >= 8).\n"
        "4. Provide 1-3 short lowercase `tags`.\n"
        "5. If an article is about the exact same announcement as an earlier item in this batch, "
        "set `duplicate_of_index` to that earlier index.\n\n"
        f"Articles:\n{article_lines}"
    )

    interaction = client.interactions.create(
        model=model_name,
        input=prompt,
        response_format={
            "type": "text",
            "mime_type": "application/json",
            "schema": BatchProcessResponse.model_json_schema(),
        },
        store=False,
    )
    parsed = BatchProcessResponse.model_validate_json(interaction.output_text)
    return parsed.items


def process_articles(
    articles: list[RawArticle],
    config: dict[str, Any],
    feedback_path: Path | None = None,
) -> list[dict[str, Any]]:
    """Process raw articles with Gemini API and personalize with user feedback."""
    categories = config["categories"]
    exclusions = config.get("exclusions", [])
    valid_category_ids = {c["id"] for c in categories}
    model_name = config.get("gemini_model", "gemini-3.5-flash-lite")

    feedback = _load_feedback(feedback_path)
    taste = _build_taste_profile(feedback)

    articles = [
        a
        for a in articles
        if not _matches_exclusion_keywords(a)
        and _make_article_id(a.url) not in taste["disliked_ids"]
    ]
    if not articles:
        return []

    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        logger.warning("GEMINI_API_KEY not set; using deterministic keyword fallback.")
        processed = _fallback_process(articles, categories, taste)
        processed.sort(
            key=lambda x: (x["is_top_pick"], x["personalized_score"], x["published_at"]),
            reverse=True,
        )
        return processed

    client = genai.Client(api_key=api_key)
    batch_size = 15
    processed: list[dict[str, Any]] = []
    seen_titles: set[str] = set()

    for start in range(0, len(articles), batch_size):
        batch = articles[start : start + batch_size]
        try:
            items = _process_batch_with_gemini(client, model_name, batch, categories, exclusions, taste)
            by_index = {item.index: item for item in items}
        except Exception as exc:
            logger.error("Gemini batch %d failed (%s); using fallback for batch.", start, exc)
            processed.extend(_fallback_process(batch, categories, taste))
            continue

        for idx, art in enumerate(batch):
            item = by_index.get(idx)
            if not item:
                continue
            if item.category_id == "ignore" or item.duplicate_of_index is not None:
                continue
            cat_id = (
                item.category_id
                if item.category_id in valid_category_ids
                else _fallback_categorize(art, categories)
            )
            norm_title = _normalize_title(art.title)
            if norm_title in seen_titles:
                continue
            seen_titles.add(norm_title)

            art_dict = {
                "id": _make_article_id(art.url),
                "title": art.title,
                "url": art.url,
                "source": art.source_name,
                "published_at": art.published_at,
                "category_id": cat_id,
                "summary": item.summary.strip(),
                "image_url": art.image_url,
                "relevance_score": item.relevance_score,
                "is_top_pick": item.is_top_pick,
                "tags": [t.lower().strip() for t in item.tags[:3]],
            }
            processed.append(_apply_personalization(art_dict, taste))

    processed.sort(
        key=lambda x: (x["is_top_pick"], x["personalized_score"], x["published_at"]),
        reverse=True,
    )
    logger.info("Processed %d curated articles", len(processed))
    return processed
