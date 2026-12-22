import { Category } from "../types";

interface CategoryTabsProps {
  categories: Category[];
  selectedCategory: string;
  countsByCategory: Record<string, number>;
  totalCount: number;
  topPickCount: number;
  bookmarkCount: number;
  onSelect: (categoryId: string) => void;
}

export function CategoryTabs({
  categories,
  selectedCategory,
  countsByCategory,
  totalCount,
  topPickCount,
  bookmarkCount,
  onSelect,
}: CategoryTabsProps) {
  return (
    <nav className="category-tabs" aria-label="Categories">
      <button
        type="button"
        className={`tab-pill ${selectedCategory === "all" ? "active" : ""}`}
        onClick={() => onSelect("all")}
      >
        All <span className="tab-count">{totalCount}</span>
      </button>

      <button
        type="button"
        className={`tab-pill ${selectedCategory === "top-picks" ? "active" : ""}`}
        onClick={() => onSelect("top-picks")}
      >
        Top Picks <span className="tab-count">{topPickCount}</span>
      </button>

      <button
        type="button"
        className={`tab-pill ${selectedCategory === "bookmarks" ? "active" : ""}`}
        onClick={() => onSelect("bookmarks")}
      >
        Saved <span className="tab-count">{bookmarkCount}</span>
      </button>

      <span className="tabs-divider" />

      {categories.map((cat) => {
        const count = countsByCategory[cat.id] ?? 0;
        return (
          <button
            key={cat.id}
            type="button"
            className={`tab-pill ${selectedCategory === cat.id ? "active" : ""}`}
            onClick={() => onSelect(cat.id)}
            title={cat.description}
          >
            {cat.name}
            <span className="tab-count">{count}</span>
          </button>
        );
      })}
    </nav>
  );
}
