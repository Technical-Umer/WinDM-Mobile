# Changelog

All notable changes to **WinDM for Android** are documented in this file.

## [Unreleased] - 2026-12-10

### Fixed (2027-01-02): WinDM stays open when Android ends its web page engine
- **Android ending the web page engine no longer closes WinDM** (low memory, or a crash of the engine). It used to close the whole app, downloads included, because only the in-app browser answered for it. WinDM's main screen now builds its page again and the downloads keep going; with WinDM in the background or behind its browser, it does so when you come back. An open dialog or text not saved yet is lost with the page. A page that ends the engine 4 times in a minute still closes the app.
- The answer is added to Tauri's generated web view class through `.cargo/config.toml` (wry's own extension point). The browser's pop-up check answers too.

### Fixed (2027-01-01): the browser is part of WinDM's window again
- **No separate Browser window in Recents** (owner). Since build 100519464 the browser had a task of its own, so that WinDM's icon couldn't close it and lose the page. It now opens over WinDM's main screen in the same window.
- **WinDM's icon brings WinDM back as you left it**, with the browser and its page. The main screen is single-task, so opening it closes whatever lies over it; the icon now goes through a screen that shows nothing (`LauncherActivity`) and opens the main screen only when WinDM isn't open. The icon keeps its name (`.MainActivity`, an alias), so it stays on the home screen; the main screen itself is `.HomeActivity`.
- **A shared link, a magnet or the download notification** still opens the main screen and closes the browser. Browser then opens the page you were on again, unless you had closed it.

### Fixed (2026-12-29): Settings page list size; Downloads scrolls with bigger text
- **The Settings page list (☰) has phone sizes** (owner: too small beside the rest): 46 px rows, 15 px words and 20 px icons in a 280 px panel, instead of the desktop sidebar's 30 / 13 / 16 in 240 px.
- **Downloads and Torrents scroll as a whole on a short page** (owner: with bigger text the list couldn't be scrolled). The toolbar, file types and status chips were fixed, and with Larger text and the phone lying down they left the list 14 px. On pages under 640 px high (Large, Larger, or lying down) they now scroll away with the list, as the Grabber does; on a normal upright page they stay.
- **The bottom tabs' names are never cut, whatever the phone's font.** With Large text on a 384 px phone, "Downloads" was cut with slightly wider fonts (found by CI, whose font differs). A tab is now never narrower than its name; the old 64 px minimum had never applied, because the 40 px rule for touch parts outranks it. The layout test checks four fonts at 288 to 384 px.
- `tests/verify-responsive.mjs`: the last download can be reached at normal text and at Larger lying down; the page list's rows, words and icons keep their sizes.

### Fixed (2026-12-28): drop-downs reopened on closing; bigger text in landscape
- **A drop-down closes when its button is tapped again** (owner). Since drop-downs close at once (build 100519623), the tap that closed one reached the button and opened it again. A drop-down that closed now opens only from the next tap or key (`useOncePerTap`, ui/Instant.tsx).
- **Large and Larger text fits in landscape** (phone test of build 100519623: ✕, ⋮ and the right and bottom edges were off the screen; portrait was fine). The zoom was worked out from the whole screen's width, but in landscape the navigation bar and camera cut-out take a strip of it. It now uses the page's own width, again whenever that changes.
- **All five bottom tabs fit with Larger text on a 360 px phone:** on pages under 340 px the tabs shrink (More was cut off).
- `tests/verify-responsive.mjs`: finger taps open and close the Theme drop-down and the color grid twice; Large and Larger fit the screen, also after turning the phone and back, with a landscape screen wider than the page; no bottom tab name is cut.

### Changed (2026-12-28): Advanced settings, status chips, instant drop-downs
- **Removed Settings › Advanced › Backup** (Export and Import settings). Reset all settings stays, under Tools.
- **Removed Settings › Advanced › Other apps** ("Let other apps send downloads") with the aria2-compatible server behind it (`aria2.rs`), not only its switch: a phone that had it on would have kept listening with no way to turn it off. Old settings files load as before; the unused values are dropped.
- **Proxy's drop-down sits next to its title** on a phone, not under it (`Row beside`). With "My own proxy", the address has a row of its own. "Use system setting" is now "System setting", which fits.
- **No box around the status chips** (All, Unfinished, Finished, Failed) in the light theme, on Downloads and Torrents. A line meant for the type switcher went around every tab list.
- **Drop-downs, menus and small pop-ups open and close at once** (`ui/Instant.tsx`): no fade, growing or sliding rows, and a drop-down's text no longer cross-fades after a pick.
- `tests/verify-responsive.mjs` checks each of these, and `PREVIEW_PORT` lets several `--viewport=…` runs go side by side.

### Changed (2026-12-27): Appearance settings; Back in Settings
- **Theme is Dark, Light or Custom** (owner). Frosted and System Preference are gone. An older Frosted setting shows as Dark, and System as what the phone uses, until another is picked.
- **Custom's colors can be picked on the phone.** Android's WebView has no picker for `<input type="color">`, so the swatch did nothing. On a phone, the swatch and ⌄ open WinDM's own grid of 24 colors (accents, then dark and light backgrounds), and the hex field still takes any color.
- **Text size works.** Large and Larger did nothing, because WebView2's zoom is the desktop's. The page is now laid out narrower and shown bigger through its viewport, as a phone browser zooms (`theme.ts viewportZoom`; MainActivity turns on the WebView's wide viewport). Everything grows alike and still fits the screen; CSS `zoom` made full-height parts taller than it. It adjusts when the phone turns.
- **Removed:** Frosted pop-ups (pop-ups are always solid) and Animated icons (always on).
- **Back in Settings goes one step:** the ☰ page list, then the search, then a sub-page, then the page before, and closes Settings only from the first page. Before, it closed all of Settings. `backstack.ts` lets a screen take Back steps before App closes it.
- `tests/verify-responsive.mjs`: Back steps through the pages visited before closing Settings. Theme offers Dark, Light, Custom only; Frosted pop-ups and Animated icons are gone; Custom's accent opens the color grid and a picked color sticks; Size Large zooms the page. The color grid's chips and swatch are 40 px tap targets.

### Fixed (2026-12-27): a caught reel that said "downloading" and then failed
- **Phone test:** one of two Instagram reels caught with Download video failed in the list with "live, protected or in several parts". The catch had a picture track but no sound track WinDM recognised, and the quality picker needs one to pair.
- **More candidates:** WinDM looks at up to 16 of the newest files a page played (was 8), and the browser hands over up to 24 (was 12). A reel page asks for several picture qualities before its sound.
- **Same reel:** a picture track is paired with the sound track of the same video when the links say which. That's the `xpv_asset_id` in Instagram's and Facebook's `efg` parameter, so a preloaded next reel's sound isn't used.
- **No sound found:** the picture track is downloaded alone instead of failing.
- **Honest toast:** "WinDM: downloading …" shows only when the catch can be downloaded. Otherwise the toast says "WinDM couldn't get this video. Play it for a few seconds, then tap Download video again."
- Tests: `caught_files_pair_picture_and_sound_of_the_same_video`.

### Fixed (2026-12-27): blank main screen; ✕ closed the browser on Instagram
- **WinDM's screen sometimes came back blank** after leaving the browser open (3 of about 24 returns in the phone test of build 100519464). Taps still worked, so the page was there but not drawn. WinDM now makes its page draw again when its screen comes back (on resume and on window focus), by hiding and showing its WebView in the same frame. Not yet confirmed on the phone, since the blank screen was rare.
- **✕ closed the browser instead of showing its start page** after Download video on an Instagram reel (owner). ✕ decided between "close the page" and "close the browser" by whether a web address was showing, and something on that page made the check fail. Now ✕, and Back on a first page, close the browser only from the start page itself; anything else (an error page too) shows the start page.

### Fixed (2026-12-27): browser fixes from the phone test of build 100519163
- **Back no longer shows a white page.** After going back to the start page (Back or ✕) and opening another page, Back landed on the blank page the closed one left in the history (4 of 4 tries). Back now goes to the start page there, and landing on a blank page shows the start page.
- **The bar names the app** for sites whose "Open app" button doesn't say which app (Instagram's): "Didn't open the Instagram app", from the site you're on.
- **The bar stays** until ✕ or the next page. It vanished after 8 s, and a late tap went to the page under it.
- **Your page stays when you leave the browser.** Tapping WinDM's icon closed the browser and lost the page, because WinDM's main screen is single-task. The browser now runs in its own task (`taskAffinity`, `singleTask`): WinDM's icon shows WinDM, and **Browser** brings the browser back as you left it. A link WinDM opens goes to the open browser (`onNewIntent`). After a crashed page, the browser starts again in place (`recreate`).
- **Browser is in the bottom bar** (Downloads, Torrents, Grabber, Browser, More) instead of under More. The welcome tour says so.
- Instagram's page doesn't try to open the app by itself, so there's no bar until you tap its "Open Instagram" button. That's expected.

### Fixed (2026-12-27): the browser no longer jumps to other apps
- A shared or copied Threads link opened in WinDM's browser jumped to the Threads app (owner). Links to other apps (Threads, Instagram, Facebook, TikTok, YouTube, X, the Play Store, `intent:` links …) are never opened by themselves now, whether from the page, a frame inside it or a pop-up, tapped or not. A bar says "Didn't open the Threads app · Open app" for when you want it.
- A link that jumps to an app before any page has shown (a short link) opens the web page it names instead, when it names one (`browser_fallback_url`).
- Magnet links still go to WinDM's Add torrent.
- Before, the browser only stopped jumps from the page itself that nobody tapped, with ad block on.

### Changed (2026-12-27): ✕ and Back stay in the browser
- On a page, **✕** closes the page and shows the browser's start page instead of leaving the browser. **Back** on the first page of a visit does the same (Back still goes back through the page's history first). The closed page leaves no history behind, so on the start page ✕ and Back close the browser.
- The bottom ← works on the first page too, going to the start page.

### Added (2026-12-25): ad block, pop-up blocker and a cleaner browser with bookmarks
- **Ad block in WinDM's browser** (`adblock.rs`, `AdBlock.kt`). It uses Brave's blocker (the `adblock` crate, MPL-2.0) with the lists uBlock Origin uses: EasyList, EasyPrivacy, uBlock filters, and AdGuard's pop-up and cookie-notice filters.
  - **Lists:** downloaded at start once a week; an old copy is kept when a download fails.
  - **Engine:** built once and saved as `engine.dat` (about 11 MB), which loads in a moment. Until the first download finishes, nothing is blocked; the shield says so.
  - **Requests:** ads, trackers and ad pages are refused (`shouldInterceptRequest`).
  - **Page parts:** ad boxes and cookie banners are hidden with a style. The page's own rules are applied when it shows, and the general rules for its classes and ids when it has loaded and again 3 s later. This runs through `evaluateJavascript`; pages still get no bridge into WinDM.
- **Pop-up and redirect blocker:**
  - **New windows:** `window.open` and `target=_blank` are blocked, with "Pop-up blocked: site · Open" in a bar at the top. A known ad is blocked quietly. A link to the same site opens in place.
  - **Ad pages:** pages on the lists are stopped the same way, with Open.
  - **App jumps:** jumps to other apps (Play Store, `intent:`) nobody tapped are stopped too.
- **Shield** in the bottom bar: it shows how many ads and pop-ups were blocked on the page. It opens **Ad block**, with "Block ads and pop-ups" (every site) and "Block on this site" (off for a site that breaks).
- **New design:**
  - **Top:** ✕, a rounded address bar showing the site's name with a lock (https) or an info sign (http), ☆ to bookmark, and ⋮.
  - **Bottom:** back, forward, home, the shield and reload.
  - **Icons:** Material icons replace the text arrows.
  - **Panels:** the menu (bookmark, Bookmarks, Ad block, Copy link, Share link, Close) and the other panels are Material bottom sheets.
  - **Theme:** the browser has its own dark theme (`Theme.windm.Browser`).
- **Bookmarks:** ☆ in the address bar adds or removes the page. The **start page** shows bookmarks as coloured letter tiles, 4 per row on a phone and more when wide. A long press gives Open, Rename and Remove. They're saved on the phone only. No history and no tabs (owner).
- **Safer:**
  - **Crashed pages:** if a page's process ends (Android needed the memory, or the page crashed), the browser opens that page again instead of WinDM closing. A page that ends it twice within a minute gets the start page.
  - **Browser on its own:** the browser loads WinDM's library and the saved lists itself, for when Android brings back only the browser after closing WinDM in the background.
  - **Enter key:** a hardware Enter key (a Bluetooth keyboard) now opens the typed address.
- `tools/android-test-apk.sh`: `TARGET=x86_64` builds for an x86_64 emulator.
- **Tests:**
  - Rust: rules block and hide what they should; a saved engine loads back; `live_lists` (by hand) builds the real lists. Here that took 1.3 s, with each check under a few milliseconds; Google ads, PopAds and Analytics were blocked and Pixeldrain and GoFile downloads allowed.
  - On an Android 13 emulator (software CPU): the start page, bookmark tiles, the menu, the shield and long-press panels, and Rename were checked; the engine built from the lists; the Kotlin → Rust calls worked, also with only the browser open; and a crashed page process no longer closed WinDM.
  - Not checked: blocking inside live pages, because the emulator's WebView couldn't render pages under software emulation.

### Changed (2026-12-25): short file names everywhere
- **File names are cut after 3 words** (was 5), with "…" and the extension, in every dialog: Download details, the download windows, the Download video window, the delete question, the "already running" limit message, "Already in your list", and the Download complete / Added / Started again messages. A tap on the name at the top of a dialog still shows it whole. The browser's "WinDM: downloading …" messages say 3 words too.
- **Save to shows the folder only.** A finished video's row showed its whole file name after the folder (device test: four lines for a Facebook video). One helper (`saveFolder`) now gives every Save to row its folder.
- **Videos caught in the browser are named by their title only**, without the code yt-dlp-style names add in brackets ("[a1de37588d3b8da7]"), which for a caught video is just made from the page's address.
- `tests/verify-responsive.mjs`: a finished video with a long title must show "He gets a…" and its folder, and not its whole name.

### Changed (2026-12-25): Reddit posts through WinDM's browser
- **Reddit refused the post lookup on the phone too** (device test: a share link `/r/…/s/…` gave "The site answered 403"). Reddit answers apps only with a bot check, a script a browser must run. WinDM doesn't get around it. Reddit post, share and `redd.it` links now say "Reddit videos download through WinDM's browser", with **Open**: play the video, then tap Download video. The page plays Reddit's HLS list, which WinDM downloads (720p picture with separate sound in the check).
- **`v.redd.it/<id>` links** are still read directly: Reddit's video server answers apps. WinDM gets the HLS list of qualities. The title is "Reddit video", since the post itself isn't read.
- The post `.json` reader and its test are removed.

### Added (2026-12-24): videos from X, Reddit, Pinterest, Vimeo, Dailymotion, Streamable; Instagram and others through the browser
- **Six more video sites, read by WinDM itself** (`sites.rs`), each from the site's own public player or embed answer, no login. A pasted or shared post link opens the Download video window with the title, uploader and qualities, as for YouTube:
  - **X / Twitter** (`x.com`, `twitter.com` …/status/…): X's embed answer, or FixTweet's open API when X refuses it. Plain MP4s with sound, up to 1080p.
  - **Reddit** posts: the post's `.json` (replaced on 2026-12-25 by the browser, see above).
  - **Pinterest** pins (also `pin.it`, story pins): MP4s and HLS.
  - **Vimeo** (also unlisted `vimeo.com/<id>/<hash>` and `player.vimeo.com`): HLS with separate sound.
  - **Dailymotion** (also `dai.ly`): HLS.
  - **Streamable:** MP4s.
- **Download video in WinDM's browser.** While a page plays a video, the browser notes its stream requests (HLS `.m3u8`, DASH `.mpd`, MP4 / WebM files), and a **⬇ Download video** button appears. A tap downloads the video at its best quality with the page's cookies, address and browser name. WinDM reads an HLS list of qualities first, then a DASH playlist, then the files. It checks the first bytes of each file (picture track, sound track) and joins a picture-only file with its sound file (Instagram and Facebook play them apart). A page on a site WinDM reads (YouTube, X, Reddit …) is looked up as if its link were pasted. The request watch only looks at requests and never changes them. Pages still get no bridge into WinDM.
- **Instagram, Facebook, TikTok, Threads and LinkedIn** links say "… videos download through WinDM's browser", with **Open**: play the video there, then tap Download video. These sites need a login or block apps, so WinDM doesn't read them from a link.
- **Audio only** is offered only where the sound is a file of its own WinDM can save as it is (YouTube). For sites whose sound is inside the video, the window shows video qualities only.
- **One HLS or DASH stream** (a video with its sound in the same pieces) is repackaged as a plain MP4 on the phone (Android's MediaMuxer, no re-encoding), which more players open. If Android can't, the joined pieces are kept as they are. `muxMp4` takes one file as both picture and sound, and a picture with no sound track.
- HLS qualities keep their width, so vertical videos (Pinterest, TikTok) get names like YouTube's Shorts (640×1138 → 480p).
- Tests: links to each site, each site's answer (from real answers fetched 2026-12-24), X's embed token (JavaScript's base-36 number text, ported), HLS lists of qualities with separate sound, MP4 track detection, caught-video captures. `live_sites` and `live_caught` check the real sites by hand (`--ignored`). From the build machine, Dailymotion, Vimeo, Streamable, Pinterest and X worked; Reddit refuses data-centre addresses (403) and is untested from a phone.

### Fixed (2026-12-24): torrents over HTTPS (merged from main)
- `main`'s fix (PR #2): rustls-platform-verifier is set up at start, and its Kotlin part ships (Maven `org.rustls:rustls-platform-verifier` 0.2.0, kept by ProGuard), so librqbit's HTTPS (trackers, `.torrent` links, web seeds) no longer panics on Android. Merged with the app ID change.

### Changed (2026-12-24): app ID and APK name
- **App ID `app.windm`** (was `app.windm.desktop`, left from the Windows app). The Kotlin package moved to `app/windm/`, and Gradle (`namespace`, `applicationId`), the ProGuard keep rules and Rust's class lookup (`android.rs`) followed. The Tauri CLI regenerates its Kotlin files and the native bridge names (`Java_app_windm_…`) from the ID. Android treats this as a new app: uninstall the old WinDM once (its downloads list and settings don't carry over), and builds update over each other again from then on.
- **The APK is `WinDM.apk`** (was `WinDM-Mobile-test.apk`), in `apk/` and from `tools/android-test-apk.sh`. The README, docs and issue template say "WinDM" / "WinDM for Android". The GitHub repository keeps its name, `WinDM-Mobile`.

### Added (2026-12-24): first-time tour; no tooltips
- **Welcome tour** (`tour.tsx`): six short steps, shown once on first start. Each lights up one part of the screen (the rest dimmed, with a ring around it) and says what it's for: welcome, Paste link, the download filters, the Downloads / Torrents / Grabber tabs, the speed button, and More. Skip, Back, Next and progress dots; Esc skips. It waits for the Downloads page with nothing else open, and a link shared on first start comes first. **Settings › About › Welcome tour › Show** plays it again. A step whose part isn't on screen (a tablet's wider layout) shows its card in the middle.
- **No tooltips** (owner: a phone has no hover, and a long press showed a bubble over the button just pressed). Fluent's Tooltip is replaced by WinDM's own (`ui/Tooltip`), which shows nothing but still gives the control its name for screen readers.
- `tests/verify-responsive.mjs` marks the tour as seen at start, and has a step that plays it at every size: each card on screen, Next through to Done, then gone.

### Changed (2026-12-11): tapping a download, details buttons, browser data
- **Tapping a download that isn't finished** (running, waiting, paused or failed) opens its Download window, with Stop / Resume / Retry. A finished one opens Download details.
- **Download details:** its buttons share one row in equal columns. A finished download has Open and Show in folder; an unfinished one (from ⋮ › Details) has Download window and Show in folder.
- **"Play while downloading" is removed** from the details, the download windows, the card and the ⋮ menu. A finished file opens with Open.
- **Settings › Advanced › Browser data › Clear:** removes the browser's cookies, page cache, site storage and saved HTTP logins. WinDM's own page storage stays, since some of WinDM's choices live there. The browser never keeps a list of visited pages, and doesn't save form entries or passwords.
- `tests/verify-responsive.mjs`: tapping a running download must open its Download window (with Stop), and a finished one Download details with Open and Show in folder on one row.

### Added (2026-12-11): WinDM's own browser
- **More › Browser:** a browser inside WinDM, on Android's WebView (the Chromium engine Chrome uses). It has an address bar (a link or words to search), back, forward, reload / stop and a loading bar; pages keep their cookies.
- **It catches downloads.** When a page starts a download (a site's own Download button, after a countdown or captcha), WinDM adds it with the page's cookies, browser name and address. The session is saved with the download, encrypted, so the download resumes. A short "WinDM: downloading …" message shows and you keep browsing. The engine picks caught downloads up about once a second, also while the browser covers WinDM. Each one is noted in Activity ("Caught in the browser").
- **Magnets and .torrent links** tapped in the browser open Add torrent. App links (`intent:`, `market:`, …) go to their app.
- **Links that need their own page** open there from Add download instead of failing: a free GoFile link (instead of the premium message), and a Drive file that needs a sign-in (before, the system browser).
- **Kept apart from the app:** the browser is its own Android screen (`BrowserActivity`, not exported). Pages get no JavaScript bridge and aren't WinDM's own WebView, so they can't reach WinDM's commands. Mixed http content on https pages is blocked. Files a page makes inside itself (`blob:`, `data:`) can't be caught, and the browser says so.
- Not a full Chrome: no tabs, bookmarks, extensions or ad blocking. Google blocks its own sign-in inside apps.

### Changed (2026-12-11): download window buttons
- **The running download window** (files and torrents): ⌃ and Cancel on the left; Speed and Stop / Resume / Retry together on the right (Play too, for a video that can play while downloading). Everything fits on one row at 360 px: a spacer's extra gap made the row 1 px too wide, so the right group now sits there with `margin-left: auto`.
- **"When done" is removed** from the download windows (owner: not needed on a phone): its menu ("Open the file", "Close this window") and the window closing itself. "When all downloads finish" in Settings stays.
- A waiting download says "Waiting for a free place" instead of "Waiting in the queue".
- Add download, Download video and Add torrent: **Cancel on the left**, **Speed and the download button together on the right**, on one row. On phones the button says "Download" so all three fit at 360 px.

### Removed (2026-12-11): queues and the scheduler
- **The phone app stays simple** (owner): downloads, YouTube, file hosts, the Site grabber and torrents. Gone are:
  - Main queue and all other queues
  - the Scheduler (start and stop times, days, repeat, "when the queue finishes")
  - "Download later" in Add download, Download video and Add torrent
  - the queue chips and "New queue" on Downloads, and "Add to queue" / "Move to queue" in the toolbar and row menus
  - the queue section of the ⋮ menu, and the Scheduler in More and in the sidebar
  - the "Queue finished" notification
  - the slower speed's "On a schedule" (days and times); its switch stays
- **Engine:** the queue list, its commands (`put_queue`, `delete_queue`, `start_queue`, `stop_queue`, `set_task_queue`, `move_task`), the per-minute schedule check and the schedule settings are removed. Waiting downloads start in order up to "Downloads at the same time", and "Download limit reached" and "when all finish → close WinDM" stay. Downloads saved with a queue load as before, with the queue cleared.

### Changed (2026-12-11): smaller dialogs
- **Download and Torrent details on phones:** groups sit two to a row (Progress beside Connection, Transfer beside Peers), with labels over their values in the half columns. A long group (File) spans the width, and rows that only say "—" are left out. A finished download's sheet is about half as tall.
- **File names in dialogs** show their first 5 words, "…" and the extension. A tap shows the whole name, and another tap shortens it again (`ui/TapName`). This applies to the details sheets, the download and torrent windows, Download complete, Add download and Download video.
- **Paths read from `Download/…`** instead of `/storage/emulated/0/Download/…`. "Save to" shows the folder, since the name is at the top already. The download windows show the site in Address, and Copy still copies the whole link.

### Added (2026-12-11): file host links
- **GoFile** (`gofile.io/d/…`). GoFile's API answers free accounts "error-notPremium": reading a folder from an app is a premium feature, and its website's way around that is an obfuscated token made to stop automated access, which WinDM doesn't work around. With a premium account token (new **Settings › Advanced › GoFile account token**, kept encrypted with the Android Keystore and never shown again), WinDM reads the folder through GoFile's API. A folder with one file goes straight to Add download; a bigger folder lists its files in the Site grabber. GoFile's file links get the token as their `accountToken` cookie, saved with the download (encrypted) so it resumes. Without a token, WinDM says so plainly instead of saving GoFile's page as a file.
- **Pixeldrain lists** (`pixeldrain.com/l/…`), through Pixeldrain's public API: one file goes to Add download, more are listed in the Site grabber. Single files (`/u/…`) and **Google Drive** links (including the big-file "can't scan for viruses" step) already worked; the desktop WinDM had them.
- Pasted or shared Pixeldrain and GoFile links open Add download instead of the Site grabber.

### Changed (device test of build 100495210)
- **Speed button on phones:** it only opens for a tap that starts on it, not in its first 0.4 s after it comes back, and it has no hover highlight on touch screens. The link bar's and search's ✕ sits exactly where the speed button comes back, so the rest of that tap could open the panel, which dropped down and closed again.
- **Equal margins on phones.** Android's WebView kept 10 px for scrollbars on the right of every scroll area, so the right margin was wider than the left. Phones keep no space for scrollbars now (touch scrolling needs none).
- **The Downloads type switcher (All, Video, Music, …) fills the width.** The toolbar it sits in is pulled out to the page edges like the cards, but its own `maxWidth: 100%` stopped it 24 px short on the right. On phones the options share the width (`Switcher` `fill`).
- **Downloads toolbar on phones:** the actions fill one row across the width, with the overflow menu as a vertical ⋮ at its end. The ⋯ button had wrapped to a row of its own.
- **Saved messages (SVGs, Site grabber):** rounded corners. On phones the text wraps, the folder is shown from `WinDM/…`, and Open folder and a close button sit under it. The full path had run over a clipped "Open folder" button.
- `tests/verify-responsive.mjs`: `SHOTS_DIR=<folder>` saves a picture at every check.

### Fixed (full adb test of build 100495102, 2026-12-11: 29 of 37 steps passed)
- **Magnet links and .torrent links hung on "Reading…" for good.** librqbit's HTTPS client (reqwest 0.13) checks certificates with rustls-platform-verifier, which panics on Android unless it is set up with a Kotlin component WinDM doesn't ship yet. The panic happened inside the request Add torrent waited on, so neither an error nor the 90 s "add without the file list" offer ever came. Now:
  - WinDM downloads a `.torrent` link itself, with its own HTTP client (at most 20 MB, and it must be a torrent file).
  - Magnets and the public tracker list use only UDP and `http://` trackers. DHT and those still find the peers; `wss://` is WebTorrent, which librqbit doesn't speak anyway.
  - Adding a torrent runs in its own task, so a panic inside librqbit becomes an error ("The torrent engine stopped while reading this torrent…") instead of a window that never answers.
- **Saved sites: Share** is in the file viewer and in the bar for picked files. It was only in the long-press menu.
- **Site grabber:** nothing starts ticked. Ticking everything offered about 5 GB at one tap on mobile data.
- **New queue** creates a queue ("Queue N") and opens the Scheduler on it. It only opened the Scheduler on Main queue.
- **Text fields:** no automatic capitals or autocorrect in any field. The keyboard had turned `http://` into `Http://`, a user name into "Windmtest", and "trailer" into "Trailer" in search.
- **Add torrent:** a .torrent file picked on the phone shows its name, not its `content://…` address.
- **Torrent window:** "Save to" shows the torrent's folder (`Torrents/Sintel`). It said `Torrents/Sintel/Sintel`.
- **Download folder:** the text says Download or Documents, which is what Android allows and what WinDM checks by writing a test file. Folder picker has a Documents shortcut.
- **"Downloading" list renamed "Unfinished"**, since it holds paused and waiting downloads too.
- **Desktop leftovers removed:**
  - keyboard-shortcut hints in menus ("Enter", "Ctrl+C", "F2", "Delete") and in the link and search fields
  - Settings › General › Help and About › Welcome tour (both said "comes later")
  - "Windows" heading (now "Download windows")
  - "point at", "clicks" and "browser" wording
  - "Browser cookies" (now "Your data stays on this phone")
  - the Scheduler's "the tray is fine"

### Fixed (adb test of build 100495064, 2026-12-11: Short shared, downloaded at 1080p through VISIONOS, notification prompt shown)
- Activity's "Download finished" size uses the screens' units (1024 bytes a KB): it said 44.4 MB for a file the screens called 42.4 MB.
- Activity's stream line names a vertical video by its short side, as the quality list does ("137 1080p", was "137 1920p").

### Fixed (device test of build 100495047: YouTube videos download)
- The quality list's radio buttons were 40 px circles on phones. The 40 px touch minimum for tabs and segmented buttons (`[role="radio"]`) also caught the radio button's circle, whose row is already the touch area. The circle is back to 16 px.
- Toasts (Download complete, Download failed, …) show their text on one line, cut with "…". A long file name took three lines.

### Fixed (device test of build 100495018)
- **YouTube 403s: WinDM now asks as YouTube on Apple Vision Pro (`VISIONOS`) first.** The visitor ID got the Quest app past the bot check, but YouTube refused its stream at once too. yt-dlp's current settings show why: the Android, iOS and Quest apps' stream links all need a PO token now, and without JavaScript yt-dlp uses only `visionos`, whose links need none. It can't read "made for kids" videos, so the other apps stay as fallbacks, now with yt-dlp's current versions (Android 21.26.364, iOS 21.26.4).
- The automatic retry after a refused stream reused the lookup the Download video window had made, so it got the same refused links. A refusal now forgets that lookup, and the retry asks YouTube again.

### Fixed (device test of build 100494990)
- **YouTube's bot check on the Quest app.** The log showed the Quest app (`ANDROID_VR`) answered "Sign in to confirm you're not a bot", so WinDM fell back to the Android app. That app's links are refused at once for normal videos (Shorts still download). WinDM now sends YouTube's visitor ID with every lookup, like YouTube's own apps and yt-dlp: it reads it from the video's page, or takes the one YouTube gives in its first answer. After a bot check it asks the Quest app once more with that visitor ID.
- After a refused stream, the retry now moves on to the next YouTube app. It used to ask the Android app again when the app before it had been passed over.

### Fixed (device test of build 100494973)
- **The download window showed no progress** while the download's row in the list moved. Progress goes to the task store and the app's state only changes when a download starts, stops or fails, but the in-app download window read the app's state. It now reads the task store (`useLiveTask`), like the list.
- YouTube videos: Activity now says which YouTube app the streams came from, which streams were picked, and why other apps were passed over. A refused stream's error (Error log) names the app. The request also sends the app's User-Agent in its context, as yt-dlp does. This is to find the cause of the 403s that remain.

### Fixed (device test of build 100494821)
- **YouTube videos failing with "403 Forbidden"** partway through while Shorts worked. WinDM asked YouTube for the streams as its Android app, whose stream links now need a "PO token": without one, YouTube sends about the first part and then refuses. WinDM now asks as YouTube's Meta Quest app (`ANDROID_VR`) first, whose links don't need one, with the Android and iOS apps as fallbacks (age-restricted videos). When YouTube still refuses a stream, WinDM looks the video up again with the next app and continues from what's downloaded, once by itself, and Retry does the same.
- **Errors in the download screens are short.** The details sheet, download window and torrent panel show the first line only, with web addresses cut to the site name and at most 160 characters. A YouTube 403 used to fill the screen with a 1,500-character link. The Error log keeps the full text. Video errors now use the same plain words as file downloads.

### Removed (night of 2026-12-10): the repo is Android-only
- **Everything that only served the Windows app is gone.** The installer (`windm-setup`), the browser add-on and its native helper (`extension-chrome`, `windm-nmhost`), the Windows release workflow, the Windows build config and the desktop docs and screenshots.
- From the app: the tray icon, app updates, start with Windows, keep the PC awake, Edge page capture (page pictures and PDFs), the yt-dlp / FFmpeg / Deno tools, Spotify and playlist downloads, the GIFs page, font and keyboard-shortcut settings, the window caption buttons, and the separate pop-up windows. Their settings, commands and dependencies (`windows`, updater, single-instance, tray) went with them.
- Prompts from the engine (a site asks to sign in, the download limit is reached) now open over the page as in-app windows (`open-window` event) instead of their own windows.
- CI is one "Tests" workflow on Linux: the UI build, `cargo test` for `windm-core` and the app, and the layout test. The "Android build" workflow is unchanged.
- The layout test's wide size is now an Android tablet (1280 × 800 landscape) instead of a Windows desktop. Tablets keep the wide layout with the sidebar.

### Fixed (night of 2026-12-10)
- Android picked a 360p YouTube stream when a higher one was there. Without FFmpeg, the stream picker preferred one file with sound and video over a better video joined with sound. It now prefers MP4, then H.264 (which `muxMp4` can join), then the highest resolution.
- YouTube refusals are explained in plain words: protected (DRM) videos, bot checks, age-restricted, private or sign-in videos, and videos not available in your country.

### Changed (evening of 2026-12-10)
- **Android 14+: downloads run as user-initiated data transfer jobs** (`DownloadJobService`, `RUN_USER_INITIATED_JOBS`) when WinDM is on screen as they start. Unlike the foreground service, whose dataSync type gets about 6 hours a day on Android 15+, these jobs have no daily limit. They show the same "Downloading…" notification. The foreground service is still used on older Android, and when a download starts while WinDM is in the background. Pause all now also stops the service that only took the tap.
- **Phones in landscape** use the phone layout everywhere. Components that didn't pass a platform checked only the width and fell back to the desktop layout at 823 px wide (30 px settings rows, 16 px checkboxes). `isMobileViewport` now detects Android from the WebView itself.
- The speed panel sits under dialogs and sheets (stacking order 45, was 1000). In landscape, its button covered a sheet's Close button.
- In a saved site's view on phones, the header, filter bar and files scroll together. In landscape the bar was pushed off-screen.
- In-app windows on phones (Add download, Download video, playlist, Spotify) no longer mark their content as a second dialog inside the sheet.
- `tests/verify-responsive.mjs` uses the Android WebView's browser name for phone sizes, turns motion off, and waits for windows to stop moving before measuring. **All five sizes pass** (360, 384, 412, 823 landscape, 1280 wide). It was 333 failures once the suite first ran to the end.
- Docs: README has a "WinDM on Android" section (what works, what doesn't, permissions) and an Android privacy note. CONTRIBUTING covers Android changes; SECURITY asks for the Android version.

### Changed (storage, later on 2026-12-10)
- **No more "All files access".** `MANAGE_EXTERNAL_STORAGE` and the prompt for it at first start are gone. Google Play only allows that permission for file managers. Since Android 11, an app may create files in the shared Download folder by path with no permission, and the files it makes there are its own. Android 10 and older still ask for the old write permission (`WRITE_EXTERNAL_STORAGE`, now `maxSdkVersion="29"`; `READ_EXTERNAL_STORAGE` is `maxSdkVersion="32"`).
- Choose folder on Android starts in Download, offers Download and Download/WinDM, and checks that WinDM can write a folder before taking it (`check_folder`, which writes and removes a probe file). A typed download folder in Settings gets the same check. The engine also refuses an unwritable folder.
- At start, a download folder that can't be written any more (chosen under "All files access" in earlier builds) goes back to Download, with a note in Activity.
- Finished downloads and torrents are added to Android's media index (`MediaScannerConnection`), so they show in the Files and Gallery apps right away, also on Android 10 and older.
- A download refused by Android's storage rules says to choose a folder inside Download, instead of "Permission denied".

### Added (later on 2026-12-10)
- **Pause all** button on the "Downloading…" notification. The engine picks it up with its next notification update, within about 2 s.
- `windm/tools/android-test-apk.sh`: builds a signed arm64 test APK whose versionCode rises with every build (100,000,000 + minutes since 2026-01-01). Test builds used to share versionCode 1009041, and some phones' installers sat on "Installing…" until the old app was removed.
- Tests for the Android YouTube reader: video IDs from every link form, and the InnerTube answer turned into formats (`innertube_doc`, now a pure function), down to the streams the downloader picks.

### Changed (later on 2026-12-10)
- Android: video links WinDM can't read there (other sites, playlists, Spotify) now say so at once instead of opening a window that fails. A YouTube video opened from a playlist (`watch?v=…&list=…`) downloads as that one video.
- Joining YouTube video and sound on Android (`muxMp4`): samples are interleaved in time order, the buffer is sized from the streams' largest sample (a fixed 1 MB buffer could throw), the video's rotation is kept, finishing the file is part of the result, and a half-written file is deleted on failure.
- Free space comes from `statvfs` on Linux and Android instead of parsing `df`.
- Phones: tabs, segmented buttons and radio-style toggles are at least 40 × 40 px (tabs were 36 px), and switches have a 40 × 40 px touch area.
- `tests/verify-responsive.mjs` finds Chromium on Linux and macOS (Playwright's own, or the system's), and closes the stacked Details sheet before switching sections. It used to stop at the Torrents step, so the phone checks never ran to the end.

### Fixed (Site grabber)
- On phones, the grabbed file list can be scrolled again. The page header, filters and list now scroll together, so the list is no longer squeezed to a 16 px sliver between them and the download bar. The download bar is more compact on phones: the folder field became a "Save to" button, and the chosen folder's name shows in the count line.
- Android: no more endless spinner where the page picture would be (it needs Edge, so it isn't shown on Android).
- Android: Save as HTML works. Without Edge it saves the page's own HTML (`.html`) instead of failing with "Microsoft Edge wasn't found".
- Android: Grab SVGs is shown. Without Edge it reads the SVGs from the page's HTML.
- Android: the GIFs tab is hidden, since only the browser add-on can fill it. "Copy" on a saved site's file becomes **Share** (the system share sheet, new `share_files` command and `MainActivity.shareFiles`).
- Show in folder on saved-site files (and the other "Open folder" buttons given a file) now shows the folder, instead of opening the file itself. `open_folder` takes `reveal`, and reports when no app opened it.

### Changed
- Show in folder now tries the system Files app (DocumentsUI) first, since it opens the folder it's given, then Samsung My Files, then any files app. Build 6 put My Files first; it accepted the launch but ignored the folder. The route used is logged under the `WinDM` logcat tag.
- Android no longer starts desktop-only work: the browser add-on's control port, the "Start with Windows" registry check (it ran `reg.exe`) and the keep-the-PC-awake loop.
- The Activity log's start line on Android names the Android version and phone (`getprop`) instead of running `cmd /c ver` and asking for yt-dlp, FFmpeg and Deno.
- Messages Android users see say "device" instead of "PC" (missing file, too many requests).
- CI: a new **Android build** workflow builds the arm64 APK (release, unsigned) on pushes to main and on pull requests, and keeps it as an artifact. The Windows workflow now runs the app's tests with `--lib`: since the Android port they live in the library, and `--bin windm` ran none. `docs/BUILDING.md` has an Android section.

### Added
- Encrypted secrets on Android: a download's browser cookies and referrer (`secure.rs`) and the proxy login (`credentials.rs`) are now encrypted with AES-256-GCM using a key held in the Android Keystore (`SecureStore.kt`, `android::keystore`). Nothing is written in the clear if the Keystore refuses. Files from earlier Android builds, which carry no `WDMK1` mark, are still read.
- The proxy user name and password can now be set on Android (Settings › Advanced, with your own proxy chosen). Before, they were hidden because there was nowhere safe to keep them.
- Add torrent: a magnet whose file list doesn't arrive within 90 s now says so, and can be added anyway without choosing files. It starts once peers are found. It used to sit on "Reading…" forever.

### Fixed
- Fixed every Rust → Kotlin call on Android failing with `NoSuchMethodError` (found in device testing on a Galaxy S23 Ultra): `ndk_context` gives the Application context, whose class is the framework's `android.app.Application`, so the static methods were looked up on the wrong class. `android::jvm` now loads `app.windm.desktop.MainActivity` once through the context's ClassLoader and caches it. This fixes the download service, Share › WinDM, magnet and `.torrent` intents, Open / Show in folder, foreground detection, and the older `.torrent` `content://` reading and on-device MP4 muxing, which went through the same broken lookup.
- Fixed Android downloads landing in `Download/WinDM/WinDM/…`: the default download folder is now `Download`, and a download folder already named `WinDM` counts as the WinDM folder itself (`engine::windm_root_in`, `windmPath` in `api.ts`).
- Open, Show in folder and Play now show an error when no app on the device opens the file, instead of silently doing nothing (`open_path` returns whether it worked; `openOrSay` in `opener.ts`).
- Link fields no longer get autocorrected or auto-capitalised by Android keyboards ("Https", ". Hetzner. Com"): `linkFieldProps` (URL keyboard, no autocorrect, no auto-capitals, no spellcheck) on every link field.
- A link that isn't a valid web address now says so, instead of "Couldn't reach the site (network error)".
- Android Back with a text field focused now only leaves the field. It no longer closes or acts on the sheet.
- Fixed "No such file or directory (os error 2)" when adding a `.torrent` file picked on Android: WinDM's own copy of the file was made with a plain file copy from the picker's `content://` link. It is now read through the content resolver (`torrent::read_file`).
- A new torrent whose default folder already has files in it (an earlier failed attempt, or another torrent with the same name) now goes into the next free `Name (2)` folder instead of failing with "error creating a new file … File exists (os error 17)". A folder you choose yourself still never gets its files overwritten, and the error now says so in plain words.
- Opening a `.torrent` file through a `file://` link (older file managers) now hands the engine a plain path instead of a link it couldn't read.
- Show in folder (and Open on a multi-file torrent) now opens that folder itself on Samsung (My Files' own start-path launch) and in Google's or Android's Files app, instead of the Download folder or the files app's start page.

## [Unreleased] - 2026-12-09

### Added
- Added a foreground download service on Android (`DownloadService.kt`, driven from the engine ticker through `windm/src-tauri/src/android.rs`) with an ongoing "Downloading…" progress notification, a partial wake lock and a Wi-Fi lock, so downloads keep running when WinDM is in the background. It stops 8 s after the last download ends, and stops cleanly on the Android 15 data-sync time limit.
- Added **Share › WinDM** for links (`ACTION_SEND` `text/plain`, first link in the shared text) and `.torrent` files, plus opening magnet links and `.torrent` files with WinDM (`ACTION_VIEW`). `MainActivity` queues them; the page picks them up through the new `take_incoming` command (`window.__windmIncoming` in `App.tsx`).
- Added the Android 13+ runtime notification permission prompt (`POST_NOTIFICATIONS`), asked before the all-files access prompt.

### Fixed
- Fixed Open / Show in folder and Open in browser on Android, which did nothing (they ran `xdg-open`): files now open through the app's `FileProvider` with the user's chosen app, folders open in the system Files app, links in the browser.
- System notifications on Android now use whether WinDM is actually on screen (`MainActivity.isInForeground`) instead of the window's visibility, which was always true.
- Added ProGuard `-keep` rules for the `MainActivity` methods the Rust side calls through JNI, so release (minified) builds don't strip them.
- Removed the "Fixed" entries that were repeated under 2026-12-08 and 2026-12-07.

## [Unreleased] - 2026-12-09 (earlier)

### Fixed
- Fixed `.torrent` file picking on Android (`content://` URIs returning `os error 2`) by adding `MainActivity.readContentUri` (`contentResolver.openInputStream`) and `read_content_uri` in `windm/src-tauri/src/torrent.rs` for both `inspect` and `add`.
- Removed remaining `ensure_tools` / `yt-dlp` fallback calls on Android (`engine/runners.rs`, `commands/media.rs`, `tools.rs`, `control.rs`, `media.rs`) so YouTube downloads run directly via InnerTube + `windm_core` without triggering `"Install yt-dlp and put it on PATH"`.
- Fixed YouTube HTTP 400 error on Android by updating InnerTube clients to `ANDROID 20.10.38` and `IOS 20.10.4` with matching `User-Agent` headers in `windm/src-tauri/src/media.rs`.
- Added adaptive video/audio stream selection and native on-device MP4+M4A muxing (`MainActivity.muxMp4` via Android `MediaExtractor` + `MediaMuxer` and JNI in `media.rs` / `engine/runners.rs`) so YouTube Shorts and adaptive videos download without `ffmpeg`.

### Added
- Added Android in-app **Choose folder** browser (`windm/src/FolderPicker.tsx`, `api.listDirs` in `windm/src/api.ts`, `list_dirs` / `create_dir` Tauri commands in `commands/tasks.rs`) and Android 11+ `MANAGE_EXTERNAL_STORAGE` prompt in `MainActivity.kt`, fixing the `Browse` button across Settings, Torrents, and Site Grabber.
- Added pure-Rust YouTube & Shorts InnerTube extractor (`youtube_video_id` / `youtube_innertube_json` in `windm/src-tauri/src/media.rs`) with direct single-stream progressive MP4 / audio download in `engine/runners.rs`, removing the desktop `yt-dlp` / `ffmpeg` requirement on Android.
- Added Android back-button / gesture navigation (`OnBackPressedCallback` in `MainActivity.kt` + `window.__windmHandleBack` in `App.tsx` and `BottomNav.tsx`) so pressing Back closes open sheets/dialogs/menus or returns from sub-screens (Error log, Settings, Scheduler, Site grabber sub-views) to the main screens before backgrounding the app.
- Wired Android `app_data_dir()` and `app_cache_dir()` at startup (`windm/src-tauri/src/lib.rs`, `engine/mod.rs`, `windm-core/src/ipc.rs`) and defaulted Android downloads to `/storage/emulated/0/Download/WinDM`.
- Added Android storage & notification permissions (`READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `MANAGE_EXTERNAL_STORAGE`, `POST_NOTIFICATIONS`, `requestLegacyExternalStorage`) in `AndroidManifest.xml`.
- Enabled `librqbit` torrent & persistent DHT on Android (`windm/src-tauri/src/torrent.rs` explicit `DhtPersistenceConfig` path in app data dir).

### Changed
- Enabled free download path editing in `windm/src/settings.tsx` (`Enter`/`onBlur`) and guarded desktop-only file pickers in `torrents.tsx` and `gifs.tsx`.
- Removed Windows-only and non-Android options when running on Android (`settings.tsx`, `scheduler.tsx`, `downloadwindow.tsx`, `MobileWindowHost.tsx`, `fileinfo.tsx`, `grabber.tsx`, `sitegrabber.tsx`, `svggrabber.tsx`) while keeping desktop UI intact.

## [Unreleased] - 2026-12-08

### Added
- Added responsive mobile shell & navigation (`windm/src/responsive.ts`, `windm/src/BottomNav.tsx`, `windm/src/MobileWindowHost.tsx`) converting the desktop sidebar into a mobile bottom navigation bar on narrow viewports (`< 768px` / Android `< 960px`) and routing small windows in-app.
- Added mobile-responsive layouts, touch-friendly controls, and responsive dialogs/sheets/cards/tables across primary views (`App.tsx`, `downloader.tsx`, `torrents.tsx`, `sitegrabber.tsx`, `grabber.tsx`, `settings.tsx`, `scheduler.tsx`, `search.tsx`, `speedpanel.tsx`, `torrentpanel.tsx`, `ui/*`).
- Added IME keyboard inset handling and light/dark system bar icon contrast in `MainActivity.kt`.
- Added Playwright responsive verification suite (`windm/tests/verify-responsive.mjs`).

## [Unreleased] - 2026-12-07

### Added
- Initialized Tauri v2 Android project (`windm/src-tauri/gen/android`) via `tauri android init`.
- Added `[lib]` crate target (`windm_lib`, `cdylib`/`staticlib`/`rlib`) in `windm/src-tauri/Cargo.toml` and `#[cfg_attr(mobile, tauri::mobile_entry_point)] pub fn run()` in `windm/src-tauri/src/lib.rs`.
- Verified first Android `arm64-v8a` debug APK build (`app-arm64-debug.apk`).

### Fixed
- Applied Android `WindowInsetsCompat` (`systemBars` + `displayCutout`) padding in `MainActivity.kt` and added `viewport-fit=cover` in `windm/index.html` so the app no longer draws behind the mobile status bar and navigation bar.

### Changed
- Moved desktop-only dependencies (`tauri` `tray-icon` feature, `tauri-plugin-single-instance`, `tauri-plugin-updater`) under `[target.'cfg(not(any(target_os = "android", target_os = "ios")))'.dependencies]` in `windm/src-tauri/Cargo.toml`.
- Gated desktop-only APIs (`tauri::menu`, `tauri::tray`, `tauri_plugin_single_instance`, `tauri_plugin_updater`, and desktop window builder/control methods) behind `#[cfg(desktop)]` in `windm/src-tauri/src/lib.rs` and `windm/src-tauri/src/appupdate.rs`.
- Gated Windows `CommandExt::creation_flags` behind `#[cfg(windows)]` in `windm/src-tauri/src/appupdate.rs`.
