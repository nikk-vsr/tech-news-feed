import { useEffect, useMemo, useState } from "react";
import { Calendar, EyeOff, Menu, Moon, Rss, Search, Sun, X } from "lucide-react";
import { ArticleCard } from "./components/ArticleCard";
import { DOMAIN_GROUPS, Sidebar } from "./components/Sidebar";
import { Article, DailyFeed, FeedManifest } from "./types";
import {
  loadBookmarks,
  loadDismissedIds,
  loadLikedIds,
  loadReadIds,
  loadTheme,
  saveBookmarks,
  saveDismissedIds,
  saveLikedIds,
  saveReadIds,
  saveTheme,
  sendFeedback,
} from "./utils/storage";

export function App() {
  const [manifest, setManifest] = useState<FeedManifest | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [feed, setFeed] = useState<DailyFeed | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedSource, setSelectedSource] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [sortMode, setSortMode] = useState<"recommended" | "latest">("recommended");
  const [hideRead, setHideRead] = useState<boolean>(false);
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);

  const [readIds, setReadIds] = useState<Set<string>>(() => loadReadIds());
  const [bookmarks, setBookmarks] = useState<Record<string, Article>>(() => loadBookmarks());
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => loadDismissedIds());
  const [likedIds, setLikedIds] = useState<Set<string>>(() => loadLikedIds());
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
          setSelectedSource(null);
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

  const domainGroupMap = useMemo(() => {
    const map = new Map<string, { label: string; ids: Set<string> }>();
    for (const g of DOMAIN_GROUPS) {
      map.set(g.id, { label: g.label, ids: new Set(g.categoryIds) });
    }
    return map;
  }, []);

  const dailyArticles = useMemo(
    () => (feed?.articles ?? []).filter((a) => !dismissedIds.has(a.id)),
    [dismissedIds, feed]
  );

  const countsByCategory = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const art of dailyArticles) {
      counts[art.category_id] = (counts[art.category_id] ?? 0) + 1;
    }
    return counts;
  }, [dailyArticles]);

  const countsBySource = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const art of dailyArticles) {
      counts[art.source] = (counts[art.source] ?? 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [dailyArticles]);

  const topPickCount = useMemo(
    () => dailyArticles.filter((a) => a.is_top_pick).length,
    [dailyArticles]
  );

  const bookmarkList = useMemo(() => Object.values(bookmarks), [bookmarks]);

  const filteredArticles = useMemo(() => {
    const base = selectedCategory === "bookmarks" ? bookmarkList : dailyArticles;
    const query = searchQuery.trim().toLowerCase();
    const domainGroup = domainGroupMap.get(selectedCategory);

    const filtered = base.filter((art) => {
      if (domainGroup) {
        if (!domainGroup.ids.has(art.category_id)) return false;
      } else if (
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
      if (selectedSource && art.source !== selectedSource) {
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

    return [...filtered].sort((a, b) => {
      if (sortMode === "latest") {
        return b.published_at.localeCompare(a.published_at);
      }
      const scoreA = a.personalized_score ?? a.relevance_score;
      const scoreB = b.personalized_score ?? b.relevance_score;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return b.published_at.localeCompare(a.published_at);
    });
  }, [
    bookmarkList,
    dailyArticles,
    domainGroupMap,
    hideRead,
    readIds,
    searchQuery,
    selectedCategory,
    selectedSource,
    sortMode,
  ]);

  const activeCategoryLabel = useMemo(() => {
    if (selectedCategory === "all") return "All Articles";
    if (selectedCategory === "top-picks") return "Top Picks";
    if (selectedCategory === "bookmarks") return "Saved Articles";
    const group = domainGroupMap.get(selectedCategory);
    if (group) return group.label;
    return categoryNameMap[selectedCategory] ?? selectedCategory;
  }, [categoryNameMap, domainGroupMap, selectedCategory]);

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

  function handleToggleLike(article: Article) {
    const isCurrentlyLiked = likedIds.has(article.id);
    setLikedIds((prev) => {
      const next = new Set(prev);
      if (isCurrentlyLiked) next.delete(article.id);
      else next.add(article.id);
      saveLikedIds(next);
      return next;
    });
    void sendFeedback(isCurrentlyLiked ? "unlike" : "like", article);
  }

  function handleDismiss(article: Article) {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(article.id);
      saveDismissedIds(next);
      return next;
    });
    setLikedIds((prev) => {
      if (!prev.has(article.id)) return prev;
      const next = new Set(prev);
      next.delete(article.id);
      saveLikedIds(next);
      return next;
    });
    void sendFeedback("dislike", article);
  }

  function handleRestoreDismissed() {
    const empty = new Set<string>();
    setDismissedIds(empty);
    saveDismissedIds(empty);
  }

  return (
    <div className="app-shell">
      <header className="top-header">
        <div className="header-brand">
          <button
            type="button"
            className="control-btn icon-only mobile-menu-btn"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open categories menu"
          >
            <Menu size={18} />
          </button>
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

      <div className="workspace-layout">
        {manifest && (
          <Sidebar
            categories={manifest.categories}
            selectedCategory={selectedCategory}
            selectedSource={selectedSource}
            countsByCategory={countsByCategory}
            countsBySource={countsBySource}
            totalCount={dailyArticles.length}
            topPickCount={topPickCount}
            bookmarkCount={bookmarkList.length}
            isOpenMobile={mobileNavOpen}
            onCloseMobile={() => setMobileNavOpen(false)}
            onSelectCategory={setSelectedCategory}
            onSelectSource={setSelectedSource}
          />
        )}

        <main className="main-content">
          <div className="active-bar">
            <div className="active-bar-left">
              <h2 className="active-title">{activeCategoryLabel}</h2>
              <span className="active-count">{filteredArticles.length} articles</span>
              {selectedSource && (
                <button
                  type="button"
                  className="filter-chip"
                  onClick={() => setSelectedSource(null)}
                  title="Clear source filter"
                >
                  Source: {selectedSource} <X size={12} />
                </button>
              )}
              {searchQuery.trim() && (
                <button
                  type="button"
                  className="filter-chip"
                  onClick={() => setSearchQuery("")}
                  title="Clear search"
                >
                  Search: &ldquo;{searchQuery.trim()}&rdquo; <X size={12} />
                </button>
              )}
            </div>
            <div className="active-bar-right">
              <div className="sort-toggle" role="group" aria-label="Sort order">
                <button
                  type="button"
                  className={`sort-btn ${sortMode === "recommended" ? "active" : ""}`}
                  onClick={() => setSortMode("recommended")}
                >
                  Recommended
                </button>
                <button
                  type="button"
                  className={`sort-btn ${sortMode === "latest" ? "active" : ""}`}
                  onClick={() => setSortMode("latest")}
                >
                  Latest
                </button>
              </div>
              {dismissedIds.size > 0 && (
                <button
                  type="button"
                  className="clear-link"
                  onClick={handleRestoreDismissed}
                  title="Restore all permanently removed articles"
                >
                  {dismissedIds.size} removed &middot; Restore
                </button>
              )}
            </div>
          </div>

          {error && <div className="status-banner error">{error}</div>}
          {loading && <div className="status-banner">Loading daily feed...</div>}

          {!loading && !error && filteredArticles.length === 0 && (
            <div className="empty-state">
              <p>No articles match your current filter.</p>
              {(selectedCategory !== "all" || selectedSource || searchQuery) && (
                <button
                  type="button"
                  className="control-btn"
                  onClick={() => {
                    setSelectedCategory("all");
                    setSelectedSource(null);
                    setSearchQuery("");
                  }}
                >
                  Reset all filters
                </button>
              )}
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
                isLiked={likedIds.has(article.id)}
                onToggleRead={handleToggleRead}
                onToggleBookmark={handleToggleBookmark}
                onToggleLike={handleToggleLike}
                onDismiss={handleDismiss}
                onOpenArticle={handleOpenArticle}
              />
            ))}
          </section>
        </main>
      </div>
    </div>
  );
}

export default App;
