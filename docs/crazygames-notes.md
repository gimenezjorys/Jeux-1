# CrazyGames requirements: notes for Paint Train

Summary of the official CrazyGames docs (read 2026-12-01) with what matters for this game.
Implementation lives in `src/platform/crazygames.ts` (HTML5 SDK v3).

Sources:
- Requirements overview: https://docs.crazygames.com/requirements/intro/
- Technical: https://docs.crazygames.com/requirements/technical/
- Gameplay: https://docs.crazygames.com/requirements/gameplay/
- Advertisement: https://docs.crazygames.com/requirements/ads/
- Game covers: https://docs.crazygames.com/requirements/game-covers/
- Quality guidelines (recommended, not mandatory): https://docs.crazygames.com/requirements/quality/
- SDK intro (HTML5 v3): https://docs.crazygames.com/sdk/intro/
- SDK modules: https://docs.crazygames.com/sdk/game/ , https://docs.crazygames.com/sdk/video-ads/ , https://docs.crazygames.com/sdk/data/ , https://docs.crazygames.com/sdk/user/

## Launch phases
- **Basic Launch**: SDK optional, ads disabled (no revenue). If ads are integrated the game must still run smoothly with ads disabled (no freeze between levels, no rewarded buttons without effect).
- **Full Launch**: SDK mandatory (gameplayStart/stop, mute-audio setting, ads through the SDK, data module for progress, works with AdBlock).

## Technical
- Initial download ≤ 50 MB (≤ 20 MB to be eligible for the mobile homepage), total ≤ 250 MB, ≤ 1500 files. With the SDK, the initial size is measured from load start to the first `gameplayStart`.
- Relative paths only (Vite `base: './'` for the crazygames build).
- Must work on Chrome and Edge; games that misbehave on Safari get disabled there. Must run smoothly on a 4 GB RAM Chromebook.
- Mouse, keyboard and touch (if mobile supported). Playable in landscape on desktop; portrait games allowed with side bars/background.
- Use SDK `user.systemInfo.device.type` ('desktop' | 'tablet' | 'mobile') for device-specific UI, not touch detection.
- Mobile: orientation is configured in the submission (no in-game orientation lock needed). Add `user-select: none` (with -webkit-/-moz-/-ms- prefixes) on `body` to avoid magnifier/selection on long press. Respect safe areas in the CrazyGames app.
- iOS audio: the AudioContext may become `interrupted`/`suspended` after backgrounding; call `audioContext.resume()` inside a user gesture (`touchend`/`click`), a visibilitychange listener is not enough.
- Load start/stop events are optional but recommended. Sitelock is done by the SDK; the SDK environment is `local` on localhost/127.0.0.1 (or `?useLocalSdk=true`), `crazygames` on CrazyGames domains, `disabled` elsewhere (all SDK calls throw there; our wrapper falls back to web behaviour).
- If the game collects personal data beyond SDK events, show a Terms/Privacy notice (we collect nothing: no tracking).

## SDK usage rules (game module)
- `gameplayStart()` whenever the player starts or resumes playing (game start, resume, next level, retry). `gameplayStop()` on every break (menu, level end, pause). Do not call them on focus loss (CrazyGames handles it). The platform wrapper deduplicates repeated calls.
- `loadingStart()` when loading starts, `loadingStop()` when loading completes.
- `happytime()` only for special achievements (e.g. chapter or collection completed), **not on every level completion**; use sparingly.
- `game.settings.muteAudio`: when true the game must be silent, and it takes priority over in-game audio toggles. Changes come through `addSettingsChangeListener` (wrapper: `siteMuted()` and `onSiteMute`).

## Ads
- Only ads through the SDK. Types: midgame (between levels), rewarded, in-game banners (not used).
- Ads must never interrupt gameplay or come as a surprise; no midgame on navigation buttons (menu, settings, shop). Show them at level transitions.
- Pause and block the UI while an ad is requested/shown, until `adFinished` or `adError` (the promise from `showMidgame()` / `showRewarded()`).
- Mute game audio only when the ad actually starts (`adStarted`), unmute on finish/error (wrapper calls `onAdAudio(true/false)`).
- Unfilled ads come back as `adError`: the game must just continue.
- CrazyGames caps midgames at 1 every 3 minutes and ignores early requests; we also self-limit (no midgame before 2 levels finished in the session, max one per 3 minutes).
- Rewarded ads: special, optional opportunities, not too frequent (hide the button or show a timer). Never chain ads for one reward. No rewarded button on an active gameplay screen. The "no thanks" option must be as visible as the ad button (same size/font/colour), skip/close never hidden or delayed. Mark the button with a video icon. Always offer an alternative (e.g. buy with coins). Show clearly that the reward was granted after `adFinished`; never grant it on `adError`.
- Do not offer both a midgame ad and a "watch rewarded to keep playing" between the same two levels.
- Levels must never require a rewarded ad to be completed.
- AdBlock: players with an adblocker must be able to play normally with no disadvantage. Blocked features (rewarded) must show a notice that they are unavailable because of the adblocker (no popups, no buttons that do nothing). Wrapper: `adblocked()`.

## Gameplay / content
- Text readable at devicePixelRatio 1 in the main iframe sizes: 907×510, 1216×684, 1077×606, 821×462 (desktop windowed), 1366×768, 1920×1080, 1536×864, 1280×720 (fullscreen), 800×450 (mobile), 1080×607 (tablet).
- Physics/animation must be frame-rate independent (144/165 Hz): fixed-timestep loop.
- English required. Translations must be good quality; pick the language from `systemInfo.locale` (wrapper: `language()`), fallback English.
- No custom fullscreen button (CrazyGames provides fullscreen).
- No cross-promotion, no app-store links, no external links as main CTA (community links on the menu only).
- Audience 13+: content must be PEGI 12 compliant (kids site exists but has no monetisation).
- Full Launch: land new players directly in gameplay (max 1 click). Onboarding should be in gameplay, visual, short and skippable (guideline).
- Original name and assets. Avoid `Escape` and `Ctrl/Cmd+W` as controls; prefer layout-independent keys (AZERTY).

## Progress / data module
- Progress must be saved with the data module (`SDK.data.getItem/setItem/removeItem/clear`, same API as localStorage, synchronous). It uses localStorage for guests and syncs to the account on login automatically. Limit 1 MB of data per game.
- Copy existing localStorage keys into the data module for returning players (the wrapper reads missing keys through from localStorage and copies them in).
- Read the save only after `await platform.init()` (the storage switches to SDK.data during init).

## Covers and video (submission)
- 3 cover images, consistent visuals: landscape 16:9 **1920×1080**, portrait 2:3 **800×1200**, square 1:1 **800×800**.
- Covers: no borders, no text other than the game title (no "New", "Play now"), no icons/store logos, nothing blurry or pixelated, no copyrighted visuals. Prefer a designed visual with the title over a raw screenshot.
- Preview videos: 15-20 s (cut at 20 s), ≤ 50 MB, landscape 1080p 16:9 and portrait 1080p 2:3 (both mandatory), no sound, no black bars/transitions, no default mouse cursor, no promo text or icons, no fast-forward, first frame = static cover.
- Also provide a game description and controls text in the submission.
