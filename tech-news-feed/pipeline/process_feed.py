"""Categorize, deduplicate, rank, and summarize raw articles using the Gemini API."""

from __future__ import annotations

import hashlib
import logging
import os
import re
from typing import Any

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


def _fallback_process(
    articles: list[RawArticle], categories: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    seen_titles: set[str] = set()
    for art in articles:
        if _matches_exclusion_keywords(art):
            continue
        norm_title = _normalize_title(art.title)
        if norm_title in seen_titles:
            continue
        seen_titles.add(norm_title)
        cat_id = _fallback_categorize(art, categories)
        snippet = art.raw_content[:260].strip()
        if len(art.raw_content) > 260:
            snippet += "..."
        results.append(
            {
                "id": _make_article_id(art.url),
                "title": art.title,
                "url": art.url,
                "source": art.source_name,
                "published_at": art.published_at,
                "category_id": cat_id,
                "summary": snippet or art.title,
                "relevance_score": 7 if "company-blog" in art.source_tags else 6,
                "is_top_pick": "company-blog" in art.source_tags,
                "tags": art.source_tags[:3],
            }
        )
    return results


def _process_batch_with_gemini(
    client: genai.Client,
    model_name: str,
    batch: list[RawArticle],
    categories: list[dict[str, Any]],
    exclusions: list[str],
) -> list[ProcessedArticleItem]:
    cat_lines = "\n".join(
        f"- {c['id']}: {c['name']} — {c.get('description', '')}" for c in categories
    )
    exclusion_lines = "\n".join(f"- {rule}" for rule in exclusions) or "- None"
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
        f"{exclusion_lines}\n\n"
        "For each article below:\n"
        "1. Assign the single best `category_id` from the list above, or `'ignore'` if it matches "
        "any Exclusion Rule or is completely unrelated.\n"
        "   Note: Keep articles from company blogs (Coforge, Tata Elxsi, KPIT, Mercedes-Benz) "
        "ONLY when they relate to tech, engineering, software, mobility, or AI.\n"
        "2. Write a crisp 2-sentence technical `summary`.\n"
        "3. Rate `relevance_score` (1-10) and set `is_top_pick` to true only for high-signal "
        "product launches, engineering deep dives, or major announcements (score >= 8).\n"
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
    articles: list[RawArticle], config: dict[str, Any]
) -> list[dict[str, Any]]:
    """Process raw articles with Gemini API (with deterministic fallback)."""
    categories = config["categories"]
    exclusions = config.get("exclusions", [])
    valid_category_ids = {c["id"] for c in categories}
    model_name = config.get("gemini_model", "gemini-3.5-flash-lite")

    articles = [a for a in articles if not _matches_exclusion_keywords(a)]
    if not articles:
        return []

    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        logger.warning("GEMINI_API_KEY not set; using deterministic keyword fallback.")
        processed = _fallback_process(articles, categories)
        processed.sort(key=lambda x: (x["is_top_pick"], x["relevance_score"]), reverse=True)
        return processed

    client = genai.Client(api_key=api_key)
    batch_size = 15
    processed: list[dict[str, Any]] = []
    seen_titles: set[str] = set()

    for start in range(0, len(articles), batch_size):
        batch = articles[start : start + batch_size]
        try:
            items = _process_batch_with_gemini(client, model_name, batch, categories, exclusions)
            by_index = {item.index: item for item in items}
        except Exception as exc:
            logger.error("Gemini batch %d failed (%s); using fallback for batch.", start, exc)
            processed.extend(_fallback_process(batch, categories))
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

            processed.append(
                {
                    "id": _make_article_id(art.url),
                    "title": art.title,
                    "url": art.url,
                    "source": art.source_name,
                    "published_at": art.published_at,
                    "category_id": cat_id,
                    "summary": item.summary.strip(),
                    "relevance_score": item.relevance_score,
                    "is_top_pick": item.is_top_pick,
                    "tags": [t.lower().strip() for t in item.tags[:3]],
                }
            )

    processed.sort(
        key=lambda x: (x["is_top_pick"], x["relevance_score"], x["published_at"]),
        reverse=True,
    )
    logger.info("Processed %d curated articles", len(processed))
    return processed
