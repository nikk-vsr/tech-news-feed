import { useEffect, useMemo, useState } from "react";
import { Calendar, EyeOff, Moon, Rss, Search, Sun } from "lucide-react";
import { ArticleCard } from "./components/ArticleCard";
import { CategoryTabs } from "./components/CategoryTabs";
import { Article, DailyFeed, FeedManifest } from "./types";
import {
  loadBookmarks,
  loadReadIds,
  loadTheme,
  saveBookmarks,
  saveReadIds,
  saveTheme,
} from "./utils/storage";

export function App() {
  const [manifest, setManifest] = useState<FeedManifest | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [feed, setFeed] = useState<DailyFeed | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [hideRead, setHideRead] = useState<boolean>(false);

  const [readIds, setReadIds] = useState<Set<string>>(() => loadReadIds());
  const [bookmarks, setBookmarks] = useState<Record<string, Article>>(() => loadBookmarks());
  const [theme, setTheme] = useState<"dark" | "light">(() => loadTheme());

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    let cancelled = false;
    async function fetchManifest() {
      try {
        const res = await fetch("./data/index.json");
        if (!res.ok) throw new Error(`Failed to load feed manifest (${res.status})`);
        const data: FeedManifest = await res.json();
        if (!cancelled) {
          setManifest(data);
          setSelectedDate(data.latest_date);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load manifest");
          setLoading(false);
        }
      }
    }
    fetchManifest();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedDate) return;
    let cancelled = false;
    async function fetchFeed() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`./data/${selectedDate}.json`);
        if (!res.ok) throw new Error(`No feed data found for ${selectedDate}`);
        const data: DailyFeed = await res.json();
        if (!cancelled) {
          setFeed(data);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load daily feed");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    fetchFeed();
    return () => {
      cancelled = true;
    };
  }, [selectedDate]);

  const categoryNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const cat of manifest?.categories ?? []) {
      map[cat.id] = cat.name;
    }
    return map;
  }, [manifest]);

  const dailyArticles = feed?.articles ?? [];

  const countsByCategory = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const art of dailyArticles) {
      counts[art.category_id] = (counts[art.category_id] ?? 0) + 1;
    }
    return counts;
  }, [dailyArticles]);

  const topPickCount = useMemo(
    () => dailyArticles.filter((a) => a.is_top_pick).length,
    [dailyArticles]
  );

  const bookmarkList = useMemo(() => Object.values(bookmarks), [bookmarks]);

  const filteredArticles = useMemo(() => {
    const base = selectedCategory === "bookmarks" ? bookmarkList : dailyArticles;
    const query = searchQuery.trim().toLowerCase();

    return base.filter((art) => {
      if (
        selectedCategory !== "all" &&
        selectedCategory !== "top-picks" &&
        selectedCategory !== "bookmarks" &&
        art.category_id !== selectedCategory
      ) {
        return false;
      }
      if (selectedCategory === "top-picks" && !art.is_top_pick) {
        return false;
      }
      if (hideRead && selectedCategory !== "bookmarks" && readIds.has(art.id)) {
        return false;
      }
      if (query) {
        const hay = `${art.title} ${art.summary} ${art.source} ${art.tags.join(" ")}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }, [bookmarkList, dailyArticles, hideRead, readIds, searchQuery, selectedCategory]);

  function handleToggleRead(id: string) {
    setReadIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      saveReadIds(next);
      return next;
    });
  }

  function handleOpenArticle(id: string) {
    setReadIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      saveReadIds(next);
      return next;
    });
  }

  function handleToggleBookmark(article: Article) {
    setBookmarks((prev) => {
      const next = { ...prev };
      if (next[article.id]) delete next[article.id];
      else next[article.id] = article;
      saveBookmarks(next);
      return next;
    });
  }

  return (
    <div className="app-shell">
      <header className="top-header">
        <div className="header-brand">
          <div className="brand-icon">
            <Rss size={20} />
          </div>
          <div>
            <h1>Daily Engineering &amp; AI Feed</h1>
            <p className="subtitle">
              Refreshed daily at 7:00 PM IST &middot;{" "}
              {manifest?.updated_at
                ? `Last updated ${new Date(manifest.updated_at).toLocaleString()}`
                : "Personal technical digest"}
            </p>
          </div>
        </div>

        <div className="header-controls">
          <div className="search-box">
            <Search size={16} />
            <input
              type="search"
              placeholder="Search titles, companies, tags..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {manifest && manifest.dates.length > 0 && (
            <label className="date-select-wrap" title="Browse archive by date">
              <Calendar size={16} />
              <select
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
              >
                {manifest.dates.map((d) => (
                  <option key={d.date} value={d.date}>
                    {d.date} ({d.article_count})
                  </option>
                ))}
              </select>
            </label>
          )}

          <button
            type="button"
            className={`control-btn ${hideRead ? "active" : ""}`}
            onClick={() => setHideRead((v) => !v)}
            title="Hide articles marked as read"
          >
            <EyeOff size={16} />
            <span>Hide Read</span>
          </button>

          <button
            type="button"
            className="control-btn icon-only"
            onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
            title="Toggle theme"
          >
            {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </div>
      </header>

      <main className="main-content">
        {manifest && (
          <CategoryTabs
            categories={manifest.categories}
            selectedCategory={selectedCategory}
            countsByCategory={countsByCategory}
            totalCount={dailyArticles.length}
            topPickCount={topPickCount}
            bookmarkCount={bookmarkList.length}
            onSelect={setSelectedCategory}
          />
        )}

        {error && <div className="status-banner error">{error}</div>}
        {loading && <div className="status-banner">Loading daily feed...</div>}

        {!loading && !error && filteredArticles.length === 0 && (
          <div className="empty-state">
            <p>No articles match your current filter.</p>
          </div>
        )}

        <section className="feed-grid">
          {filteredArticles.map((article) => (
            <ArticleCard
              key={article.id}
              article={article}
              categoryName={categoryNameMap[article.category_id] ?? article.category_id}
              isRead={readIds.has(article.id)}
              isBookmarked={Boolean(bookmarks[article.id])}
              onToggleRead={handleToggleRead}
              onToggleBookmark={handleToggleBookmark}
              onOpenArticle={handleOpenArticle}
            />
          ))}
        </section>
      </main>
    </div>
  );
}

export default App;
