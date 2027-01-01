export interface Category {
  id: string;
  name: string;
  description?: string;
}

export interface DateEntry {
  date: string;
  article_count: number;
}

export interface FeedManifest {
  latest_date: string;
  updated_at: string;
  timezone: string;
  categories: Category[];
  dates: DateEntry[];
  latest_count: number;
}

export interface Article {
  id: string;
  title: string;
  url: string;
  source: string;
  published_at: string;
  category_id: string;
  summary: string;
  image_url?: string | null;
  relevance_score: number;
  personalized_score?: number;
  recommend_reason?: string;
  is_top_pick: boolean;
  tags: string[];
}

export interface DailyFeed {
  date: string;
  generated_at: string;
  timezone: string;
  article_count: number;
  articles: Article[];
}
