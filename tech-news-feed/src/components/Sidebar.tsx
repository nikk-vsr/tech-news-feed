import { Bookmark, Building2, Hash, Layers, Sparkles, X } from "lucide-react";
import { Category } from "../types";

export interface DomainGroup {
  id: string;
  label: string;
  categoryIds: string[];
}

export const DOMAIN_GROUPS: DomainGroup[] = [
  {
    id: "domain-automotive",
    label: "Automotive & Mobility",
    categoryIds: ["automotive"],
  },
  {
    id: "domain-embedded",
    label: "Embedded & Controls",
    categoryIds: ["embedded-systems", "motor-controls", "controls"],
  },
  {
    id: "domain-ai",
    label: "AI & Machine Learning",
    categoryIds: [
      "edge-ai-inference",
      "physical-ai",
      "machine-learning",
      "deep-learning",
      "physics-informed-ml",
    ],
  },
];

interface SidebarProps {
  categories: Category[];
  selectedCategory: string;
  selectedSource: string | null;
  selectedTag: string | null;
  countsByCategory: Record<string, number>;
  countsBySource: Array<[string, number]>;
  trendingTags: Array<[string, number]>;
  totalCount: number;
  topPickCount: number;
  bookmarkCount: number;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  onSelectCategory: (categoryId: string) => void;
  onSelectSource: (source: string | null) => void;
  onSelectTag: (tag: string | null) => void;
}

export function Sidebar({
  categories,
  selectedCategory,
  selectedSource,
  selectedTag,
  countsByCategory,
  countsBySource,
  trendingTags,
  totalCount,
  topPickCount,
  bookmarkCount,
  isOpenMobile,
  onCloseMobile,
  onSelectCategory,
  onSelectSource,
  onSelectTag,
}: SidebarProps) {
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const assignedIds = new Set(DOMAIN_GROUPS.flatMap((g) => g.categoryIds));
  const extraCategories = categories.filter((c) => !assignedIds.has(c.id));

  function handleCategoryClick(id: string) {
    onSelectCategory(id);
    onCloseMobile();
  }

  function handleSourceClick(src: string) {
    onSelectSource(selectedSource === src ? null : src);
    onCloseMobile();
  }

  function handleTagClick(tag: string) {
    onSelectTag(selectedTag === tag ? null : tag);
    onCloseMobile();
  }

  return (
    <>
      {isOpenMobile && <div className="sidebar-backdrop" onClick={onCloseMobile} />}
      <aside className={`sidebar ${isOpenMobile ? "open" : ""}`} aria-label="Feed navigation">
        <div className="sidebar-mobile-header">
          <span>Navigate Feed</span>
          <button type="button" className="icon-btn" onClick={onCloseMobile} aria-label="Close menu">
            <X size={16} />
          </button>
        </div>

        <div className="sidebar-section">
          <div className="sidebar-heading">Views</div>
          <button
            type="button"
            className={`nav-item ${selectedCategory === "all" ? "active" : ""}`}
            onClick={() => handleCategoryClick("all")}
          >
            <span className="nav-label">
              <Layers size={15} />
              All Articles
            </span>
            <span className="nav-count">{totalCount}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${selectedCategory === "top-picks" ? "active" : ""}`}
            onClick={() => handleCategoryClick("top-picks")}
          >
            <span className="nav-label">
              <Sparkles size={15} />
              Top Picks
            </span>
            <span className="nav-count">{topPickCount}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${selectedCategory === "bookmarks" ? "active" : ""}`}
            onClick={() => handleCategoryClick("bookmarks")}
          >
            <span className="nav-label">
              <Bookmark size={15} />
              Saved
            </span>
            <span className="nav-count">{bookmarkCount}</span>
          </button>
        </div>

        {DOMAIN_GROUPS.map((group) => {
          const groupCategories = group.categoryIds
            .map((id) => categoryMap.get(id))
            .filter((c): c is Category => Boolean(c));
          if (groupCategories.length === 0) return null;

          const groupTotal = groupCategories.reduce(
            (sum, cat) => sum + (countsByCategory[cat.id] ?? 0),
            0
          );

          return (
            <div key={group.id} className="sidebar-section">
              <button
                type="button"
                className={`sidebar-heading-btn ${selectedCategory === group.id ? "active" : ""}`}
                onClick={() => handleCategoryClick(group.id)}
                title={`Show all articles in ${group.label}`}
              >
                <span>{group.label}</span>
                <span className="nav-count">{groupTotal}</span>
              </button>

              <div className="nav-group">
                {groupCategories.map((cat) => {
                  const count = countsByCategory[cat.id] ?? 0;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      data-cat={cat.id}
                      className={`nav-item ${selectedCategory === cat.id ? "active" : ""} ${
                        count === 0 ? "is-empty" : ""
                      }`}
                      onClick={() => handleCategoryClick(cat.id)}
                      title={cat.description}
                    >
                      <span className="nav-label">
                        <span className="cat-dot" />
                        {cat.name}
                      </span>
                      <span className="nav-count">{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}

        {extraCategories.length > 0 && (
          <div className="sidebar-section">
            <div className="sidebar-heading">Other Categories</div>
            <div className="nav-group">
              {extraCategories.map((cat) => {
                const count = countsByCategory[cat.id] ?? 0;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    data-cat={cat.id}
                    className={`nav-item ${selectedCategory === cat.id ? "active" : ""} ${
                      count === 0 ? "is-empty" : ""
                    }`}
                    onClick={() => handleCategoryClick(cat.id)}
                  >
                    <span className="nav-label">
                      <span className="cat-dot" />
                      {cat.name}
                    </span>
                    <span className="nav-count">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {trendingTags.length > 0 && (
          <div className="sidebar-section">
            <div className="sidebar-heading-row">
              <span className="sidebar-heading">
                <Hash size={13} /> Trending Tags
              </span>
              {selectedTag && (
                <button
                  type="button"
                  className="clear-link"
                  onClick={() => onSelectTag(null)}
                >
                  Clear
                </button>
              )}
            </div>
            <div className="trending-tags-cloud">
              {trendingTags.map(([tag, count]) => (
                <button
                  key={tag}
                  type="button"
                  className={`trend-tag-btn ${selectedTag === tag ? "active" : ""}`}
                  onClick={() => handleTagClick(tag)}
                >
                  #{tag} ({count})
                </button>
              ))}
            </div>
          </div>
        )}

        {countsBySource.length > 0 && (
          <div className="sidebar-section">
            <div className="sidebar-heading-row">
              <span className="sidebar-heading">
                <Building2 size={13} /> Sources
              </span>
              {selectedSource && (
                <button
                  type="button"
                  className="clear-link"
                  onClick={() => onSelectSource(null)}
                >
                  Clear
                </button>
              )}
            </div>
            <div className="nav-group">
              {countsBySource.map(([source, count]) => (
                <button
                  key={source}
                  type="button"
                  className={`nav-item ${selectedSource === source ? "active" : ""}`}
                  onClick={() => handleSourceClick(source)}
                >
                  <span className="nav-label truncate">{source}</span>
                  <span className="nav-count">{count}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
