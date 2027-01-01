import { Bookmark, CheckCircle2, ExternalLink, Sparkles, ThumbsUp, Trash2 } from "lucide-react";
import { Article } from "../types";

interface ArticleCardProps {
  article: Article;
  categoryName: string;
  isRead: boolean;
  isBookmarked: boolean;
  isLiked: boolean;
  onToggleRead: (id: string) => void;
  onToggleBookmark: (article: Article) => void;
  onToggleLike: (article: Article) => void;
  onDismiss: (article: Article) => void;
  onOpenArticle: (id: string) => void;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function ArticleCard({
  article,
  categoryName,
  isRead,
  isBookmarked,
  isLiked,
  onToggleRead,
  onToggleBookmark,
  onToggleLike,
  onDismiss,
  onOpenArticle,
}: ArticleCardProps) {
  const displayScore = article.personalized_score ?? article.relevance_score;
  return (
    <article className={`article-card ${isRead ? "is-read" : ""} ${article.is_top_pick ? "is-top-pick" : ""}`}>
      <div className="card-meta">
        <div className="meta-left">
          <span className="source-badge">{article.source}</span>
          <span className="category-badge">{categoryName}</span>
          {article.is_top_pick && (
            <span className="top-pick-badge" title={`Relevance ${article.relevance_score}/10`}>
              <Sparkles size={12} />
              Top Pick
            </span>
          )}
        </div>
        <span className="published-time">{formatTime(article.published_at)}</span>
      </div>

      <h2 className="card-title">
        <a
          href={article.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onOpenArticle(article.id)}
        >
          {article.title}
          <ExternalLink size={14} className="external-icon" />
        </a>
      </h2>

      <p className="card-summary">{article.summary}</p>

      {article.recommend_reason && (
        <div className="recommend-reason">
          <Sparkles size={12} />
          <span>{article.recommend_reason}</span>
          <span className="score-pill">{displayScore.toFixed(1)}</span>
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
            title={isLiked ? "Remove like" : "Like (boost similar topics)"}
          >
            <ThumbsUp size={15} fill={isLiked ? "currentColor" : "none"} />
            <span>{isLiked ? "Liked" : "Like"}</span>
          </button>

          <button
            type="button"
            className={`icon-btn ${isRead ? "active" : ""}`}
            onClick={() => onToggleRead(article.id)}
            title={isRead ? "Mark as unread" : "Mark as read"}
          >
            <CheckCircle2 size={16} />
            <span>{isRead ? "Read" : "Mark read"}</span>
          </button>

          <button
            type="button"
            className={`icon-btn ${isBookmarked ? "active-bookmark" : ""}`}
            onClick={() => onToggleBookmark(article)}
            title={isBookmarked ? "Remove bookmark" : "Bookmark article"}
          >
            <Bookmark size={16} fill={isBookmarked ? "currentColor" : "none"} />
            <span>{isBookmarked ? "Saved" : "Save"}</span>
          </button>

          <button
            type="button"
            className="icon-btn danger"
            onClick={() => onDismiss(article)}
            title="Dislike & permanently remove from feed"
          >
            <Trash2 size={15} />
            <span>Remove</span>
          </button>
        </div>
      </div>
    </article>
  );
}
