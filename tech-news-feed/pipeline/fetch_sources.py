"""Fetch news articles from configured RSS/Atom feeds and HTML company blogs."""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import quote_plus, urljoin, urlparse

import feedparser
import httpx
import trafilatura
from bs4 import BeautifulSoup
from dateutil import parser as date_parser

logger = logging.getLogger(__name__)

DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (compatible; TechNewsFeedBot/1.0; +https://github.com)"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
}


@dataclass
class RawArticle:
    """Normalized raw article before AI categorization and summarization."""

    title: str
    url: str
    source_name: str
    published_at: str
    raw_content: str
    image_url: str | None = None
    default_category: str | None = None
    source_tags: list[str] = field(default_factory=list)


def _clean_html(text: str) -> str:
    if not text:
        return ""
    soup = BeautifulSoup(text, "html.parser")
    cleaned = soup.get_text(" ", strip=True)
    return re.sub(r"\s+", " ", cleaned).strip()


def _parse_datetime(value: Any) -> datetime | None:
    if not value:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if hasattr(value, "tm_year"):
        return datetime(
            value.tm_year,
            value.tm_mon,
            value.tm_mday,
            value.tm_hour,
            value.tm_min,
            value.tm_sec,
            tzinfo=timezone.utc,
        )
    try:
        dt = date_parser.parse(str(value), fuzzy=True)
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except (ValueError, TypeError, OverflowError):
        return None


def fetch_rss_source(
    client: httpx.Client,
    source: dict[str, Any],
    cutoff_utc: datetime,
    max_items: int = 20,
) -> list[RawArticle]:
    """Fetch recent articles from an RSS or Atom feed."""
    url = source["url"]
    name = source["name"]
    articles: list[RawArticle] = []

    try:
        resp = client.get(url, follow_redirects=True)
        resp.raise_for_status()
    except Exception as exc:
        logger.warning("Failed to fetch RSS %s (%s): %s", name, url, exc)
        return articles

    feed = feedparser.parse(resp.text)
    for entry in feed.entries[:max_items]:
        link = entry.get("link")
        title = _clean_html(entry.get("title", ""))
        if not link or not title:
            continue

        pub_dt = (
            _parse_datetime(entry.get("published_parsed"))
            or _parse_datetime(entry.get("updated_parsed"))
            or _parse_datetime(entry.get("published"))
            or _parse_datetime(entry.get("updated"))
        )
        if pub_dt and pub_dt < cutoff_utc:
            continue

        summary_html = (
            entry.get("summary")
            or entry.get("description")
            or (entry.get("content", [{}])[0].get("value") if entry.get("content") else "")
        )
        raw_content = _clean_html(summary_html)[:2000]

        image_url: str | None = None
        media_thumbs = entry.get("media_thumbnail") or entry.get("media_content") or []
        if media_thumbs and isinstance(media_thumbs, list):
            image_url = media_thumbs[0].get("url")
        if not image_url:
            for enc in entry.get("enclosures", []):
                if str(enc.get("type", "")).startswith("image/"):
                    image_url = enc.get("href") or enc.get("url")
                    break
        if not image_url and summary_html:
            img_tag = BeautifulSoup(summary_html, "html.parser").find("img")
            if img_tag and img_tag.get("src"):
                image_url = urljoin(link, str(img_tag["src"]))

        articles.append(
            RawArticle(
                title=title,
                url=link.strip(),
                source_name=name,
                published_at=(pub_dt or datetime.now(timezone.utc)).isoformat(),
                raw_content=raw_content,
                image_url=image_url,
                default_category=source.get("default_category"),
                source_tags=list(source.get("tags", [])),
            )
        )

    logger.info("RSS %s: collected %d recent items", name, len(articles))
    return articles


def _extract_article_body(html: str) -> str:
    extracted = trafilatura.extract(html, include_comments=False, include_tables=False)
    if extracted:
        return re.sub(r"\s+", " ", extracted).strip()[:2500]
    soup = BeautifulSoup(html, "html.parser")
    paragraphs = [p.get_text(" ", strip=True) for p in soup.find_all("p")]
    return " ".join(paragraphs)[:2500]


def fetch_html_source(
    client: httpx.Client,
    source: dict[str, Any],
    max_links: int = 8,
) -> list[RawArticle]:
    """Scrape recent article links from a company blog/newsroom listing page."""
    base_url = source["url"]
    name = source["name"]
    selector = source.get("link_selector", "article a[href], h2 a[href], h3 a[href]")
    articles: list[RawArticle] = []

    try:
        resp = client.get(base_url, follow_redirects=True)
        resp.raise_for_status()
    except Exception as exc:
        logger.warning("Failed to fetch HTML listing %s (%s): %s", name, base_url, exc)
        return articles

    soup = BeautifulSoup(resp.text, "html.parser")
    seen_urls: set[str] = set()
    candidate_links: list[tuple[str, str]] = []
    base_netloc = urlparse(base_url).netloc

    for anchor in soup.select(selector):
        href = anchor.get("href")
        if not href:
            continue
        full_url = urljoin(base_url, href).split("#")[0].rstrip("/")
        if full_url == base_url.rstrip("/") or full_url in seen_urls:
            continue
        if urlparse(full_url).netloc != base_netloc:
            continue
        # Skip obvious non-article utility pages
        if any(skip in full_url.lower() for skip in ("/tag/", "/category/", "/author/", "/page/")):
            continue
        seen_urls.add(full_url)
        link_text = anchor.get_text(" ", strip=True)
        candidate_links.append((full_url, link_text))
        if len(candidate_links) >= max_links:
            break

    for article_url, fallback_title in candidate_links:
        try:
            art_resp = client.get(article_url, follow_redirects=True)
            art_resp.raise_for_status()
        except Exception as exc:
            logger.debug("Skipping %s: %s", article_url, exc)
            continue

        art_soup = BeautifulSoup(art_resp.text, "html.parser")
        og_title = art_soup.find("meta", property="og:title")
        h1 = art_soup.find("h1")
        title = (
            (og_title.get("content") if og_title else None)
            or (h1.get_text(" ", strip=True) if h1 else None)
            or fallback_title
        )
        title = re.sub(r"\s+", " ", str(title or "")).strip()
        if len(title) < 8:
            continue

        pub_meta = (
            art_soup.find("meta", property="article:published_time")
            or art_soup.find("meta", attrs={"name": "publish-date"})
            or art_soup.find("time")
        )
        pub_raw = (
            pub_meta.get("content") or pub_meta.get("datetime") or pub_meta.get_text(strip=True)
            if pub_meta
            else None
        )
        pub_dt = _parse_datetime(pub_raw) or datetime.now(timezone.utc)
        og_image = (
            art_soup.find("meta", property="og:image")
            or art_soup.find("meta", attrs={"name": "twitter:image"})
        )
        image_url = (
            urljoin(article_url, str(og_image.get("content")))
            if og_image and og_image.get("content")
            else None
        )
        body = _extract_article_body(art_resp.text)

        articles.append(
            RawArticle(
                title=title,
                url=article_url,
                source_name=name,
                published_at=pub_dt.isoformat(),
                raw_content=body,
                image_url=image_url,
                default_category=source.get("default_category"),
                source_tags=list(source.get("tags", [])),
            )
        )

    logger.info("HTML %s: collected %d items", name, len(articles))
    return articles


def fetch_all_sources(config: dict[str, Any]) -> list[RawArticle]:
    """Fetch articles from all enabled sources in config."""
    lookback_hours = int(config.get("lookback_hours", 36))
    cutoff_utc = datetime.now(timezone.utc) - timedelta(hours=lookback_hours)
    all_articles: list[RawArticle] = []

    with httpx.Client(headers=DEFAULT_HEADERS, timeout=20.0) as client:
        for source in config.get("sources", []):
            src_type = source.get("type", "rss").lower()
            if src_type == "rss":
                all_articles.extend(fetch_rss_source(client, source, cutoff_utc))
            elif src_type == "google_news":
                query = source.get("query", "").strip()
                if not query:
                    logger.warning("Google News source '%s' missing query", source.get("name"))
                    continue
                gnews_url = (
                    f"https://news.google.com/rss/search?q={quote_plus(query + ' when:2d')}"
                    "&hl=en-US&gl=US&ceid=US:en"
                )
                gnews_source = {**source, "url": gnews_url}
                all_articles.extend(fetch_rss_source(client, gnews_source, cutoff_utc, max_items=15))
            elif src_type == "html":
                all_articles.extend(fetch_html_source(client, source))
            else:
                logger.warning("Unknown source type '%s' for %s", src_type, source.get("name"))

    # Deduplicate by normalized URL
    deduped: list[RawArticle] = []
    seen_urls: set[str] = set()
    for art in all_articles:
        norm_url = art.url.rstrip("/").lower()
        if norm_url not in seen_urls:
            seen_urls.add(norm_url)
            deduped.append(art)

    logger.info("Total unique raw articles fetched: %d", len(deduped))
    return deduped
