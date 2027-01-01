# WinDM full test plan (adb)

For a test run on a real phone over adb, before a demo. Each step: what to do, then **Pass** = what should happen.
Take a screenshot at every step (`adb exec-out screencap -p > NN-name.png`) and note PASS / FAIL / SKIP with the
reason. Find buttons from the screenshot, tap with `adb shell input tap X Y`, type with `adb shell input text`, go
back with `adb shell input keyevent 4`.

Keep `adb logcat -v time --pid $(adb shell pidof app.windm)` running into a file the whole time (restart it
after the app restarts). Report any `FATAL`, `AndroidRuntime`, `NoSuchMethodError` or `WinDM` lines.

Test links (all free, legal content):
- Small file: `https://proof.ovh.net/files/100Mb.dat`
- Big file: `https://proof.ovh.net/files/1Gb.dat`
- Torrent file: `https://webtorrent.io/torrents/sintel.torrent`
- Magnet: `magnet:?xt=urn:btih:08ada5a7a6183aae1e09d831df6748d566095a10&dn=Sintel&tr=udp%3A%2F%2Fexplodie.org%3A6969&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337&tr=wss%3A%2F%2Ftracker.webtorrent.dev&ws=https%3A%2F%2Fwebtorrent.io%2Ftorrents%2F`
- YouTube video: `https://www.youtube.com/watch?v=aqz-KE-bpKQ` (Big Buck Bunny, 10 min)
- YouTube Short: `https://youtube.com/shorts/W660d4HVneQ`
- Not supported (should say so): `https://vimeo.com/76979871`
- Page for the Site grabber: `https://proof.ovh.net/files/` (a list of test files); for SVGs `https://getbootstrap.com/`

## 0. Install and first start
1. `adb uninstall app.windm` then `adb install -r WinDM.apk`. **Pass:** Success. (A new
   build doesn't install over an old one yet: known, parked.)
2. Launch (`adb shell monkey -p app.windm 1`). **Pass:** the notification permission prompt appears
   (Android 13+); after Allow, Downloads opens with an empty list, no crash.

## 1. File downloads
3. **+** (Add download), paste the small file link, Download. **Pass:** the download window opens and its
   percentage, speed and bar move (they used to stay at 0 %), the row in the list moves too, and it ends as
   Complete. File is in `Download/WinDM/...` (`adb shell ls -la /sdcard/Download/WinDM -R`).
4. Start the big file. While it runs: **Pause**, wait 5 s, **Resume**. **Pass:** it continues from where it was,
   not from 0.
5. Press Home (app in background), wait 60 s, pull down the notification shade. **Pass:** "Downloading…"
   notification with progress; the download kept going. Tap **Pause all** on it. **Pass:** the download pauses
   within ~2 s. Resume it from the app.
6. Turn the screen off (`adb shell input keyevent 26`) for 2 minutes, then on. **Pass:** the download kept going
   (or finished).
7. Add the small file again. **Pass:** WinDM asks what to do with the existing file (rename / replace); the
   rename gives `name (1).ext`.
8. Add a broken link (`https://proof.ovh.net/files/nope.dat`, a 404). **Pass:** Failed with a short, plain error on
   one or two lines, no long web address.
9. On a finished row: **Open**, then back; **Show in folder**. **Pass:** Open plays/opens the file in another app;
   Show in folder opens a Files app *in that folder* (report which app and which folder).
10. Delete a finished row (with and without "delete the file"). **Pass:** row gone; the file is gone only when
    asked.

## 2. Sharing to WinDM
11. Share a link: `adb shell am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT "<small file link>" -n app.windm/.HomeActivity`.
    **Pass:** the Add download window opens with the link filled in.
12. Copy a link to the clipboard (`adb shell am broadcast` isn't reliable: type it into any text field and copy, or
    skip) and open WinDM. **Pass:** a "Link copied" banner offers to download it.

## 3. YouTube
13. Share the YouTube video link (as in 11). **Pass:** Download video window with title, thumbnail and qualities
    (1080p … 144p) with sizes; the round buttons are small (not big circles).
14. Pick 720p, Download. **Pass:** completes; file plays with picture **and** sound. In More › Error log ›
    Activity: "Streams from YouTube's VISIONOS app: … 720p + 140 sound".
15. Same video, **Audio only**. **Pass:** an `.m4a` that plays.
16. Share the Short. **Pass:** completes at 1080p.
17. Share an X post with a video, then a Pinterest, a Vimeo and a Dailymotion video. **Pass:** each opens the
    Download video window with its title and qualities, and no Audio only tab except Vimeo's; Best downloads and plays
    with sound.
17a. Share an Instagram reel link. **Pass:** "Instagram videos download through WinDM's browser" with Open. Open it,
    sign in if asked, play the reel. **Pass:** ⬇ Download video shows; tapping it says "getting the video…", then
    "downloading …"; the file plays with picture and sound. Same for a Reddit post (share link), a TikTok and a
    Facebook video.
18. "Download complete" toast. **Pass:** its text is one line, cut with "…".

## 4. Torrents
19. Torrents tab › add the torrent file link. **Pass:** file list shown; Download; progress, peers and speed
    move; the Details panel opens.
20. Add the magnet link. **Pass:** "reading the file list" ends within 90 s (or offers to add without the list);
    then it downloads. Pause / Resume work.
21. Add the same torrent again after it finished (or while a folder of that name exists). **Pass:** no "File
    exists" error: it uses `Name (2)`.
22. Open / Show in folder on a torrent. **Pass:** opens the torrent's own folder.

## 5. Site grabber
23. Grabber tab › paste the page link › Grab. **Pass:** a list of the page's files; it **scrolls** to the end.
24. Tick 2 files › Download. **Pass:** both download into `Download/WinDM/Link Grabber/<site>/`.
25. **Grab SVGs** (on getbootstrap.com). **Pass:** an SVG gallery; open one in the editor; Save.
26. Save the page as HTML. **Pass:** an `.html` file is saved.
27. Saved sites: open the site › a file › **Share**. **Pass:** the Android share sheet opens.

## 6. Settings
28. More › Settings: open every page (General, Appearance, Notifications, Downloads, Speed, Torrents, Advanced,
    About). **Pass:** nothing blank, nothing cut off, no mention of Windows / PC / Edge / add-on / yt-dlp /
    FFmpeg.
29. Downloads › Choose folder: pick `Download/WinDM`. **Pass:** accepted. Try a folder outside Download (e.g.
    `DCIM`): **Pass:** refused with a clear reason, old folder kept.
30. Appearance: Theme offers Dark, Light, Custom only (no Frosted pop-ups, no Animated icons). Switch Light / Dark.
    **Pass:** the whole app follows. Custom: tap the accent swatch. **Pass:** a grid of colors; a picked one colors
    buttons and switches. Size › Large, then Larger. **Pass:** text and buttons grow, nothing cut off, upright and lying
    down, and Downloads scrolls to its last item; Normal puts it back. In Settings open Speed, then Appearance, press Back. **Pass:** Speed; Back again goes on back, and closes
    Settings only from the first page.
31. Speed: set a limit (e.g. 200 KB/s), start the big file. **Pass:** speed stays near the limit. Remove the
    limit.
32. Advanced: no Backup and no Other apps; Reset all settings is under Tools. Proxy's drop-down is next to its title.
    Drop-downs open at once, without an animation; tapping the button again closes them and they stay closed. Light theme: no box around All / Unfinished / Finished / Failed.
    Proxy › My own proxy: enter any user name and password, save. Force-stop
    (`adb shell am force-stop app.windm`) and relaunch. **Pass:** the user name is still there and the
    password shows as saved. Set the proxy back to None.

## 7. Other screens
33. More: only Error log and Settings (no Scheduler); Add download has no "Download later". **Pass:** nothing about queues anywhere.
34. More › Error log: Open / Solved / Activity tabs; **Copy all**; **Export**. **Pass:** export saves a text file
    (report where).
35. Search (magnifier): search a file name. **Pass:** the list filters.
36. Rotate to landscape (`adb shell settings put system accelerometer_rotation 0; adb shell settings put system user_rotation 1`),
    visit Downloads, a download window, Settings. **Pass:** phone layout, nothing cut off. Rotate back
    (`user_rotation 0`, `accelerometer_rotation 1`).
37. In Add download with the keyboard open, press Back. **Pass:** the first Back only closes the keyboard; it
    doesn't start the download.
38. Browser (bottom bar). **Pass:** the start page with "No bookmarks yet" and the ad block card; bottom bar ← → ⌂ 🛡 ⟳.
    Open a file host's countdown page (a free GoFile link, a movie or file site you use). **Pass:** fewer ads; a
    pop-up shows "Pop-up blocked: … · Open" at the top instead of taking over the page; the shield counts blocked
    items. Tap the shield, turn "Block on this site" off. **Pass:** the page reloads with its ads. Turn it back on.
39. On a page, tap ☆. **Pass:** "Added to bookmarks", the star turns blue; ⌂ shows its tile. Long-press the tile:
    Rename, then Remove. **Pass:** the tile's name changes, then it's gone.
40. Download through the browser with ad block on (a free GoFile link). **Pass:** the download is still caught.
41. Open a page, follow one link, then press Back twice. **Pass:** the first Back goes to the earlier page, the second
    to the browser's start page (not WinDM's Downloads). On a page, tap ✕. **Pass:** the start page. On the start
    page, ✕ or Back. **Pass:** WinDM's Downloads.
42. Share a Threads post link to WinDM (Threads › Share › WinDM, or copy the link), then Open in the browser.
    **Pass:** the post's web page stays in WinDM's browser; a bar says "Didn't open the Threads app · Open app".
    Tapping Open app opens Threads. With an Instagram reel link, the bar shows after tapping Instagram's "Open
    Instagram" and says "Didn't open the Instagram app". The bar stays until ✕ or the next page.
43. Open a page, go to the start page (Back or ✕), open another page, press Back. **Pass:** the start page, not a
    white page. Open a page, press Home, tap WinDM's icon. **Pass:** the browser with the same
    page, as you left it. Recents shows one WinDM, no separate Browser. With the page open, share a link to WinDM from
    another app, close its window, tap Browser. **Pass:** the page opens again.
44. Open a page in the browser, then leave the browser (✕ twice) 10 times. **Pass:** WinDM's
    screen is drawn every time (never blank). On an Instagram reel, tap Download video, then ✕. **Pass:** the
    browser's start page, not out of the browser.
45. Start a big download, press Home, open several heavy apps (camera, a game, maps) for a few minutes, tap WinDM's
    icon. **Pass:** WinDM's screen shows, the download went on, and the notification never disappeared. (On an emulator
    with root: `kill -9` the `webview` sandboxed process; WinDM's process id must stay the same.)

## 8. Report
For every step: PASS / FAIL / SKIP and one line why; the screenshot names; the logcat findings; the Activity and
Error log text (Export it and attach the file). List anything that looked wrong even if it "passed".
