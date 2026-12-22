# Daily Tech & Engineering News Feed

Personal daily news feed covering **Automotive**, **Motor Controls**, **Edge AI Inference**, **Physical AI**, **Machine Learning**, **Deep Learning**, **Controls**, **Embedded Systems**, and **Physics-Informed ML**, plus company engineering blogs (**Coforge**, **Tata Elxsi**, **KPIT**, **Mercedes-Benz**, and more).

## Architecture
- **Pipeline (`pipeline/`)**: Python script (`run_daily.py`) fetches RSS/Atom feeds and company HTML pages, then uses the **Gemini API** (`google-genai`) to categorize, deduplicate, rank (**Top Picks**), and summarize articles into `public/data/YYYY-MM-DD.json`.
- **Schedule (`.github/workflows/daily-feed.yml`)**: Runs automatically every day at **7:00 PM IST (`13:30 UTC`)** and commits updated JSON data to `public/data/`.
- **Dashboard (`src/`)**: Vite + React web app with category tabs, search, 45-day date archive, dark/light theme, and `localStorage` bookmarks/read tracking.

## Setup (Private Repo + Free Hosting)
1. **Create a private GitHub repository** and push this project to it.
2. **Add your Gemini API Key** in GitHub:
   - Go to **Settings -> Secrets and variables -> Actions -> New repository secret**.
   - Name: `GEMINI_API_KEY`, Value: your key from Google AI Studio.
3. **Connect to Vercel (or Cloudflare Pages / Firebase Hosting)**:
   - Import the private GitHub repository in Vercel/Cloudflare Pages.
   - Build command: `npm run build`, Output directory: `dist`.
   - Every daily commit to `public/data/` will automatically redeploy the updated feed.
4. **Trigger your first refresh**:
   - In GitHub, go to **Actions -> Daily Tech News Feed Refresh -> Run workflow**.

## Customizing Sources & Categories
Edit `config/sources.yaml` to add or remove categories, RSS feeds, or company blog URLs.

## Local Development
```bash
# 1. Run Python pipeline locally (optional: set GEMINI_API_KEY)
pip install -r pipeline/requirements.txt
python pipeline/run_daily.py

# 2. Run the React dashboard
npm install
npm run dev
```
