import { useEffect, useMemo, useRef, useState } from "react";
import { Calendar, ChevronDown, EyeOff, Menu, Moon, Search, Sparkles, Sun, X } from "lucide-react";
import { ArticleCard } from "./components/ArticleCard";
import { DOMAIN_GROUPS, Sidebar } from "./components/Sidebar";
import { TopPicksBento } from "./components/TopPicksBento";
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
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [sortMode, setSortMode] = useState<"recommended" | "latest">("recommended");
  const [hideRead, setHideRead] = useState<boolean>(false);
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);
  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(() => new Set());

  const [readIds, setReadIds] = useState<Set<string>>(() => loadReadIds());
  const [bookmarks, setBookmarks] = useState<Record<string, Article>>(() => loadBookmarks());
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => loadDismissedIds());
  const [likedIds, setLikedIds] = useState<Set<string>>(() => loadLikedIds());
  const [theme, setTheme] = useState<"dark" | "light">(() => loadTheme());

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    saveTheme(theme);
  }, [theme]);

  // '/' keyboard shortcut to focus search
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA" &&
        document.activeElement?.tagName !== "SELECT"
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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
          setSelectedTag(null);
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

  const trendingTags = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const art of dailyArticles) {
      for (const tag of art.tags ?? []) {
        counts[tag] = (counts[tag] ?? 0) + 1;
      }
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);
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
      if (selectedTag && !(art.tags ?? []).includes(selectedTag)) {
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
    selectedTag,
    sortMode,
  ]);

  const showBento =
    !loading &&
    !error &&
    (selectedCategory === "all" || selectedCategory === "top-picks") &&
    !selectedSource &&
    !selectedTag &&
    !searchQuery.trim();

  const bentoArticles = useMemo(() => {
    if (!showBento) return [];
    return filteredArticles.filter((a) => a.is_top_pick).slice(0, 4);
  }, [filteredArticles, showBento]);

  const remainingArticles = useMemo(() => {
    if (!showBento || bentoArticles.length === 0) return filteredArticles;
    const spotlightIds = new Set(bentoArticles.map((a) => a.id));
    return filteredArticles.filter((a) => !spotlightIds.has(a.id));
  }, [bentoArticles, filteredArticles, showBento]);

  const useGroupedSections =
    selectedCategory === "all" || domainGroupMap.has(selectedCategory);

  const groupedSections = useMemo(() => {
    if (!useGroupedSections) return [];
    const byCat: Record<string, Article[]> = {};
    for (const art of remainingArticles) {
      if (!byCat[art.category_id]) byCat[art.category_id] = [];
      byCat[art.category_id].push(art);
    }
    const orderedCats = (manifest?.categories ?? [])
      .map((c) => c.id)
      .filter((id) => (byCat[id]?.length ?? 0) > 0);
    for (const id of Object.keys(byCat)) {
      if (!orderedCats.includes(id)) orderedCats.push(id);
    }
    return orderedCats.map((catId) => ({
      categoryId: catId,
      categoryName: categoryNameMap[catId] ?? catId,
      articles: byCat[catId],
    }));
  }, [categoryNameMap, manifest, remainingArticles, useGroupedSections]);

  const activeCategoryLabel = useMemo(() => {
    if (selectedCategory === "all") return "Today's Briefing";
    if (selectedCategory === "top-picks") return "Top Picks";
    if (selectedCategory === "bookmarks") return "Saved Articles";
    const group = domainGroupMap.get(selectedCategory);
    if (group) return group.label;
    return categoryNameMap[selectedCategory] ?? selectedCategory;
  }, [categoryNameMap, domainGroupMap, selectedCategory]);

  function handleToggleSection(categoryId: string) {
    setCollapsedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      return next;
    });
  }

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
    <>
      <header className="top-header">
        <div className="header-inner">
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
              <Sparkles size={18} />
            </div>
            <div>
              <h1>PulseBrief</h1>
              <p className="subtitle">
                7:00 PM IST Digest &middot;{" "}
                {manifest?.updated_at
                  ? `Updated ${new Date(manifest.updated_at).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}`
                  : "Engineering & AI"}
              </p>
            </div>
          </div>

          <div className="header-controls">
            <div className="search-box">
              <Search size={15} />
              <input
                ref={searchInputRef}
                type="search"
                placeholder="Search titles, companies..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <span className="kbd-hint">/</span>
            </div>

            {manifest && manifest.dates.length > 0 && (
              <label className="date-select-wrap" title="Browse archive by date">
                <Calendar size={15} />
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
              <EyeOff size={15} />
              <span>Hide Read</span>
            </button>

            <button
              type="button"
              className="control-btn icon-only"
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
              title="Toggle theme"
            >
              {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
            </button>
          </div>
        </div>
      </header>

      <div className="app-shell">
        <div className="workspace-layout">
          {manifest && (
            <Sidebar
              categories={manifest.categories}
              selectedCategory={selectedCategory}
              selectedSource={selectedSource}
              selectedTag={selectedTag}
              countsByCategory={countsByCategory}
              countsBySource={countsBySource}
              trendingTags={trendingTags}
              totalCount={dailyArticles.length}
              topPickCount={topPickCount}
              bookmarkCount={bookmarkList.length}
              isOpenMobile={mobileNavOpen}
              onCloseMobile={() => setMobileNavOpen(false)}
              onSelectCategory={setSelectedCategory}
              onSelectSource={setSelectedSource}
              onSelectTag={setSelectedTag}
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
                    {selectedSource} <X size={12} />
                  </button>
                )}
                {selectedTag && (
                  <button
                    type="button"
                    className="filter-chip"
                    onClick={() => setSelectedTag(null)}
                    title="Clear tag filter"
                  >
                    #{selectedTag} <X size={12} />
                  </button>
                )}
                {searchQuery.trim() && (
                  <button
                    type="button"
                    className="filter-chip"
                    onClick={() => setSearchQuery("")}
                    title="Clear search"
                  >
                    &ldquo;{searchQuery.trim()}&rdquo; <X size={12} />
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

            {loading && (
              <div className="skeleton-grid" aria-label="Loading articles">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="skeleton-card" />
                ))}
              </div>
            )}

            {!loading && !error && filteredArticles.length === 0 && (
              <div className="empty-state">
                <p>No articles match your current filter.</p>
                {(selectedCategory !== "all" || selectedSource || selectedTag || searchQuery) && (
                  <button
                    type="button"
                    className="control-btn"
                    onClick={() => {
                      setSelectedCategory("all");
                      setSelectedSource(null);
                      setSelectedTag(null);
                      setSearchQuery("");
                    }}
                  >
                    Reset all filters
                  </button>
                )}
              </div>
            )}

            {!loading && !error && bentoArticles.length > 0 && (
              <TopPicksBento
                articles={bentoArticles}
                categoryNameMap={categoryNameMap}
                readIds={readIds}
                bookmarks={bookmarks}
                likedIds={likedIds}
                onToggleRead={handleToggleRead}
                onToggleBookmark={handleToggleBookmark}
                onToggleLike={handleToggleLike}
                onDismiss={handleDismiss}
                onOpenArticle={handleOpenArticle}
              />
            )}

            {!loading && !error && useGroupedSections && groupedSections.length > 0 && (
              <div className="category-sections">
                {groupedSections.map((section) => {
                  const isCollapsed = collapsedCategories.has(section.categoryId);
                  return (
                    <section
                      key={section.categoryId}
                      className="category-group"
                      data-cat={section.categoryId}
                    >
                      <button
                        type="button"
                        className="category-group-toggle"
                        onClick={() => handleToggleSection(section.categoryId)}
                        aria-expanded={!isCollapsed}
                      >
                        <span className="category-group-left">
                          <span className="cat-dot" />
                          <span className="category-group-title">{section.categoryName}</span>
                          <span className="category-group-count">{section.articles.length}</span>
                        </span>
                        <ChevronDown
                          size={18}
                          className={`chevron-icon ${isCollapsed ? "collapsed" : ""}`}
                        />
                      </button>

                      {!isCollapsed && (
                        <div className="feed-grid">
                          {section.articles.map((article) => (
                            <ArticleCard
                              key={article.id}
                              article={article}
                              categoryName={section.categoryName}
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
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            )}

            {!loading && !error && !useGroupedSections && remainingArticles.length > 0 && (
              <section className="feed-grid">
                {remainingArticles.map((article) => (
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
            )}
          </main>
        </div>
      </div>
    </>
  );
}

export default App;
