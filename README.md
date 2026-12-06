# ChessLens

Real-time chess board analyzer, **Stockfish & Magnus Carlsen** dual engines, board-aware **Grandmaster Magnus Coach** with bundled **real Magnus voice** (35 move tokens + 19 coaching clips), **Live AR** board overlay, standalone **Phone AR Camera**, and **Ray-Ban Meta Smart Glasses** support.

---

## 1. Upload to GitHub & Use Immediately on GitHub Pages (Free, 100% Standalone)

Everything works directly in your browser on GitHub Pages with **zero server setup**: Stockfish & Magnus engines, concrete board-aware Magnus coaching (`What's Wrong Here?` & `Ask Magnus...`), always-real Magnus Carlsen voice, Quick Move/FEN input, in-site Variables panel, local board photo scanning, arrow-key undo/redo, mid-game piece editor, Magnus vs Stockfish fight, standalone Phone AR camera, and Ray-Ban Meta Bluetooth audio & POV capture.

### Option A: Fastest — Zero Build Step (Pre-Built `/docs` Ready!)
1. Upload or push this entire folder to a new GitHub repository (on `main` or `master`):
   ```bash
   git init
   git add .
   git commit -m "Deploy ChessLens"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin main
   ```
2. On GitHub, open **Settings → Pages**.
3. Under **Build and deployment → Source**, keep **Deploy from a branch**.
4. Select branch **`main`** (or `master`) and folder **`/docs`**, then click **Save**.
5. Wait ~30 seconds and open `https://<your-username>.github.io/<your-repo>/` on your **laptop** or **phone** (Android or iPhone)!

### Option B: Automatic Rebuild via GitHub Actions
1. Push this repo to GitHub on `main` or `master`.
2. Open **Settings → Pages → Source → GitHub Actions**.
3. The included `.github/workflows/deploy-pages.yml` automatically builds and publishes your site (and falls back to `/docs` automatically if needed).

---

## 2. Run Full-Stack Locally (Home Wi-Fi / USB Tethering + AI Vision Scanning)

Running the Node server unlocks **AI screenshot & AR camera board scanning**, **high-definition cached Magnus voice audio**, **live Phone-to-Laptop WebSocket rooms**, and the **Ray-Ban Meta DAT SDK bridge**:

1. Copy `.env.example` to `.env` and add your server-side `GEMINI_API_KEY`:
   ```bash
   cp .env.example .env
   ```
2. Install and start:
   ```bash
   npm install
   npm run dev
   ```
3. Open `http://localhost:3000` on your laptop.
4. To connect your phone on the same Wi-Fi (or via USB tethering), open `http://<your-laptop-local-ip>:3000/?mode=phone` on your phone, or scan the QR code in **Live AR → Phone Link**.

---

## 3. Deploy Full-Stack Online (Render / Railway / Fly.io)

To pair your phone over mobile data or use AI board scanning from GitHub Pages:

- **Build command:** `npm install && npm run build`
- **Start command:** `NODE_ENV=production npx tsx server.ts`
- **Environment variables:**
  - `GEMINI_API_KEY` (required for AI board screenshot / camera scanning)
  - `NODE_ENV=production`
  - `PORT=3000` (Render/Railway set `PORT` automatically)

Then open **GitHub Host** inside ChessLens on GitHub Pages and paste your deployed backend URL (e.g. `https://chesslens.onrender.com`) to link your GitHub Pages frontend to your live backend.

---

## 4. Connect Ray-Ban Meta Smart Glasses

Open the **Ray-Ban Meta** tab inside ChessLens:

1. **Open-Ear Bluetooth Audio (Works Today on Laptop or Phone):**
   - Pair your Ray-Ban Meta glasses to your laptop or phone via Bluetooth.
   - Turn on **Glasses Open-Ear Audio** and pick **Short Move** (`"Knight to F 3"`), **Tactical**, or **Full Magnus**. Moves are spoken discreetly into your glasses only after your opponent moves (or on both turns).
2. **Live POV Window Capture (Works Today):**
   - Start a WhatsApp, Messenger, or Instagram video call from your Ray-Ban Meta POV camera and open it on your laptop.
   - Click **Capture Glasses Feed** in ChessLens to lock the AR board overlay onto the glasses' live camera window.
3. **Meta Wearables DAT SDK Bridge (Future Native Companion App):**
   - When building a native Android/iOS companion using the **Meta Wearables Device Access Toolkit (DAT)**, send POV frames to `POST /api/glasses/frame` or connect over WebSocket `/ws/ar` with `role: "glasses"`. ChessLens returns the best move, evaluation, AR arrows, and spoken callout JSON ready for your glasses.
