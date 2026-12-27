//! Video readers for sites other than YouTube (owner, 2026-12-24): Dailymotion, Vimeo, Streamable, Pinterest,
//! Reddit's video server (v.redd.it) and X / Twitter. Like the YouTube reader (`media.rs`), each turns a post's link into the yt-dlp-style JSON the rest
//! of WinDM reads (`formats` with plain MP4 files and HLS streams), so picking a quality, downloading and joining work
//! the same. Every site's answer is read by a pure function, tested on real answers (fetched 2026-12-24).
//!
//! Each reader uses the site's own public player or embed answer, the way its embedded player does; nothing needs a
//! login. Sites that need one (Instagram, Facebook) or block apps (TikTok, Reddit's posts) aren't read here: WinDM's
//! browser catches what their pages play instead. Reddit answers apps only with a bot check (a script a browser must
//! run, device test 2026-12-25), which WinDM doesn't get around; its video server answers.

use serde_json::{json, Value};

/// What WinDM's browser and these readers call themselves: the phone's Chrome.
pub const BROWSER_UA: &str = "Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

/// A site WinDM reads videos from, with what it needs from the link.
#[derive(Debug, Clone, PartialEq)]
pub enum Site {
    Dailymotion(String),
    /// Video id and, for an unlisted video, its hash.
    Vimeo(String, Option<String>),
    Streamable(String),
    /// A pin's id, or a pin.it short link to follow first.
    Pinterest(PinLink),
    /// A video on Reddit's video server (`v.redd.it/<id>`): its HLS list of qualities.
    RedditVideo(String),
    X(String),
}

#[derive(Debug, Clone, PartialEq)]
pub enum PinLink {
    Id(String),
    Short(String),
}

fn host_of(u: &url::Url) -> String {
    u.host_str().unwrap_or("").trim_start_matches("www.").trim_start_matches("m.").to_ascii_lowercase()
}

fn segs(u: &url::Url) -> Vec<String> {
    u.path_segments().map(|s| s.filter(|p| !p.is_empty()).map(String::from).collect()).unwrap_or_default()
}

fn id_ok(s: &str) -> bool {
    !s.is_empty() && s.len() <= 40 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// The site a link is a video post on, when WinDM reads that site.
pub fn site_of(link: &str) -> Option<Site> {
    let u = url::Url::parse(link.trim()).ok()?;
    if !matches!(u.scheme(), "https" | "http") {
        return None;
    }
    let host = host_of(&u);
    let p = segs(&u);
    let first = p.first().map(String::as_str);
    match host.as_str() {
        "dailymotion.com" | "geo.dailymotion.com" => {
            if first == Some("video") {
                let id = p.get(1)?.split('_').next()?.to_string();
                return id_ok(&id).then_some(Site::Dailymotion(id));
            }
            let id = u.query_pairs().find(|(k, _)| k == "video").map(|(_, v)| v.into_owned())?;
            id_ok(&id).then_some(Site::Dailymotion(id))
        }
        "dai.ly" => first.filter(|i| id_ok(i)).map(|i| Site::Dailymotion(i.to_string())),
        "vimeo.com" | "player.vimeo.com" => {
            // vimeo.com/123, vimeo.com/123/abcdef (unlisted), player.vimeo.com/video/123?h=abcdef, vimeo.com/channels/x/123
            let i = p.iter().position(|s| s.chars().all(|c| c.is_ascii_digit()) && s.len() >= 5)?;
            let hash = p.get(i + 1).filter(|h| h.chars().all(|c| c.is_ascii_hexdigit()) && h.len() >= 6).cloned().or_else(|| u.query_pairs().find(|(k, _)| k == "h").map(|(_, v)| v.into_owned()));
            Some(Site::Vimeo(p[i].clone(), hash))
        }
        "streamable.com" => {
            let id = if matches!(first, Some("e" | "o" | "s")) { p.get(1)? } else { p.first()? };
            id_ok(id).then_some(Site::Streamable(id.clone()))
        }
        "pin.it" => first.filter(|i| id_ok(i)).map(|_| Site::Pinterest(PinLink::Short(link.trim().to_string()))),
        h if h.starts_with("pinterest.") || h.contains(".pinterest.") => {
            let i = p.iter().position(|s| s == "pin")?;
            let id: String = p.get(i + 1)?.rsplit("--").next()?.chars().filter(|c| c.is_ascii_digit()).collect();
            (!id.is_empty()).then_some(Site::Pinterest(PinLink::Id(id)))
        }
        // Reddit's posts go through WinDM's browser (their pages need a browser); its video server answers.
        "v.redd.it" => first.filter(|i| id_ok(i)).map(|i| Site::RedditVideo(i.to_string())),
        "x.com" | "twitter.com" | "mobile.twitter.com" | "mobile.x.com" | "fxtwitter.com" | "vxtwitter.com" | "fixupx.com" => {
            let i = p.iter().position(|s| s == "status" || s == "statuses")?;
            let id: String = p.get(i + 1)?.chars().take_while(|c| c.is_ascii_digit()).collect();
            (!id.is_empty()).then_some(Site::X(id))
        }
        _ => None,
    }
}

#[cfg_attr(not(target_os = "android"), allow(dead_code))] // the browser catcher (android.rs)
pub fn is_supported(link: &str) -> bool {
    site_of(link).is_some()
}

// ---------------------------------------------------------------- formats

/// A plain MP4 file (picture and, unless `sound` is false, sound).
fn mp4(id: &str, url: &str, w: Option<u64>, h: Option<u64>, tbr: Option<f64>, sound: bool, ua: &str) -> Value {
    json!({
        "format_id": id,
        "url": url,
        "protocol": "https",
        "ext": "mp4",
        "vcodec": "avc1",
        "acodec": if sound { "mp4a" } else { "none" },
        "width": w,
        "height": h,
        "tbr": tbr,
        "http_headers": { "User-Agent": ua },
    })
}

/// An HLS master playlist as formats: one per quality, and one per separate sound track. A playlist without
/// qualities is one format (the whole video). `master_url` is where the text came from (for relative links).
pub fn hls_formats(text: &str, master_url: &str, ua: &str) -> Vec<Value> {
    let Ok(base) = url::Url::parse(master_url) else { return Vec::new() };
    let headers = json!({ "User-Agent": ua });
    match windm_core::hls::parse(text, &base) {
        Ok(windm_core::hls::Playlist::Master(m)) => {
            let mut out = Vec::new();
            let audio_uris: std::collections::HashSet<&str> = m.audio.iter().filter_map(|r| r.uri.as_deref()).collect();
            // Each quality's width (RESOLUTION=WxH), in the list's order: a vertical video (Pinterest, TikTok) is
            // named by its width, as YouTube names Shorts (media::quality_rung).
            let widths: Vec<Option<u64>> = text
                .lines()
                .filter(|l| l.starts_with("#EXT-X-STREAM-INF:"))
                .map(|l| l.split("RESOLUTION=").nth(1).and_then(|r| r.split(['x', ',']).next()).and_then(|w| w.trim().parse().ok()))
                .collect();
            for (i, v) in m.variants.iter().enumerate() {
                // Sound in its own playlist only when its group has one; else it's in the picture's pieces.
                let separate = v.audio.as_ref().is_some_and(|g| m.audio.iter().any(|r| &r.group == g && r.uri.is_some()));
                out.push(json!({
                    "format_id": format!("hls-{}", v.height.map(|h| format!("{h}p")).unwrap_or_else(|| (v.bandwidth / 1000).to_string())),
                    "url": v.uri,
                    "protocol": "m3u8_native",
                    "ext": "mp4",
                    "vcodec": "avc1",
                    "acodec": if separate { "none" } else { "mp4a" },
                    "width": widths.get(i).copied().flatten(),
                    "height": v.height,
                    "tbr": v.bandwidth as f64 / 1000.0,
                    "http_headers": headers,
                }));
            }
            let mut seen = std::collections::HashSet::new();
            for r in &m.audio {
                let Some(uri) = r.uri.as_deref() else { continue };
                if !audio_uris.contains(uri) || !seen.insert(uri.to_string()) {
                    continue;
                }
                out.push(json!({
                    "format_id": format!("hls-audio-{}", r.group),
                    "url": uri,
                    "protocol": "m3u8_native",
                    "ext": "m4a",
                    "vcodec": "none",
                    "acodec": "mp4a",
                    // A higher group name ("audio-high") first when several.
                    "abr": if r.group.contains("high") { 192.0 } else { 128.0 },
                    "http_headers": headers,
                }));
            }
            out
        }
        Ok(windm_core::hls::Playlist::Media(_)) => vec![json!({ "format_id": "hls", "url": master_url, "protocol": "m3u8_native", "http_headers": headers })],
        Err(_) => Vec::new(),
    }
}

fn doc(id: &str, title: &str, uploader: Option<&str>, duration: Option<f64>, thumbnail: Option<&str>, extractor: &str, formats: Vec<Value>) -> Result<Value, String> {
    if formats.is_empty() {
        return Err("This post has no video WinDM can download.".into());
    }
    let title = title.split_whitespace().collect::<Vec<_>>().join(" ");
    Ok(json!({
        "id": id,
        "title": if title.is_empty() { extractor.to_string() } else { title.chars().take(120).collect::<String>() },
        "uploader": uploader,
        "duration": duration,
        "thumbnail": thumbnail,
        "extractor_key": extractor,
        "formats": formats,
    }))
}

// ---------------------------------------------------------------- site answers (pure)

/// Dailymotion's player metadata (`/player/metadata/video/<id>`): title, uploader, length, poster, HLS playlist.
pub fn read_dailymotion(v: &Value) -> Result<(String, Option<String>, Option<f64>, Option<String>, String), String> {
    if let Some(e) = v["error"].as_object() {
        let why = e.get("title").and_then(Value::as_str).or_else(|| e.get("message").and_then(Value::as_str)).unwrap_or("it can't be played");
        return Err(format!("Dailymotion: {why}"));
    }
    let master = v["qualities"]["auto"].as_array().and_then(|a| a.iter().find_map(|q| q["url"].as_str())).ok_or("Dailymotion gave no stream for this video")?;
    let poster = v["posters"].as_object().and_then(|p| p.iter().max_by_key(|(k, _)| k.parse::<u32>().unwrap_or(0)).and_then(|(_, u)| u.as_str().map(String::from)));
    Ok((v["title"].as_str().unwrap_or("").to_string(), v["owner"]["screenname"].as_str().map(String::from), v["duration"].as_f64(), poster, master.to_string()))
}

/// Vimeo's player config (`player.vimeo.com/video/<id>/config`): title, uploader, length, plain MP4s (older videos)
/// and the HLS playlist of its default CDN.
pub fn read_vimeo(v: &Value) -> Result<(String, Option<String>, Option<f64>, Vec<(String, u64, u64)>, Option<String>), String> {
    if let Some(msg) = v["message"].as_str().or_else(|| v["view"].as_u64().filter(|&n| n != 1).map(|_| "this video is private")) {
        return Err(format!("Vimeo: {msg}"));
    }
    let files = &v["request"]["files"];
    let progressive = files["progressive"]
        .as_array()
        .map(|a| a.iter().filter_map(|p| Some((p["url"].as_str()?.to_string(), p["width"].as_u64().unwrap_or(0), p["height"].as_u64().unwrap_or(0)))).collect())
        .unwrap_or_default();
    let hls = &files["hls"];
    let cdn = hls["default_cdn"].as_str().unwrap_or("");
    let master = hls["cdns"][cdn]["url"].as_str().or_else(|| hls["cdns"].as_object().and_then(|c| c.values().find_map(|x| x["url"].as_str()))).map(String::from);
    let video = &v["video"];
    Ok((video["title"].as_str().unwrap_or("").to_string(), video["owner"]["name"].as_str().map(String::from), video["duration"].as_f64(), progressive, master))
}

/// Streamable's API (`api.streamable.com/videos/<id>`): its MP4 files.
pub fn read_streamable(v: &Value) -> Result<(String, Vec<(String, String, u64, u64)>), String> {
    let files = v["files"].as_object().ok_or("Streamable doesn't have this video (it may still be processing).")?;
    let mut out = Vec::new();
    for (k, f) in files {
        let Some(u) = f["url"].as_str().filter(|u| !u.is_empty()) else { continue };
        let u = if u.starts_with("//") { format!("https:{u}") } else { u.to_string() };
        out.push((k.clone(), u, f["width"].as_u64().unwrap_or(0), f["height"].as_u64().unwrap_or(0)));
    }
    Ok((v["title"].as_str().unwrap_or("").to_string(), out))
}

/// Pinterest's pin (`PinResource`): its videos (`videos.video_list`, or a story pin's video blocks) as
/// (key, url, width, height, seconds), and its title.
pub fn read_pinterest(v: &Value) -> Result<(String, Vec<(String, String, u64, u64, Option<f64>)>), String> {
    let r = &v["resource_response"];
    if r["status"].as_str().is_some_and(|s| s != "success") {
        return Err(format!("Pinterest: {}", r["message"].as_str().unwrap_or("this pin can't be read")));
    }
    let d = &r["data"];
    let mut lists: Vec<&serde_json::Map<String, Value>> = d["videos"]["video_list"].as_object().into_iter().collect();
    for page in d["story_pin_data"]["pages"].as_array().into_iter().flatten() {
        for b in page["blocks"].as_array().into_iter().flatten() {
            if let Some(l) = b["video"]["video_list"].as_object() {
                lists.push(l);
            }
        }
    }
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for l in lists {
        for (k, f) in l {
            let Some(u) = f["url"].as_str() else { continue };
            if !seen.insert(u.to_string()) {
                continue;
            }
            out.push((k.clone(), u.to_string(), f["width"].as_u64().unwrap_or(0), f["height"].as_u64().unwrap_or(0), f["duration"].as_f64().map(|ms| ms / 1000.0)));
        }
    }
    let title = d["title"].as_str().filter(|t| !t.trim().is_empty()).or_else(|| d["grid_title"].as_str()).or_else(|| d["description"].as_str()).unwrap_or("");
    if out.is_empty() {
        return Err("This pin has no video.".into());
    }
    Ok((title.to_string(), out))
}

/// X's embed answer (`cdn.syndication.twimg.com/tweet-result`): the post's text, author and its videos' MP4s as
/// (url, bitrate, width, height). Only the first video of a post with several.
pub fn read_x_syndication(v: &Value) -> Result<(String, Option<String>, Vec<(String, u64)>), String> {
    let media = v["mediaDetails"].as_array().into_iter().flatten().chain(v["quoted_tweet"]["mediaDetails"].as_array().into_iter().flatten()).find(|m| m["type"] == "video" || m["type"] == "animated_gif");
    let m = media.ok_or("This post has no video.")?;
    let mp4s: Vec<(String, u64)> = m["video_info"]["variants"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|x| x["content_type"] == "video/mp4")
        .filter_map(|x| Some((x["url"].as_str()?.to_string(), x["bitrate"].as_u64().unwrap_or(0))))
        .collect();
    Ok((v["text"].as_str().unwrap_or("").to_string(), v["user"]["screen_name"].as_str().map(String::from), mp4s))
}

/// FixTweet's answer (`api.fxtwitter.com/status/<id>`), used when X's own embed answer isn't given: text, author,
/// the first video's MP4s as (url, bitrate, width, height) and its thumbnail.
pub fn read_x_fx(v: &Value) -> Result<(String, Option<String>, Vec<(String, u64, u64, u64)>, Option<String>), String> {
    if v["code"].as_u64().is_some_and(|c| c != 200) {
        return Err(format!("X: {}", v["message"].as_str().unwrap_or("this post can't be read")));
    }
    let t = &v["tweet"];
    let video = t["media"]["videos"].as_array().and_then(|a| a.first()).ok_or("This post has no video.")?;
    let mut mp4s: Vec<(String, u64, u64, u64)> = video["formats"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|f| f["container"] == "mp4")
        .filter_map(|f| Some((f["url"].as_str()?.to_string(), f["bitrate"].as_u64().unwrap_or(0), f["width"].as_u64().unwrap_or(0), f["height"].as_u64().unwrap_or(0))))
        .collect();
    if mp4s.is_empty() {
        if let Some(u) = video["url"].as_str().filter(|u| u.contains(".mp4")) {
            mp4s.push((u.to_string(), 0, video["width"].as_u64().unwrap_or(0), video["height"].as_u64().unwrap_or(0)));
        }
    }
    Ok((t["text"].as_str().unwrap_or("").to_string(), t["author"]["screen_name"].as_str().map(String::from), mp4s, video["thumbnail_url"].as_str().map(String::from)))
}

/// X's embed token for a post id: `((id / 1e15) * π).toString(36)` without zeros and the point, as X's own embed
/// script computes it (yt-dlp does the same).
pub fn x_token(id: &str) -> String {
    js_radix36(id.parse::<f64>().unwrap_or(0.0) / 1e15 * std::f64::consts::PI).chars().filter(|c| *c != '0' && *c != '.').collect()
}

/// JavaScript's `Number.prototype.toString(36)` for a positive number, digit for digit: V8's DoubleToRadixCString,
/// which writes fraction digits until the number's own precision is used up (so tiny numbers get long tails).
fn js_radix36(value: f64) -> String {
    const DIGITS: &[u8; 36] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let radix = 36.0;
    let mut integer = value.floor();
    let mut fraction = value - integer;
    // Half the distance to the next number after `value`, but at least the smallest number there is.
    let next = f64::from_bits(value.to_bits() + 1);
    let mut delta = (0.5 * (next - value)).max(f64::from_bits(1));
    let mut frac_digits: Vec<u8> = Vec::new();
    if fraction >= delta {
        loop {
            fraction *= radix;
            delta *= radix;
            let digit = fraction.floor();
            frac_digits.push(digit as u8);
            fraction -= digit;
            if fraction > 0.5 || (fraction == 0.5 && (digit as u64) & 1 == 1) {
                if fraction + delta > 1.0 {
                    // Round up, carrying into earlier digits (and the integer part).
                    loop {
                        match frac_digits.pop() {
                            None => {
                                integer += 1.0;
                                break;
                            }
                            Some(d) if (d as u32) + 1 < 36 => {
                                frac_digits.push(d + 1);
                                break;
                            }
                            Some(_) => {}
                        }
                    }
                    break;
                }
            }
            if fraction < delta {
                break;
            }
        }
    }
    let mut int_digits = Vec::new();
    let mut n = integer as u64;
    loop {
        int_digits.push(DIGITS[(n % 36) as usize]);
        n /= 36;
        if n == 0 {
            break;
        }
    }
    int_digits.reverse();
    let mut out = String::from_utf8(int_digits).unwrap_or_default();
    if !frac_digits.is_empty() {
        out.push('.');
        out.extend(frac_digits.iter().map(|&d| DIGITS[d as usize] as char));
    }
    out
}

// ---------------------------------------------------------------- fetching

async fn get(client: &reqwest::Client, url: &str, headers: &[(&str, &str)]) -> Result<reqwest::Response, String> {
    let mut req = client.get(url).timeout(std::time::Duration::from_secs(20)).header(reqwest::header::USER_AGENT, BROWSER_UA);
    for (k, v) in headers {
        req = req.header(*k, *v);
    }
    req.send().await.map_err(|e| format!("Couldn't reach the site: {e}"))
}

async fn get_json(client: &reqwest::Client, url: &str, headers: &[(&str, &str)]) -> Result<Value, String> {
    let resp = get(client, url, headers).await?;
    let status = resp.status();
    let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
    serde_json::from_slice(&bytes).map_err(|_| if status.is_success() { "The site gave an answer WinDM doesn't understand.".to_string() } else { format!("The site answered {}", status.as_u16()) })
}

async fn hls_of(client: &reqwest::Client, master: &str) -> Vec<Value> {
    match get(client, master, &[]).await {
        Ok(r) if r.status().is_success() => match r.text().await {
            Ok(t) => hls_formats(&t, master, BROWSER_UA),
            Err(_) => Vec::new(),
        },
        _ => Vec::new(),
    }
}

/// Where a short link leads (pin.it).
async fn follow(client: &reqwest::Client, link: &str) -> Result<String, String> {
    let r = get(client, link, &[]).await?;
    Ok(r.url().to_string())
}

/// The yt-dlp-style JSON for a post on a site WinDM reads; None for any other link.
pub async fn video_doc(link: &str) -> Option<Result<Value, String>> {
    let site = site_of(link)?;
    let client = crate::engine::client();
    Some(read(&client, site).await)
}

async fn read(client: &reqwest::Client, site: Site) -> Result<Value, String> {
    match site {
        Site::Dailymotion(id) => {
            let v = get_json(client, &format!("https://www.dailymotion.com/player/metadata/video/{id}"), &[]).await?;
            let (title, owner, dur, poster, master) = read_dailymotion(&v)?;
            doc(&id, &title, owner.as_deref(), dur, poster.as_deref(), "Dailymotion", hls_of(client, &master).await)
        }
        Site::Vimeo(id, hash) => {
            let url = match &hash {
                Some(h) => format!("https://player.vimeo.com/video/{id}/config?h={h}"),
                None => format!("https://player.vimeo.com/video/{id}/config"),
            };
            let v = get_json(client, &url, &[("Referer", "https://vimeo.com/")]).await?;
            let (title, owner, dur, progressive, master) = read_vimeo(&v)?;
            let mut formats: Vec<Value> = progressive.iter().map(|(u, w, h)| mp4(&format!("mp4-{h}p"), u, Some(*w), Some(*h), None, true, BROWSER_UA)).collect();
            if let Some(m) = master {
                formats.extend(hls_of(client, &m).await);
            }
            doc(&id, &title, owner.as_deref(), dur, None, "Vimeo", formats)
        }
        Site::Streamable(id) => {
            let v = get_json(client, &format!("https://api.streamable.com/videos/{id}"), &[]).await?;
            let (title, files) = read_streamable(&v)?;
            let formats = files.iter().map(|(k, u, w, h)| mp4(k, u, Some(*w).filter(|w| *w > 0), Some(*h), None, true, BROWSER_UA)).collect();
            doc(&id, &title, None, v["duration"].as_f64(), v["thumbnail_url"].as_str().map(|t| if t.starts_with("//") { format!("https:{t}") } else { t.to_string() }).as_deref(), "Streamable", formats)
        }
        Site::Pinterest(pin) => {
            let id = match pin {
                PinLink::Id(id) => id,
                PinLink::Short(s) => match site_of(&follow(client, &s).await?) {
                    Some(Site::Pinterest(PinLink::Id(id))) => id,
                    _ => return Err("That Pinterest link doesn't lead to a pin.".into()),
                },
            };
            let data = json!({ "options": { "field_set_key": "unauth_react_main_pin", "id": id } }).to_string();
            let url = format!("https://www.pinterest.com/resource/PinResource/get/?data={}", urlencoding(&data));
            let v = get_json(client, &url, &[("X-Pinterest-PWS-Handler", "www/[username].js")]).await?;
            let (title, videos) = read_pinterest(&v)?;
            let mut formats = Vec::new();
            let mut dur = None;
            for (k, u, w, h, d) in videos {
                dur = dur.or(d);
                if k.contains("HLS") || u.contains(".m3u8") {
                    formats.extend(hls_of(client, &u).await);
                } else {
                    formats.push(mp4(&k, &u, Some(w), Some(h), None, true, BROWSER_UA));
                }
            }
            doc(&id, &title, None, dur, None, "Pinterest", formats)
        }
        Site::RedditVideo(id) => {
            let formats = hls_of(client, &format!("https://v.redd.it/{id}/HLSPlaylist.m3u8")).await;
            if formats.is_empty() {
                return Err("Reddit's video server doesn't have this video. Open the post in WinDM's browser, play it, then tap Download video.".into());
            }
            doc(&id, "Reddit video", None, None, None, "Reddit", formats)
        }
        Site::X(id) => {
            // X's own embed answer first; FixTweet (open-source, api.fxtwitter.com) when X doesn't give it.
            let syn = format!("https://cdn.syndication.twimg.com/tweet-result?id={id}&token={}", x_token(&id));
            if let Ok(v) = get_json(client, &syn, &[("User-Agent", "Googlebot")]).await {
                if let Ok((text, user, mp4s)) = read_x_syndication(&v) {
                    if !mp4s.is_empty() {
                        let formats = mp4s.iter().map(|(u, br)| mp4(&format!("mp4-{}k", br / 1000), u, None, Some(height_in(u).unwrap_or(0)), Some(*br as f64 / 1000.0), true, BROWSER_UA)).collect();
                        return doc(&id, &text, user.as_deref(), None, None, "X", formats);
                    }
                }
            }
            let v = get_json(client, &format!("https://api.fxtwitter.com/status/{id}"), &[]).await?;
            let (text, user, mp4s, thumb) = read_x_fx(&v)?;
            let formats = mp4s.iter().map(|(u, br, w, h)| mp4(&format!("mp4-{}k", br / 1000), u, Some(*w).filter(|w| *w > 0), Some(Some(*h).filter(|h| *h > 0).or_else(|| height_in(u)).unwrap_or(0)), Some(*br as f64 / 1000.0), true, BROWSER_UA)).collect();
            doc(&id, &text, user.as_deref(), None, thumb.as_deref(), "X", formats)
        }
    }
}

// ---------------------------------------------------------------- videos caught in WinDM's browser

/// What the first bytes of an MP4 file hold: picture and / or sound tracks (`hdlr` boxes: "vide", "soun"), and the
/// picture's height (the largest `tkhd` box's). Instagram and Facebook play picture and sound as separate files.
pub fn mp4_tracks(head: &[u8]) -> (bool, bool, Option<u64>) {
    let (mut video, mut audio, mut height) = (false, false, None);
    let mut i = 4;
    while i + 4 <= head.len() {
        match &head[i..i + 4] {
            b"hdlr" if i + 16 <= head.len() => match &head[i + 12..i + 16] {
                b"vide" => video = true,
                b"soun" => audio = true,
                _ => {}
            },
            b"tkhd" => {
                let size = u32::from_be_bytes([head[i - 4], head[i - 3], head[i - 2], head[i - 1]]) as usize;
                let end = i - 4 + size;
                if size >= 84 && end <= head.len() {
                    let h = u32::from_be_bytes([head[end - 4], head[end - 3], head[end - 2], head[end - 1]]) >> 16;
                    if h > 0 {
                        height = Some(height.map_or(h as u64, |o: u64| o.max(h as u64)));
                    }
                }
            }
            _ => {}
        }
        i += 1;
    }
    (video, audio, height)
}

#[cfg_attr(not(target_os = "android"), allow(dead_code))]
fn ext_of(link: &str) -> &'static str {
    let path = url::Url::parse(link).map(|u| u.path().to_ascii_lowercase()).unwrap_or_default();
    if path.ends_with(".webm") {
        "webm"
    } else if path.ends_with(".m4a") {
        "m4a"
    } else {
        "mp4"
    }
}

/// The yt-dlp-style JSON for a video a page played in WinDM's browser, from the stream requests it made (newest
/// first): an HLS list of qualities first, else a DASH playlist, else an HLS stream with one quality, else MP4 / WebM
/// files (the newest with picture and sound, or the newest picture-only and sound-only pair). Each format keeps the
/// page as Referer, the browser's name and the cookies, so the download asks like the page did.
#[cfg_attr(not(target_os = "android"), allow(dead_code))] // the browser catcher (android.rs)
pub async fn caught_doc(page: &str, title: Option<&str>, user_agent: Option<&str>, items: &[(String, Option<String>)]) -> Result<Value, String> {
    let ua = user_agent.unwrap_or(BROWSER_UA);
    let headers = json!({ "User-Agent": ua, "Referer": page });
    let with_session = |mut f: Value, cookie: &Option<String>| {
        f["http_headers"] = headers.clone();
        if let Some(c) = cookie {
            f["cookies"] = json!(c);
        }
        f
    };
    let fetch_client = |u: &str, cookie: &Option<String>| crate::engine::client_for_format(&with_session(json!({ "url": u }), cookie));
    let path = |u: &str| url::Url::parse(u).map(|x| x.path().to_ascii_lowercase()).unwrap_or_default();
    let title = title.unwrap_or("");
    let id = format!("{:x}", { use std::hash::{Hash, Hasher}; let mut h = std::collections::hash_map::DefaultHasher::new(); page.hash(&mut h); h.finish() });
    let done = |formats: Vec<Value>| doc(&id, title, None, None, None, "Browser", formats);

    // Playlists: a list of qualities wins at once; a single-quality HLS stream is kept as a fallback.
    let mut single: Option<Value> = None;
    for (u, cookie) in items.iter().filter(|(u, _)| path(u).ends_with(".m3u8")) {
        let client = fetch_client(u, cookie);
        let Ok(text) = (async { client.get(u).timeout(std::time::Duration::from_secs(20)).send().await?.error_for_status()?.text().await }).await else { continue };
        let formats = hls_formats(&text, u, ua);
        if formats.len() > 1 || formats.first().is_some_and(|f| f["height"].is_u64()) {
            return done(formats.into_iter().map(|f| with_session(f, cookie)).collect());
        }
        if single.is_none() && !formats.is_empty() {
            single = Some(with_session(json!({ "format_id": "hls", "url": u, "protocol": "m3u8_native" }), cookie));
        }
    }
    for (u, cookie) in items.iter().filter(|(u, _)| path(u).ends_with(".mpd")) {
        let client = fetch_client(u, cookie);
        let Ok(text) = (async { client.get(u).timeout(std::time::Duration::from_secs(20)).send().await?.error_for_status()?.text().await }).await else { continue };
        let Ok(m) = windm_core::dash::parse(&text, u) else { continue };
        let formats: Vec<Value> = m
            .reps()
            .filter(|r| !r.protected)
            .map(|r| {
                let audio = r.kind == windm_core::dash::TrackKind::Audio;
                with_session(
                    json!({
                        "format_id": r.id,
                        "protocol": "http_dash_segments",
                        "manifest_url": u,
                        "ext": if audio { "m4a" } else { "mp4" },
                        "vcodec": if audio { "none".to_string() } else { r.codecs.clone().unwrap_or_else(|| "avc1".into()) },
                        "acodec": if audio { r.codecs.clone().unwrap_or_else(|| "mp4a".into()) } else { "none".to_string() },
                        "height": if audio { None } else { Some(r.height.unwrap_or(0)) },
                        "tbr": r.bandwidth as f64 / 1000.0,
                        "abr": if audio { Some(r.bandwidth as f64 / 1000.0) } else { None },
                    }),
                    cookie,
                )
            })
            .collect();
        if formats.iter().any(|f| f["acodec"] == "none") {
            return done(formats);
        }
    }
    if let Some(f) = single {
        return done(vec![f]);
    }

    // Files: the first bytes say what each holds. Up to 16 of the newest (a reel page asks for several picture
    // qualities before its sound; device test 2026-12-27: with 8, a reel's sound wasn't among them).
    let mut found: Vec<CaughtFile> = Vec::new();
    for (u, cookie) in items.iter().filter(|(u, _)| !path(u).ends_with(".m3u8") && !path(u).ends_with(".mpd")).take(16) {
        let ext = ext_of(u);
        // Asked as the page did; once more without the page as Referer when refused (some video servers want none,
        // or only the site's own address: X's refuses another site's).
        let mut referer = true;
        let head = async {
            let mut r = fetch_client(u, cookie).get(u).header(reqwest::header::RANGE, "bytes=0-262143").timeout(std::time::Duration::from_secs(20)).send().await.ok()?;
            if !r.status().is_success() {
                let mut f = with_session(json!({ "url": u }), cookie);
                f["http_headers"].as_object_mut()?.remove("Referer");
                r = crate::engine::client_for_format(&f).get(u).header(reqwest::header::RANGE, "bytes=0-262143").timeout(std::time::Duration::from_secs(20)).send().await.ok()?;
                if !r.status().is_success() {
                    return None;
                }
                referer = false;
            }
            let total = r.headers().get(reqwest::header::CONTENT_RANGE).and_then(|v| v.to_str().ok()).and_then(|v| v.rsplit('/').next()).and_then(|n| n.parse::<u64>().ok()).or(r.content_length());
            let mut body = Vec::new();
            let mut stream = r;
            while let Ok(Some(chunk)) = stream.chunk().await {
                body.extend_from_slice(&chunk);
                if body.len() >= 262_144 {
                    break;
                }
            }
            Some((body, total))
        }
        .await;
        let Some((head, total)) = head else { continue };
        // WebM isn't looked into: a page plays it as one file with picture and sound.
        let (v, a, h) = if ext == "webm" { (true, true, None) } else { mp4_tracks(&head) };
        let mut f = with_session(mp4("file", u, None, Some(h.unwrap_or(0)), None, a, ua), cookie);
        if !referer {
            if let Some(hs) = f["http_headers"].as_object_mut() {
                hs.remove("Referer");
            }
        }
        f["ext"] = json!(ext);
        f["filesize"] = json!(total);
        let muxed = v && a;
        found.push(CaughtFile { format: f, video: v, audio: a, asset: asset_of(u) });
        if muxed && found.iter().all(|c| !c.video || c.audio) {
            break; // the newest file with picture and sound: nothing better further back
        }
    }
    choose_files(found).map(|formats| done(formats))?
}

/// A file a page played, after a look at its first bytes.
pub struct CaughtFile {
    pub format: Value,
    pub video: bool,
    pub audio: bool,
    /// The video it belongs to, when its link says (Instagram's and Facebook's `efg`).
    pub asset: Option<String>,
}

/// The files to download, from what a page played (newest first): the newest file with picture and sound when it
/// comes before any picture-only one; else the newest picture-only file with a sound file of the same video (when
/// the links say which), else the newest sound file; a picture-only file with no sound file found is taken alone
/// (a reel without sound, or one whose sound wasn't caught), so it downloads instead of failing.
pub fn choose_files(found: Vec<CaughtFile>) -> Result<Vec<Value>, String> {
    let first_video = found.iter().position(|c| c.video);
    let first_muxed = found.iter().position(|c| c.video && c.audio);
    if let (Some(m), Some(v)) = (first_muxed, first_video) {
        if m <= v {
            return Ok(vec![found.into_iter().nth(m).map(|c| c.format).unwrap_or_default()]);
        }
    }
    let Some(vi) = first_video else {
        return Err("WinDM couldn't find a video it can download on this page. Play the video, then tap Download video again.".into());
    };
    let asset = found[vi].asset.clone();
    let ai = found
        .iter()
        .position(|c| c.audio && !c.video && asset.is_some() && c.asset == asset)
        .or_else(|| found.iter().position(|c| c.audio && !c.video && (asset.is_none() || c.asset.is_none())));
    let mut video = found[vi].format.clone();
    match ai {
        Some(ai) => {
            let mut audio = found[ai].format.clone();
            audio["vcodec"] = json!("none");
            audio["format_id"] = json!("file-audio");
            Ok(vec![video, audio])
        }
        None => {
            // One file, as it is (the quality picker takes a file with sound as a whole video).
            video["acodec"] = json!("unknown");
            Ok(vec![video])
        }
    }
}

/// The video a media link belongs to, from its `efg` parameter (base64 JSON on Instagram's and Facebook's video
/// servers: `xpv_asset_id`); None when the link doesn't say.
pub fn asset_of(link: &str) -> Option<String> {
    use base64::Engine as _;
    let u = url::Url::parse(link).ok()?;
    let efg = u.query_pairs().find(|(k, _)| k == "efg")?.1.into_owned();
    let raw = efg.trim_end_matches('=');
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(raw).or_else(|_| base64::engine::general_purpose::STANDARD_NO_PAD.decode(raw)).ok()?;
    let v: Value = serde_json::from_slice(&bytes).ok()?;
    ["xpv_asset_id", "asset_id"].iter().find_map(|k| match &v[*k] {
        Value::Number(n) => Some(n.to_string()),
        Value::String(s) if !s.is_empty() => Some(s.clone()),
        _ => None,
    })
}

/// An X video link's size ("/vid/avc1/1280x720/…"): its height.
fn height_in(url: &str) -> Option<u64> {
    url.split('/').find_map(|s| s.split_once('x').and_then(|(w, h)| (w.parse::<u64>().is_ok()).then(|| h.parse::<u64>().ok()).flatten()))
}

fn urlencoding(s: &str) -> String {
    url::form_urlencoded::byte_serialize(s.as_bytes()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The real sites, once by hand (`cargo test -p windm --lib live_sites -- --ignored --nocapture`): the network.
    #[tokio::test]
    #[ignore]
    async fn live_sites() {
        for link in [
            "https://www.dailymotion.com/video/x5kesuj",
            "https://vimeo.com/76979871",
            "https://streamable.com/dnd1",
            "https://www.pinterest.com/pin/1084663891475263837/",
            "https://x.com/elonmusk/status/1585341984679469056",
            "https://v.redd.it/a2mdj5d57qyc1",
        ] {
            match crate::media::analyze_video(link, None).await {
                Ok(i) => println!("WIN {link}\n    {} · {:?} · {:?}", i.title, i.qualities.iter().map(|q| format!("{}={}{}", q.id, q.label, q.size.map(|s| format!(" ({}MB)", s / 1_000_000)).unwrap_or_default())).collect::<Vec<_>>(), i.audios.len()),
                Err(e) => println!("WIN-ERR {link}: {e}"),
            }
            match video_doc(link).await.unwrap() {
                Ok(d) => {
                    let f = d["formats"].as_array().unwrap();
                    let pick = crate::media::pick_streams(f, "best").map(|(v, a)| (v["format_id"].clone(), v["height"].clone(), a.map(|a| a["format_id"].clone())));
                    println!("OK  {link}\n    {:?} by {:?}, {} formats, best {:?}", d["title"].as_str().unwrap_or(""), d["uploader"], f.len(), pick);
                }
                Err(e) => println!("ERR {link}\n    {e}"),
            }
        }
    }

    /// Streams as the browser would catch them (`cargo test -p windm --lib live_caught -- --ignored --nocapture`).
    #[tokio::test]
    #[ignore]
    async fn live_caught() {
        let vimeo = read(&crate::engine::client(), Site::Vimeo("76979871".into(), None)).await.unwrap();
        let master = vimeo["formats"][0]["url"].as_str().unwrap().to_string(); // a quality's playlist (no list)
        let x = read(&crate::engine::client(), Site::X("1585341984679469056".into())).await.unwrap();
        let x_mp4 = x["formats"].as_array().unwrap().last().unwrap()["url"].as_str().unwrap().to_string();
        let cases: Vec<(&str, Vec<String>)> = vec![
            ("one HLS quality + newer file", vec![x_mp4.clone(), master.clone()]),
            ("DASH", vec!["https://dash.akamaized.net/akamai/bbb_30fps/bbb_30fps.mpd".into()]),
            ("muxed MP4", vec![x_mp4.clone()]),
            ("Reddit page", vec!["https://v.redd.it/a2mdj5d57qyc1/HLSPlaylist.m3u8?a=1&v=1&f=sd".into()]),
            ("nothing usable", vec!["https://example.com/a.mp4".into()]),
        ];
        for (name, links) in cases {
            let items: Vec<(String, Option<String>)> = links.into_iter().map(|l| (l, Some("a=1".into()))).collect();
            match caught_doc("https://example.com/page", Some("A page"), None, &items).await {
                Ok(d) => {
                    let f = d["formats"].as_array().unwrap();
                    let pick = crate::media::pick_streams(f, "best").map(|(v, a)| (v["format_id"].clone(), v["height"].clone(), v["filesize"].clone(), a.map(|a| a["format_id"].clone())));
                    println!("OK  {name}: {} formats, best {:?}", f.len(), pick);
                }
                Err(e) => println!("ERR {name}: {e}"),
            }
        }
    }

    #[test]
    fn caught_files_pair_picture_and_sound_of_the_same_video() {
        use base64::Engine as _;
        let efg = |asset: u64| base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(format!("{{\"vencode_tag\":\"x\",\"xpv_asset_id\":{asset}}}"));
        let link = |name: &str, asset: u64| format!("https://scontent.cdninstagram.com/o1/v/{name}.mp4?efg={}&_nc_ht=x", efg(asset));
        assert_eq!(asset_of(&link("a", 42)).as_deref(), Some("42"));
        assert_eq!(asset_of("https://example.com/a.mp4"), None);
        let file = |url: String, v: bool, a: bool| CaughtFile { asset: asset_of(&url), format: json!({ "url": url, "acodec": if a { "mp4a" } else { "none" } }), video: v, audio: a };
        // Newest first: this reel's picture, the next reel's sound (preloaded), this reel's sound.
        let got = choose_files(vec![file(link("v1", 1), true, false), file(link("s2", 2), false, true), file(link("s1", 1), false, true)]).unwrap();
        assert_eq!(got.len(), 2);
        assert!(got[1]["url"].as_str().unwrap().contains("/s1.mp4"));
        assert_eq!(got[1]["vcodec"], "none");
        // Links that don't say: the newest sound.
        let plain = |n: &str, v: bool, a: bool| file(format!("https://cdn.example.com/{n}.mp4"), v, a);
        let got = choose_files(vec![plain("v", true, false), plain("s", false, true)]).unwrap();
        assert!(got[1]["url"].as_str().unwrap().ends_with("/s.mp4"));
        // No sound caught: the picture alone, as one file the picker takes.
        let got = choose_files(vec![plain("v", true, false)]).unwrap();
        assert_eq!(got.len(), 1);
        assert!(crate::media::pick_streams(&[json!({ "url": "https://cdn.example.com/v.mp4", "protocol": "https", "ext": "mp4", "vcodec": "avc1", "acodec": got[0]["acodec"], "height": 0 })], "best").is_some());
        // A file with both, newer than any picture-only one, wins.
        let got = choose_files(vec![plain("m", true, true), plain("v", true, false)]).unwrap();
        assert!(got[0]["url"].as_str().unwrap().ends_with("/m.mp4"));
        assert!(choose_files(vec![plain("s", false, true)]).is_err());
    }

    #[test]
    fn mp4_heads_say_which_tracks_they_hold() {
        // A minimal init segment: moov > trak > tkhd (1280x720) + mdia > hdlr "vide".
        fn bx(name: &[u8], body: &[u8]) -> Vec<u8> {
            let mut v = ((body.len() + 8) as u32).to_be_bytes().to_vec();
            v.extend_from_slice(name);
            v.extend_from_slice(body);
            v
        }
        let mut tkhd = vec![0u8; 84 - 8];
        let n = tkhd.len();
        tkhd[n - 8..n - 4].copy_from_slice(&(1280u32 << 16).to_be_bytes());
        tkhd[n - 4..].copy_from_slice(&(720u32 << 16).to_be_bytes());
        let hdlr = |kind: &[u8]| {
            let mut b = vec![0u8; 8];
            b.extend_from_slice(kind);
            b.extend_from_slice(&[0u8; 12]);
            bx(b"hdlr", &b)
        };
        let video = bx(b"moov", &bx(b"trak", &[bx(b"tkhd", &tkhd), bx(b"mdia", &hdlr(b"vide"))].concat()));
        assert_eq!(mp4_tracks(&video), (true, false, Some(720)));
        let sound = bx(b"moov", &bx(b"trak", &bx(b"mdia", &hdlr(b"soun"))));
        assert_eq!(mp4_tracks(&sound), (false, true, None));
        let both = [bx(b"ftyp", b"isom"), video.clone(), sound.clone()].concat();
        assert_eq!(mp4_tracks(&both), (true, true, Some(720)));
        assert_eq!(mp4_tracks(b"<html>not a video</html>"), (false, false, None));
    }

    #[test]
    fn links_are_matched_to_their_site() {
        assert_eq!(site_of("https://www.dailymotion.com/video/x5kesuj"), Some(Site::Dailymotion("x5kesuj".into())));
        assert_eq!(site_of("https://dai.ly/x5kesuj"), Some(Site::Dailymotion("x5kesuj".into())));
        assert_eq!(site_of("https://vimeo.com/76979871"), Some(Site::Vimeo("76979871".into(), None)));
        assert_eq!(site_of("https://vimeo.com/76979871/1a2b3c4d5e"), Some(Site::Vimeo("76979871".into(), Some("1a2b3c4d5e".into()))));
        assert_eq!(site_of("https://player.vimeo.com/video/76979871?h=abcdef12"), Some(Site::Vimeo("76979871".into(), Some("abcdef12".into()))));
        assert_eq!(site_of("https://streamable.com/dnd1"), Some(Site::Streamable("dnd1".into())));
        assert_eq!(site_of("https://www.pinterest.com/pin/664281013778109217/"), Some(Site::Pinterest(PinLink::Id("664281013778109217".into()))));
        assert_eq!(site_of("https://pin.it/3Xyz12"), Some(Site::Pinterest(PinLink::Short("https://pin.it/3Xyz12".into()))));
        assert_eq!(site_of("https://v.redd.it/abc123"), Some(Site::RedditVideo("abc123".into())));
        // Posts and share links go through the browser (Reddit's bot check).
        assert_eq!(site_of("https://www.reddit.com/r/videos/comments/abc123/funny/"), None);
        assert_eq!(site_of("https://www.reddit.com/r/videos/s/Xy12Ab"), None);
        assert_eq!(site_of("https://x.com/user/status/1585341984679469056?s=20"), Some(Site::X("1585341984679469056".into())));
        assert_eq!(site_of("https://twitter.com/user/status/20"), Some(Site::X("20".into())));
        assert_eq!(site_of("https://www.reddit.com/r/videos/"), None);
        assert_eq!(site_of("https://example.com/video/1"), None);
        assert_eq!(site_of("javascript:alert(1)"), None);
    }

    #[test]
    fn x_tokens_match_x_embed_script() {
        // From X's own formula run in a browser (node): 20 → 6dq1a2xwd93, 1585341984679469056 → 3uchycv2wqc.
        assert_eq!(x_token("20"), "6dq1a2xwd93");
        assert_eq!(x_token("1585341984679469056"), "3uchycv2wqc");
    }

    #[test]
    fn hls_master_becomes_qualities_and_separate_sound() {
        let master = "#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"audio-high\",NAME=\"English\",DEFAULT=YES,URI=\"a/high.m3u8\"\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"audio-low\",NAME=\"English\",DEFAULT=YES,URI=\"a/low.m3u8\"\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720,AUDIO=\"audio-high\"\nv/720.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=500000,RESOLUTION=640x360,AUDIO=\"audio-low\"\nv/360.m3u8\n";
        let f = hls_formats(master, "https://cdn.example.com/x/master.m3u8", "UA");
        assert_eq!(f.len(), 4);
        assert_eq!(f[0]["url"], "https://cdn.example.com/x/v/720.m3u8");
        assert_eq!(f[0]["height"], 720);
        assert_eq!(f[0]["width"], 1280);
        assert_eq!(f[0]["acodec"], "none");
        assert_eq!(f[2]["vcodec"], "none");
        assert_eq!(f[2]["url"], "https://cdn.example.com/x/a/high.m3u8");
        // Picked like any video: 720p picture with the higher sound.
        let (v, a) = crate::media::pick_streams(&f, "best").unwrap();
        assert_eq!(v["height"], 720);
        assert_eq!(a.unwrap()["format_id"], "hls-audio-audio-high");
        // Muxed sound (Dailymotion): one quality is the whole video.
        let muxed = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=460560,CODECS=\"mp4a.40.2,avc1.42001e\",RESOLUTION=512x288,NAME=\"380\"\nhttps://vod3.cf.dmcdn.net/video/336613771_mp4_h264_aac.m3u8\n";
        let f = hls_formats(muxed, "https://www.dailymotion.com/cdn/manifest/video/x5kesuj.m3u8", "UA");
        assert_eq!(f.len(), 1);
        assert_eq!(f[0]["acodec"], "mp4a");
        let (v, a) = crate::media::pick_streams(&f, "best").unwrap();
        assert_eq!(v["height"], 288);
        assert!(a.is_none());
    }

    #[test]
    fn dailymotion_answers_are_read() {
        let v = json!({"title": "Office Christmas Party Review", "duration": 187, "owner": {"screenname": "Deadline"}, "posters": {"120": "https://s2.dmcdn.net/x120", "1080": "https://s2.dmcdn.net/x1080"}, "qualities": {"auto": [{"type": "application/x-mpegURL", "url": "https://www.dailymotion.com/cdn/manifest/video/x5kesuj.m3u8?sec=abc"}]}});
        let (title, owner, dur, poster, master) = read_dailymotion(&v).unwrap();
        assert_eq!(title, "Office Christmas Party Review");
        assert_eq!(owner.as_deref(), Some("Deadline"));
        assert_eq!(dur, Some(187.0));
        assert_eq!(poster.as_deref(), Some("https://s2.dmcdn.net/x1080"));
        assert!(master.contains(".m3u8"));
        assert!(read_dailymotion(&json!({"error": {"title": "This video is private"}})).unwrap_err().contains("private"));
    }

    #[test]
    fn vimeo_streamable_and_pinterest_answers_are_read() {
        let vm = json!({"request": {"files": {"progressive": [], "hls": {"default_cdn": "akfire", "cdns": {"akfire": {"url": "https://vod.vimeocdn.com/master.m3u8"}, "fastly": {"url": "https://f.vimeocdn.com/master.m3u8"}}}}}, "video": {"title": "The New Vimeo Player", "duration": 62, "owner": {"name": "Vimeo"}}});
        let (title, owner, dur, prog, master) = read_vimeo(&vm).unwrap();
        assert_eq!((title.as_str(), owner.as_deref(), dur), ("The New Vimeo Player", Some("Vimeo"), Some(62.0)));
        assert!(prog.is_empty());
        assert_eq!(master.as_deref(), Some("https://vod.vimeocdn.com/master.m3u8"));
        assert!(read_vimeo(&json!({"message": "Sorry, this video does not exist."})).is_err());

        let st = json!({"title": "", "files": {"mp4": {"url": "https://cdn-cf-west.streamable.com/video/mp4/dnd1.mp4?token=x", "width": 1280, "height": 720}, "mp4-mobile": {"url": "//cdn.streamable.com/m.mp4", "width": 640, "height": 360}, "original": {"url": "", "width": 1280, "height": 720}}});
        let (_, files) = read_streamable(&st).unwrap();
        assert_eq!(files.len(), 2);
        assert!(files.iter().any(|f| f.1 == "https://cdn.streamable.com/m.mp4"));

        let pin = json!({"resource_response": {"status": "success", "data": {"title": "Gadget", "videos": null, "story_pin_data": {"pages": [{"blocks": [{"type": "story_pin_video_block", "video": {"video_list": {
            "V_EXP7": {"url": "https://v1.pinimg.com/videos/mc/720p/c8/a.mp4", "width": 640, "height": 1138, "duration": 14900},
            "V_HLSV3_MOBILE": {"url": "https://v1.pinimg.com/videos/mc/hls/c8/a.m3u8", "width": 640, "height": 1138, "duration": 14900}}}}, {"type": "story_pin_paragraph_block"}]}]}}}});
        let (title, videos) = read_pinterest(&pin).unwrap();
        assert_eq!(title, "Gadget");
        assert_eq!(videos.len(), 2);
        assert_eq!(videos.iter().find(|v| v.0 == "V_EXP7").unwrap().4, Some(14.9));
        assert!(read_pinterest(&json!({"resource_response": {"status": "success", "data": {"title": "x"}}})).is_err());
    }

    #[test]
    fn x_answers_are_read() {
        let syn = json!({"text": "Entering Twitter HQ", "user": {"screen_name": "elonmusk"}, "mediaDetails": [{"type": "video", "video_info": {"variants": [{"content_type": "application/x-mpegURL", "url": "https://video.twimg.com/a.m3u8"}, {"content_type": "video/mp4", "bitrate": 2176000, "url": "https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/1280x720/a.mp4"}]}}]});
        let (text, user, mp4s) = read_x_syndication(&syn).unwrap();
        assert_eq!((text.as_str(), user.as_deref()), ("Entering Twitter HQ", Some("elonmusk")));
        assert_eq!(mp4s.len(), 1);
        assert_eq!(height_in(&mp4s[0].0), Some(720));

        let fx = json!({"code": 200, "message": "OK", "tweet": {"text": "Entering Twitter HQ", "author": {"screen_name": "elonmusk"}, "media": {"videos": [{"url": "https://video.twimg.com/a.mp4", "thumbnail_url": "https://pbs.twimg.com/t.jpg", "width": 1920, "height": 1080, "formats": [{"container": "m3u8", "url": "https://video.twimg.com/a.m3u8"}, {"container": "mp4", "bitrate": 832000, "url": "https://video.twimg.com/b.mp4", "width": 640, "height": 360}, {"container": "mp4", "bitrate": 2176000, "url": "https://video.twimg.com/c.mp4", "width": 1280, "height": 720}]}]}}});
        let (_, user, mp4s, thumb) = read_x_fx(&fx).unwrap();
        assert_eq!(user.as_deref(), Some("elonmusk"));
        assert_eq!(mp4s.len(), 2);
        assert_eq!(thumb.as_deref(), Some("https://pbs.twimg.com/t.jpg"));
        assert!(read_x_fx(&json!({"code": 404, "message": "NOT_FOUND"})).is_err());
    }
}
