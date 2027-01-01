import { useState } from "react";
import { Bookmark, CheckCircle2, ExternalLink, Sparkles, ThumbsUp, Trash2 } from "lucide-react";
import { Article } from "../types";

interface TopPicksBentoProps {
  articles: Article[];
  categoryNameMap: Record<string, string>;
  readIds: Set<string>;
  bookmarks: Record<string, Article>;
  likedIds: Set<string>;
  onToggleRead: (id: string) => void;
  onToggleBookmark: (article: Article) => void;
  onToggleLike: (article: Article) => void;
  onDismiss: (article: Article) => void;
  onOpenArticle: (id: string) => void;
}

function getHostname(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

function BentoCard({
  article,
  variant,
  categoryName,
  isRead,
  isBookmarked,
  isLiked,
  onToggleRead,
  onToggleBookmark,
  onToggleLike,
  onDismiss,
  onOpenArticle,
}: {
  article: Article;
  variant: "is-lead" | "is-secondary" | "is-mini";
  categoryName: string;
  isRead: boolean;
  isBookmarked: boolean;
  isLiked: boolean;
  onToggleRead: (id: string) => void;
  onToggleBookmark: (article: Article) => void;
  onToggleLike: (article: Article) => void;
  onDismiss: (article: Article) => void;
  onOpenArticle: (id: string) => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const [faviconFailed, setFaviconFailed] = useState(false);
  const host = getHostname(article.url);
  const showCoverImg = Boolean(article.image_url && !imgFailed);
  const displayScore = article.personalized_score ?? article.relevance_score;

  return (
    <article
      className={`bento-card ${variant} ${isRead ? "is-read" : ""}`}
      data-cat={article.category_id}
    >
      <div className="bento-cover">
        {showCoverImg ? (
          <img
            src={article.image_url ?? undefined}
            alt={article.title}
            loading="lazy"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <div className="bento-cover-fallback">
            <span className="category-badge">{categoryName}</span>
          </div>
        )}
        <div className="bento-cover-scrim" />
        <span className="bento-floating-badge">
          <Sparkles size={11} />
          Top Pick &middot; {displayScore.toFixed(1)}
        </span>
      </div>

      <div className="bento-body">
        <div>
          <div className="card-meta">
            <div className="meta-left">
              <span className="source-pill">
                {host && !faviconFailed && (
                  <img
                    className="source-favicon"
                    src={`https://www.google.com/s2/favicons?domain=${host}&sz=32`}
                    alt=""
                    onError={() => setFaviconFailed(true)}
                  />
                )}
                {article.source}
              </span>
              <span className="category-badge">{categoryName}</span>
            </div>
          </div>

          <h3 className="bento-title">
            <a
              href={article.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onOpenArticle(article.id)}
            >
              {article.title}
              <ExternalLink size={14} className="external-icon" />
            </a>
          </h3>

          <p className="card-summary">{article.summary}</p>
        </div>

        <div>
          {article.recommend_reason && (
            <div className="recommend-reason">
              <Sparkles size={12} />
              <span>{article.recommend_reason}</span>
            </div>
          )}

          <div className="card-footer">
            <div className="tags-row">
              {article.tags.map((tag) => (
                <span key={tag} className="tag-pill">
                  #{tag}
                </span>
              ))}
            </div>

            <div className="actions-row">
              <button
                type="button"
                className={`icon-btn ${isLiked ? "active-like" : ""}`}
                onClick={() => onToggleLike(article)}
                title={isLiked ? "Remove like" : "Like"}
              >
                <ThumbsUp size={14} fill={isLiked ? "currentColor" : "none"} />
              </button>
              <button
                type="button"
                className={`icon-btn ${isRead ? "active" : ""}`}
                onClick={() => onToggleRead(article.id)}
                title={isRead ? "Mark unread" : "Mark read"}
              >
                <CheckCircle2 size={15} />
              </button>
              <button
                type="button"
                className={`icon-btn ${isBookmarked ? "active-bookmark" : ""}`}
                onClick={() => onToggleBookmark(article)}
                title={isBookmarked ? "Remove bookmark" : "Save"}
              >
                <Bookmark size={15} fill={isBookmarked ? "currentColor" : "none"} />
              </button>
              <button
                type="button"
                className="icon-btn danger"
                onClick={() => onDismiss(article)}
                title="Remove from feed"
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}

export function TopPicksBento({
  articles,
  categoryNameMap,
  readIds,
  bookmarks,
  likedIds,
  onToggleRead,
  onToggleBookmark,
  onToggleLike,
  onDismiss,
  onOpenArticle,
}: TopPicksBentoProps) {
  if (articles.length === 0) return null;

  const spotlight = articles.slice(0, 4);

  return (
    <section className="bento-section" aria-label="Today's Top Picks">
      <div className="section-header-row">
        <div className="section-kicker">
          <Sparkles size={16} color="var(--gold)" />
          <span>Today&rsquo;s Top Picks</span>
        </div>
      </div>

      <div className="bento-grid">
        {spotlight.map((article, idx) => {
          const variant =
            idx === 0 ? "is-lead" : idx === 1 ? "is-secondary" : "is-mini";
          return (
            <BentoCard
              key={article.id}
              article={article}
              variant={variant}
              categoryName={categoryNameMap[article.category_id] ?? article.category_id}
              isRead={readIds.has(article.id)}
              isBookmarked={Boolean(bookmarks[article.id])}
              isLiked={likedIds.has(article.id)}
              onToggleRead={onToggleRead}
              onToggleBookmark={onToggleBookmark}
              onToggleLike={onToggleLike}
              onDismiss={onDismiss}
              onOpenArticle={onOpenArticle}
            />
          );
        })}
      </div>
    </section>
  );
}
