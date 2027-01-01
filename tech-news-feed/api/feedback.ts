interface FeedbackEntry {
  id: string;
  title: string;
  source: string;
  category_id: string;
  tags: string[];
  timestamp: string;
}

interface FeedbackStore {
  likes: FeedbackEntry[];
  dislikes: FeedbackEntry[];
}

interface RequestLike {
  method?: string;
  body?: {
    action?: "like" | "unlike" | "dislike";
    article?: Partial<FeedbackEntry>;
  };
}

interface ResponseLike {
  status: (code: number) => ResponseLike;
  json: (body: unknown) => void;
}

const MAX_ITEMS = 200;

export default async function handler(req: RequestLike, res: ResponseLike) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO || "nikk-vsr/tech-news-feed";
  const filePath = process.env.FEEDBACK_FILE_PATH || "tech-news-feed/config/feedback.json";

  if (!token) {
    return res.status(500).json({ error: "GITHUB_TOKEN is not configured" });
  }

  const { action, article } = req.body ?? {};
  if (!action || !["like", "unlike", "dislike"].includes(action) || !article?.id) {
    return res.status(400).json({ error: "Invalid feedback payload" });
  }

  const entry: FeedbackEntry = {
    id: String(article.id),
    title: String(article.title ?? ""),
    source: String(article.source ?? ""),
    category_id: String(article.category_id ?? ""),
    tags: Array.isArray(article.tags) ? article.tags.map(String).slice(0, 5) : [],
    timestamp: new Date().toISOString(),
  };

  const apiUrl = `https://api.github.com/repos/${repo}/contents/${filePath}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "User-Agent": "tech-news-feed-feedback",
  };

  for (let attempt = 0; attempt < 3; attempt++) {
    let store: FeedbackStore = { likes: [], dislikes: [] };
    let sha: string | undefined;

    const getRes = await fetch(apiUrl, { headers });
    if (getRes.ok) {
      const data = (await getRes.json()) as { content: string; sha: string };
      sha = data.sha;
      const decoded = Buffer.from(data.content, "base64").toString("utf-8");
      store = JSON.parse(decoded) as FeedbackStore;
    } else if (getRes.status !== 404) {
      return res.status(502).json({ error: `GitHub read failed (${getRes.status})` });
    }

    store.likes = (store.likes ?? []).filter((item) => item.id !== entry.id);
    store.dislikes = (store.dislikes ?? []).filter((item) => item.id !== entry.id);

    if (action === "like") {
      store.likes.unshift(entry);
      store.likes = store.likes.slice(0, MAX_ITEMS);
    } else if (action === "dislike") {
      store.dislikes.unshift(entry);
      store.dislikes = store.dislikes.slice(0, MAX_ITEMS);
    }

    const encoded = Buffer.from(JSON.stringify(store, null, 2) + "\n", "utf-8").toString("base64");
    const putRes = await fetch(apiUrl, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        message: `chore(feedback): ${action} ${entry.id}`,
        content: encoded,
        branch: "main",
        ...(sha ? { sha } : {}),
      }),
    });

    if (putRes.ok) {
      return res.status(200).json({ ok: true, action, id: entry.id });
    }
    if (putRes.status !== 409) {
      return res.status(502).json({ error: `GitHub write failed (${putRes.status})` });
    }
  }

  return res.status(409).json({ error: "Conflict updating feedback after retries" });
}
