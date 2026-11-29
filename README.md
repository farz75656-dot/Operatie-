# 🔒 LockIn — study mode for your PC

LockIn turns your computer into a focus machine. Press **Start session** and only the websites and apps you picked will work. A timer counts down your focus rounds, and **Nova**, a small glowing assistant, sits on your screen to keep you on track.

## What's inside

| | |
|---|---|
| ⏱️ **Focus timer** | Pomodoro-style rounds (15 / 25 / 45 / 60 / 90 min or custom), short and long breaks, auto-start, a glowing ring timer |
| 🌐 **Website lock** | *Only allow these* (allow-list) or *Block these* (block-list). Works in Chrome, Edge, Brave, Opera and Firefox. "Recently blocked" lets you allow a needed site with one click |
| 🧩 **App lock** | *Only allow these* closes any app window that isn't on your list; *Block these* closes only the apps you name. Shows a warning first if open apps are about to close |
| 🔒 **Strict mode** | No pause, no skipping, Task Manager and Settings get closed, and stopping early needs your unlock phrase (typed, no pasting) |
| ✦ **Nova, your assistant** | A living gradient orb that floats on your desktop. Its eyes follow your mouse, it reacts when you get distracted and gives short, calm check-ins. Drag it anywhere; click it to chat |
| 🧠 **Real AI (optional)** | Add an Anthropic API key on the **Assistant** page and Nova can explain things and chat naturally with Claude. Without a key, Nova uses its built-in offline brain |
| 🏆 **Levels & rewards** | 1 XP per focused minute plus bonuses. Level up to unlock new palettes and effects for Nova (ring, halo, orbit, prism), plus 17 achievements, streaks and an activity calendar |
| 🎧 **Now playing** | A music-player bar with ambient tracks (rain, ocean, fireplace, brown noise, night drive), all generated live |
| 🎨 **6 themes** | Midnight, Graphite, Ember, Glacier, Rose and Paper (light) |

## Getting started (Windows)

1. **Download:** <https://github.com/farz75656-dot/Operatie-/releases/latest>
   - `LockIn-Setup-2.0.0.exe` installs LockIn with a Start-menu and desktop shortcut (recommended).
   - `LockIn-2.0.0-portable.exe` runs straight away without installing.
2. Windows may say *"Windows protected your PC"* because the app isn't code-signed. Click **More info → Run anyway**.
3. Nova asks your name and you pick a theme.
4. Open **Rules** and check your allowed websites and apps. The defaults are a good start.
5. Type what you're working on, pick a length and press **Start session** (or Enter).

Shortcuts: `1`–`5` switch pages, `Enter` starts a session, `Space` pauses.

LockIn keeps running in the system tray (bottom-right, near the clock) when you close the window. Right-click the tray icon to quit.

## How the blocking works (and how to undo it)

- **Websites:** while you're locked in, LockIn runs a small filter on your own PC (`127.0.0.1`) and sets it as the Windows proxy. Allowed sites pass through untouched. LockIn never reads your traffic; HTTPS stays encrypted. When the session ends, your original internet settings come back.
- **Apps:** a hidden PowerShell script checks running apps every 1.5 seconds. Apps that aren't allowed are first asked to close, then closed firmly if they stay open. File Explorer and Windows system parts are never touched.
- **Safety nets.** You can't get stuck without internet:
  - Quitting LockIn restores your settings.
  - If LockIn crashes or is force-closed, a tiny guardian process restores them within about 2 seconds.
  - If the PC shuts down mid-session, they're restored the next time you log in, and again whenever LockIn starts.
  - Manual fix: **Settings → Restore normal internet**, the tray menu, or run `restore-internet.bat`.
- The helper scripts are plain, readable files in `%APPDATA%\LockIn\scripts`.

Tip: close distracting browser tabs before you start. A video that's already streaming can keep playing for a moment.

## Adding the AI brain (optional)

1. Get an API key at <https://console.anthropic.com>. API use is billed by Anthropic.
2. In LockIn, open **Assistant → AI model**, paste the key, pick a model and click **Save & test**.

The key is encrypted with Windows' built-in protection and only sent to Anthropic. Claude Opus 5.5 is the default. Claude Haiku 5.5 is the cheapest option.

## Building from source

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm start          # run it
npm run dist:win   # build the installer and portable .exe into dist/ (on Windows)
```

Website and app blocking only works on Windows. On macOS and Linux the timer, assistant, sounds and progress tracking all work.

## Where things live

- Your data (XP, settings): `%APPDATA%\LockIn\lockin-data.json`
- Code: `src/main` (timer, blocking, AI) and `src/renderer` (UI, assistant, sounds)

Every push to the `lockin` branch builds the Windows app on GitHub Actions (`.github/workflows/build-lockin.yml`) and publishes it under Releases.
