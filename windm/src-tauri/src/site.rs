//! Site grabber helpers (owner, v1.4 plan C): past SVG grabs kept on disk so the table can
//! reopen them, saving a page as HTML / PDF / PNG, and copying GIFs as files.
//!
//! PDF and PNG use Microsoft Edge in headless mode (no window), which every Windows 11 PC
//! has: `--print-to-pdf` and `--screenshot` are Chromium's own command-line switches
//! (https://developer.chrome.com/docs/chromium/headless). Public pages only: no cookies.

use std::path::{Path, PathBuf};

use serde_json::{json, Value};

use crate::engine::{data_dir, host_of, Engine};

fn grabs_dir() -> PathBuf {
    data_dir().join("svg-grabs")
}

/// Keep one grab the extension sent (SVG grabber), named by time.
pub fn save_svg_grab(grab: &Value) -> Option<String> {
    let dir = grabs_dir();
    std::fs::create_dir_all(&dir).ok()?;
    let id = format!("{}", grab["at"].as_u64().unwrap_or(0));
    std::fs::write(dir.join(format!("{id}.json")), serde_json::to_vec(grab).ok()?).ok()?;
    Some(id)
}

/// The table of past SVG grabs: site, how many, size, date. Newest first.
pub fn list_svg_grabs() -> Vec<Value> {
    let mut out: Vec<Value> = std::fs::read_dir(grabs_dir())
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let id = e.path().file_stem()?.to_string_lossy().to_string();
            let g: Value = serde_json::from_slice(&std::fs::read(e.path()).ok()?).ok()?;
            let items = g["items"].as_array().cloned().unwrap_or_default();
            let size: usize = items.iter().map(|i| i["svg"].as_str().map(str::len).unwrap_or(0)).sum();
            let page = g["page"].as_str().unwrap_or("").to_string();
            Some(json!({
                "id": id,
                "page": page,
                "title": g["title"],
                "site": host_of(&page).unwrap_or_else(|| "other".into()).trim_start_matches("www.").to_string(),
                "count": items.len(),
                "size": size,
                "at": g["at"],
            }))
        })
        .collect();
    out.sort_by(|a, b| b["at"].as_u64().cmp(&a["at"].as_u64()));
    out
}

fn safe_id(id: &str) -> Result<&str, String> {
    if !id.is_empty() && id.chars().all(|c| c.is_ascii_digit()) { Ok(id) } else { Err("bad id".into()) }
}

pub fn get_svg_grab(id: &str) -> Result<Value, String> {
    let bytes = std::fs::read(grabs_dir().join(format!("{}.json", safe_id(id)?))).map_err(|e| e.to_string())?;
    serde_json::from_slice(&bytes).map_err(|e| e.to_string())
}

/// Removes a grab from the table; saved files stay (owner).
pub fn delete_svg_grab(id: &str) -> Result<(), String> {
    std::fs::remove_file(grabs_dir().join(format!("{}.json", safe_id(id)?))).map_err(|e| e.to_string())
}

fn unique(dir: &Path, stem: &str, ext: &str) -> PathBuf {
    let clean: String = stem.chars().map(|c| if r#"<>:"/\|?*"#.contains(c) || c.is_control() { '_' } else { c }).take(120).collect();
    let mut p = dir.join(format!("{clean}.{ext}"));
    let mut n = 1;
    while p.exists() {
        p = dir.join(format!("{clean} ({n}).{ext}"));
        n += 1;
    }
    p
}

/// Save as HTML (Site grabber): the page's own HTML as the server sends it, into WinDM\Site grabber\<site>.
/// Pictures and styles stay links to the site.
pub async fn save_page(engine: &Engine, url: &str, format: &str) -> Result<String, String> {
    if format != "html" {
        return Err("Pages can be saved as HTML".into());
    }
    let url = crate::media::web_url(url)?;
    let site = host_of(url).ok_or("Not a web link")?;
    let dir = engine.grab_folder("Link Grabber", &site);
    let parsed = url::Url::parse(url).map_err(|e| e.to_string())?;
    // "site page-name": the last part of the address without its extension.
    let path = parsed.path().trim_matches('/');
    let path = path.rsplit_once('.').filter(|(_, ext)| ext.len() <= 5 && !ext.contains('/')).map(|(a, _)| a).unwrap_or(path);
    let stem = format!("{} {}", site.trim_start_matches("www."), path.replace('/', " ")).trim().to_string();
    let text = page_html(url).await.map_err(|e| format!("Couldn't save the page as HTML: {e}"))?;
    let path = unique(&dir, &stem, "html");
    std::fs::write(&path, text).map_err(|e| format!("Couldn't save the page as HTML: the file couldn't be put into {}: {e}", dir.display()))?;
    Ok(path.display().to_string())
}

/// A page's HTML, as the server sends it.
async fn page_html(url: &str) -> Result<String, String> {
    let resp = crate::engine::client().get(url).send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("the site answered {}", resp.status()));
    }
    resp.text().await.map_err(|e| e.to_string())
}

/// Grab SVGs from a link (v1.5): the page's HTML, its inline `<svg>` drawings and the .svg files it links to. Kept like an extension grab, so it opens the SVG page.
pub async fn grab_svgs(url: &str) -> Result<Value, String> {
    let html = page_html(url).await?;
    let title = between(&html, "<title", "</title>").map(|t| t.split_once('>').map(|(_, b)| b).unwrap_or(t).trim().to_string()).unwrap_or_default();
    let mut items: Vec<Value> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for svg in inline_svgs(&html) {
        if svg.len() > 2_000_000 || !seen.insert(svg.clone()) {
            continue;
        }
        let n = items.len() + 1;
        items.push(json!({ "name": format!("svg-{n}.svg"), "svg": svg, "source": "inline" }));
    }
    // Linked .svg files (img src, link href, use href, object data)
    let base = url::Url::parse(url).map_err(|e| e.to_string())?;
    let mut linked: Vec<url::Url> = Vec::new();
    for attr in ["src=\"", "href=\"", "data=\""] {
        let mut rest = html.as_str();
        while let Some(i) = rest.find(attr) {
            rest = &rest[i + attr.len()..];
            let Some(end) = rest.find('"') else { break };
            let v = &rest[..end];
            if v.split(['?', '#']).next().unwrap_or("").to_ascii_lowercase().ends_with(".svg") {
                if let Ok(u) = base.join(v) {
                    if matches!(u.scheme(), "http" | "https") && !linked.contains(&u) {
                        linked.push(u);
                    }
                }
            }
        }
    }
    for u in linked.into_iter().take(200) {
        let Ok(resp) = crate::engine::client().get(u.as_str()).send().await else { continue };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(text) = resp.text().await else { continue };
        if !text.contains("<svg") || text.len() > 2_000_000 || !seen.insert(text.clone()) {
            continue;
        }
        let name = u.path_segments().and_then(|mut s| s.next_back().map(str::to_string)).filter(|n| !n.is_empty()).unwrap_or_else(|| format!("svg-{}.svg", items.len() + 1));
        items.push(json!({ "name": name, "svg": text, "source": u.as_str() }));
    }
    if items.is_empty() {
        return Err("No SVGs were found on this page.".into());
    }
    let at = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    let grab = json!({ "page": url, "title": if title.is_empty() { host_of(url).unwrap_or_default() } else { title }, "items": items, "at": at });
    save_svg_grab(&grab);
    Ok(grab)
}

fn between<'a>(s: &'a str, start: &str, end: &str) -> Option<&'a str> {
    let a = s.find(start)? + start.len();
    let b = s[a..].find(end)? + a;
    Some(&s[a..b])
}

/// The outermost `<svg …>…</svg>` elements of a page (nested ones stay inside their parent).
fn inline_svgs(html: &str) -> Vec<String> {
    let lower = html.to_ascii_lowercase();
    let mut out = Vec::new();
    let mut i = 0;
    while let Some(start) = lower[i..].find("<svg").map(|p| p + i) {
        let mut depth = 0usize;
        let mut j = start;
        let mut end = None;
        while j < lower.len() {
            let open = lower[j..].find("<svg").map(|p| p + j);
            let close = lower[j..].find("</svg>").map(|p| p + j);
            match (open, close) {
                (Some(o), Some(c)) if o < c => {
                    depth += 1;
                    j = o + 4;
                }
                (_, Some(c)) => {
                    depth = depth.saturating_sub(1);
                    j = c + 6;
                    if depth == 0 {
                        end = Some(j);
                        break;
                    }
                }
                _ => break,
            }
        }
        let Some(e) = end else { break };
        let svg = &html[start..e];
        // a real drawing, not an empty <svg/> placeholder
        if svg.contains("<path") || svg.contains("<circle") || svg.contains("<rect") || svg.contains("<polygon") || svg.contains("<use") || svg.contains("<g") || svg.contains("<line") || svg.contains("<ellipse") || svg.contains("<polyline") || svg.contains("<text") || svg.contains("<image") {
            let svg = if svg.contains("xmlns=") { svg.to_string() } else { svg.replacen("<svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"", 1) };
            out.push(svg);
        }
        i = e;
    }
    out
}

/// The three folders the Site grabber saves into (owner: kept separate), shown together per site.
pub const GRAB_KINDS: [&str; 3] = ["Link Grabber", "SVG Grabber", "GIFs"];

fn hidden_path() -> PathBuf {
    data_dir().join("hidden-sites.json")
}
fn hidden_sites() -> std::collections::HashMap<String, u64> {
    std::fs::read(hidden_path()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

/// Sidebar "Saved sites": every site with something saved in any of the three folders (or an SVG grab), how many
/// things and when the newest was saved. A site removed from the list comes back when something new is saved.
pub fn saved_sites(engine: &Engine) -> Vec<Value> {
    let mut sites: std::collections::BTreeMap<String, (u64, u64, u64)> = Default::default();
    // GIFs & stickers don't make a site a "saved site" (owner, v1.8 test #79); they have their own page.
    for kind in GRAB_KINDS.into_iter().filter(|k| *k != "GIFs") {
        for row in list_folder_grabs(engine, kind) {
            let e = sites.entry(row["site"].as_str().unwrap_or("").to_string()).or_default();
            e.0 += row["count"].as_u64().unwrap_or(0);
            e.1 += row["size"].as_u64().unwrap_or(0);
            e.2 = e.2.max(row["at"].as_u64().unwrap_or(0));
        }
    }
    for g in list_svg_grabs() {
        let e = sites.entry(g["site"].as_str().unwrap_or("").to_string()).or_default();
        e.2 = e.2.max(g["at"].as_u64().unwrap_or(0));
    }
    let hidden = hidden_sites();
    let mut out: Vec<Value> = sites
        .into_iter()
        .filter(|(site, (_, _, at))| !site.is_empty() && hidden.get(site).map_or(true, |h| at > h))
        .map(|(site, (count, size, at))| json!({ "site": site, "count": count, "size": size, "at": at }))
        .collect();
    out.sort_by(|a, b| b["at"].as_u64().cmp(&a["at"].as_u64()));
    out
}

/// Everything saved from one site, from all three folders, with the folder it's in.
pub fn site_files(engine: &Engine, site: &str) -> Result<Vec<Value>, String> {
    let mut out = Vec::new();
    for kind in GRAB_KINDS {
        for mut f in list_grab_files(engine, kind, site)? {
            f["kind"] = json!(kind);
            out.push(f);
        }
    }
    out.sort_by(|a, b| b["at"].as_u64().cmp(&a["at"].as_u64()));
    Ok(out)
}

/// "Remove from list": the files stay on the PC (owner); the site shows again when something new is saved from it.
pub fn hide_site(site: &str) -> Result<(), String> {
    let mut hidden = hidden_sites();
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    hidden.insert(site.to_string(), now);
    std::fs::write(hidden_path(), serde_json::to_vec(&hidden).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

/// The GIF version of a GIF the site shows as WebP (Giphy: the same address ending in .gif), so it's saved as a GIF
/// and pastes moving in chat apps (owner, v1.8 test #78). Other links stay as they are.
pub fn gif_version(url: &str, name: Option<String>) -> (String, Option<String>) {
    let Ok(mut u) = url::Url::parse(url) else { return (url.to_string(), name) };
    let giphy = u.host_str().is_some_and(|h| h == "giphy.com" || h.ends_with(".giphy.com"));
    if !giphy || !u.path().to_ascii_lowercase().ends_with(".webp") {
        return (url.to_string(), name);
    }
    let path = format!("{}.gif", &u.path()[..u.path().len() - 5]);
    u.set_path(&path);
    let name = name.map(|n| match n.to_ascii_lowercase().strip_suffix(".webp") {
        Some(_) => format!("{}.gif", &n[..n.len() - 5]),
        None => n,
    });
    (u.to_string(), name)
}

/// Save copies of files into a folder the user picked.
pub fn copy_files_to(paths: &[String], dir: &str) -> Result<usize, String> {
    let dir = PathBuf::from(dir);
    let mut n = 0;
    for p in paths {
        let src = PathBuf::from(p);
        let name = src.file_name().ok_or("bad file")?.to_string_lossy().to_string();
        let (stem, ext) = name.rsplit_once('.').map(|(a, b)| (a.to_string(), b.to_string())).unwrap_or((name.clone(), String::new()));
        let dest = if ext.is_empty() { dir.join(&name) } else { unique(&dir, &stem, &ext) };
        std::fs::copy(&src, dest).map_err(|e| e.to_string())?;
        n += 1;
    }
    Ok(n)
}

fn files_in(dir: &Path) -> Vec<(PathBuf, std::fs::Metadata)> {
    std::fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|e| Some((e.path(), e.metadata().ok().filter(|m| m.is_file())?))).collect()
}

fn ms(m: &std::fs::Metadata) -> u64 {
    m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// One row per site folder in WinDM\<kind> (Link Grabber table): files, size, newest date.
/// The folders a kind of grab lives in, newest layout first (owner, 2026-11-28: WinDM\Site grabber\<site>), then the
/// older ones, which still show (old files stay where they are): WinDM\Link Grabber, WinDM\SVG Grabber, WinDM\GIFs.
/// Links and SVGs share the new folder, so it is listed once, under "Link Grabber".
pub fn kind_roots(engine: &Engine, kind: &str) -> Vec<PathBuf> {
    let root = engine.windm_root();
    let site = root.join(crate::engine::SITE_GRABBER);
    match kind {
        "Link Grabber" => vec![site, root.join("Link Grabber")],
        "SVG Grabber" => vec![root.join("SVG Grabber")],
        "GIFs" => vec![site.join(crate::engine::GIFS_FOLDER), root.join("GIFs")],
        _ => vec![],
    }
}

pub fn list_folder_grabs(engine: &Engine, kind: &str) -> Vec<Value> {
    let mut by_site: std::collections::BTreeMap<String, (String, Vec<(PathBuf, std::fs::Metadata)>)> = Default::default();
    for root in kind_roots(engine, kind) {
        for e in std::fs::read_dir(&root).into_iter().flatten().flatten().filter(|e| e.path().is_dir()) {
            let name = e.file_name().to_string_lossy().to_string();
            if name == crate::engine::GIFS_FOLDER && root.ends_with(crate::engine::SITE_GRABBER) {
                continue;
            }
            let entry = by_site.entry(name).or_insert_with(|| (e.path().display().to_string(), Vec::new()));
            entry.1.extend(files_in(&e.path()));
        }
    }
    let mut out: Vec<Value> = by_site
        .into_iter()
        .map(|(site, (folder, files))| {
            json!({
                "site": site,
                "folder": folder,
                "count": files.len(),
                "size": files.iter().map(|(_, m)| m.len()).sum::<u64>(),
                "at": files.iter().map(|(_, m)| ms(m)).max().unwrap_or(0),
            })
        })
        .filter(|v| v["count"].as_u64() != Some(0))
        .collect();
    out.sort_by(|a, b| b["at"].as_u64().cmp(&a["at"].as_u64()));
    out
}

/// The files of one site folder in WinDM\<kind>, newest first.
pub fn list_grab_files(engine: &Engine, kind: &str, site: &str) -> Result<Vec<Value>, String> {
    if site.contains(['/', '\\']) || site.starts_with('.') {
        return Err("bad site".into());
    }
    let mut out: Vec<Value> = kind_roots(engine, kind)
        .into_iter()
        .flat_map(|root| files_in(&root.join(site)))
        .map(|(p, m)| json!({ "path": p.display().to_string(), "name": p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(), "size": m.len(), "at": ms(&m) }))
        .collect();
    out.sort_by(|a, b| b["at"].as_u64().cmp(&a["at"].as_u64()));
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::gif_version;

    #[test]
    fn giphy_webp_becomes_gif() {
        let (u, n) = gif_version("https://media2.giphy.com/media/v1.abc/2neucQvRXgddx8K5rV/giphy.webp?cid=1&rid=giphy.webp", Some("2neucQvRXgddx8K5rV-giphy.webp".into()));
        assert_eq!(u, "https://media2.giphy.com/media/v1.abc/2neucQvRXgddx8K5rV/giphy.gif?cid=1&rid=giphy.webp");
        assert_eq!(n.as_deref(), Some("2neucQvRXgddx8K5rV-giphy.gif"));
        // Other sites and real GIFs stay as they are.
        assert_eq!(gif_version("https://example.com/a.webp", None).0, "https://example.com/a.webp");
        assert_eq!(gif_version("https://media.giphy.com/media/x/giphy.gif", None).0, "https://media.giphy.com/media/x/giphy.gif");
    }
}
