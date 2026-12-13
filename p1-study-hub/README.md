# P1 Study Hub (小一動態溫習站)

A static, zero-backend GitHub Pages web app designed for Primary 1 students on iPad and phone. All exercises are generated dynamically at runtime from JSON word lists (**no hard-coded questions**).

## Current Modules
- **English Dictation (Ready)**:
  - **Letter Tiles (字母拼拼樂)**: Touch-first scrambled letter tiles with smart distractors.
  - **Missing Letters (漏字填空)**: Randomly hides ~40% of letters each round.
  - **Listen & Pick (聽音揀字)**: Spoken word with 3 dynamically chosen distractors.
  - **Full Dictation (真實默書)**: Keyboard typing or paper dictation self-check mode.
  - **Mistake Book (錯題重溫)**: Automatically tracks missed words in `localStorage`.
  - **Parent Syllabus Manager**: Paste plain word lists, edit JSON, and export `data/english-syllabus.json`.
- **Chinese (Cantonese), Math, General Studies**: Planned next phases.

## Deploy to GitHub Pages
1. Create a new GitHub repository and push all files in this folder to `main`.
2. Go to **Settings → Pages → Build and deployment → Source: Deploy from a branch (`main` / `/ (root)`)**.
3. Open your GitHub Pages URL on iPad Safari or Chrome (you can also "Add to Home Screen" for a full-screen app feel).

## Updating the Syllabus
Edit `data/english-syllabus.json` directly in GitHub, or use the in-app **家長管理 → 快速貼生字 → 匯出 JSON** button and replace `data/english-syllabus.json`.
