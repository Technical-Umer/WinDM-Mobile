//! The ad blocker of WinDM's browser (owner, 2026-12-25: file hosts' redirect pages are full of pop-ups and ads).
//!
//! Brave's blocker (the `adblock` crate) with the lists uBlock Origin and Brave use, downloaded once a week:
//! EasyList, EasyPrivacy, uBlock's own filters, and AdGuard's pop-up and cookie-notice filters. The browser
//! (`BrowserActivity`, through `AdBlock.kt`) asks it two things:
//! - whether a request should be refused (an ad, a tracker, a pop-up page), `should_block`;
//! - which parts of a page to hide (ad boxes, cookie banners), `cosmetic_css`.
//!
//! The engine is built from the lists once and kept as a file (`engine.dat`), which loads in a moment; it is rebuilt
//! when the lists are a week old. Until it is ready, nothing is blocked.

#![cfg_attr(not(target_os = "android"), allow(dead_code))] // the browser is the Android app's

use std::path::PathBuf;
use std::sync::RwLock;

/// The lists: (file name, address). uBlock Origin's defaults plus AdGuard's pop-up and cookie-notice filters.
pub const LISTS: [(&str, &str); 5] = [
    ("easylist.txt", "https://easylist.to/easylist/easylist.txt"),
    ("easyprivacy.txt", "https://easylist.to/easylist/easyprivacy.txt"),
    ("ublock-filters.txt", "https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/filters.txt"),
    ("adguard-popups.txt", "https://filters.adtidy.org/extension/ublock/filters/19.txt"),
    ("adguard-cookies.txt", "https://filters.adtidy.org/extension/ublock/filters/18.txt"),
];

/// How old the lists may get before they are downloaded again.
const REFRESH: std::time::Duration = std::time::Duration::from_secs(7 * 24 * 3600);

static ENGINE: RwLock<Option<adblock::Engine>> = RwLock::new(None);
static LOADING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn dir() -> PathBuf {
    crate::engine::data_dir().join("adblock")
}

/// An engine from list texts.
pub fn build(lists: &[String]) -> adblock::Engine {
    let mut set = adblock::lists::FilterSet::new(false);
    for text in lists {
        set.add_filter_list(text.clone(), adblock::lists::ParseOptions::default());
    }
    adblock::Engine::new_with_filter_set(set)
}

fn use_engine(e: adblock::Engine) {
    if let Ok(mut g) = ENGINE.write() {
        *g = Some(e);
    }
}

/// Whether the blocker is ready (the browser shows it in its shield).
pub fn ready() -> bool {
    ENGINE.read().map(|g| g.is_some()).unwrap_or(false)
}

/// Whether a request should be refused. `kind` is the request's type as the browser guesses it ("document",
/// "subdocument", "script", "image", "stylesheet", "xmlhttprequest", "media", "font", "other"); `page` is the page
/// that asks (empty for a page itself).
pub fn should_block(url: &str, page: &str, kind: &str) -> bool {
    let Ok(g) = ENGINE.read() else { return false };
    let Some(engine) = g.as_ref() else { return false };
    let Ok(req) = adblock::request::Request::new(url, page, kind, "GET") else { return false };
    engine.check_network_request(&req).should_block()
}

/// The style that hides a page's ads and banners: the page's own hiding rules, and the general ones that match the
/// page's classes and ids (`classes`, `ids`: what the page uses, as the browser collected them). Empty when nothing
/// is to be hidden or the blocker isn't ready.
pub fn cosmetic_css(url: &str, classes: &[&str], ids: &[&str]) -> String {
    let Ok(g) = ENGINE.read() else { return String::new() };
    let Some(engine) = g.as_ref() else { return String::new() };
    let res = engine.url_cosmetic_resources(url);
    let mut selectors: Vec<String> = res.hide_selectors.into_iter().collect();
    if !res.generichide && (!classes.is_empty() || !ids.is_empty()) {
        selectors.extend(engine.hidden_class_id_selectors(classes.iter(), ids.iter(), &res.exceptions));
    }
    // A selector that isn't plain CSS would make the browser drop its whole rule: one rule per selector.
    selectors.sort();
    selectors.dedup();
    selectors.iter().filter(|s| !s.contains('{') && !s.contains('}')).map(|s| format!("{s}{{display:none!important}}")).collect::<Vec<_>>().join("\n")
}

/// The saved engine from `dir`, for the browser when it opens before WinDM's engine started (Android brought back
/// only the browser after closing WinDM in the background, or WinDM is still starting). In the background.
pub fn load_saved(dir: PathBuf) {
    if ready() || LOADING.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || {
        if let Ok(bytes) = std::fs::read(dir.join("engine.dat")) {
            let mut e = adblock::Engine::default();
            if e.deserialize(&bytes).is_ok() && !ready() {
                use_engine(e);
            }
        }
        LOADING.store(false, std::sync::atomic::Ordering::SeqCst);
    });
}

/// At start: the saved engine at once, then fresh lists when they're a week old (in the background).
pub async fn start() {
    let dat = dir().join("engine.dat");
    let saved = tokio::task::spawn_blocking({
        let dat = dat.clone();
        move || {
            let bytes = std::fs::read(&dat).ok()?;
            let mut e = adblock::Engine::default();
            e.deserialize(&bytes).ok()?;
            Some(e)
        }
    })
    .await
    .ok()
    .flatten();
    let have = saved.is_some();
    if let Some(e) = saved {
        use_engine(e);
    }
    let age = dat.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok());
    if have && age.is_some_and(|a| a < REFRESH) {
        return;
    }
    refresh().await;
}

/// Downloads the lists (keeping an old copy of any that fails) and builds the engine from them.
pub async fn refresh() {
    let dir = dir();
    let _ = std::fs::create_dir_all(&dir);
    let client = crate::engine::client();
    for (file, url) in LISTS {
        let got = async { client.get(url).timeout(std::time::Duration::from_secs(60)).send().await?.error_for_status()?.text().await }.await;
        match got {
            // A real list, not an error page.
            Ok(text) if text.len() > 1000 && !text.trim_start().starts_with('<') => {
                let _ = std::fs::write(dir.join(file), text);
            }
            _ => tracing::warn!("ad block list not updated: {file}"),
        }
    }
    let built = tokio::task::spawn_blocking(move || {
        let lists: Vec<String> = LISTS.iter().filter_map(|(f, _)| std::fs::read_to_string(dir.join(f)).ok()).collect();
        if lists.is_empty() {
            return None;
        }
        let e = build(&lists);
        let _ = std::fs::write(dir.join("engine.dat"), e.serialize());
        Some(e)
    })
    .await
    .ok()
    .flatten();
    if let Some(e) = built {
        use_engine(e);
    }
}

/// The browser's questions, from Kotlin (`app.windm.AdBlock`). A panic answers "don't block" instead of ending the app.
#[cfg(target_os = "android")]
mod jni_exports {
    use jni::objects::{JClass, JString};
    use jni::sys::{jboolean, jstring, JNI_FALSE, JNI_TRUE};
    use jni::JNIEnv;

    fn text(env: &mut JNIEnv, s: &JString) -> String {
        env.get_string(s).map(|s| s.into()).unwrap_or_default()
    }

    #[no_mangle]
    pub extern "system" fn Java_app_windm_AdBlock_shouldBlock<'l>(mut env: JNIEnv<'l>, _cls: JClass<'l>, url: JString<'l>, page: JString<'l>, kind: JString<'l>) -> jboolean {
        let (url, page, kind) = (text(&mut env, &url), text(&mut env, &page), text(&mut env, &kind));
        match std::panic::catch_unwind(|| super::should_block(&url, &page, &kind)) {
            Ok(true) => JNI_TRUE,
            _ => JNI_FALSE,
        }
    }

    #[no_mangle]
    pub extern "system" fn Java_app_windm_AdBlock_cosmeticCss<'l>(mut env: JNIEnv<'l>, _cls: JClass<'l>, url: JString<'l>, classes: JString<'l>, ids: JString<'l>) -> jstring {
        let (url, classes, ids) = (text(&mut env, &url), text(&mut env, &classes), text(&mut env, &ids));
        let css = std::panic::catch_unwind(|| {
            let c: Vec<&str> = classes.split_whitespace().collect();
            let i: Vec<&str> = ids.split_whitespace().collect();
            super::cosmetic_css(&url, &c, &i)
        })
        .unwrap_or_default();
        env.new_string(css).map(|s| s.into_raw()).unwrap_or(std::ptr::null_mut())
    }

    #[no_mangle]
    pub extern "system" fn Java_app_windm_AdBlock_load<'l>(mut env: JNIEnv<'l>, _cls: JClass<'l>, dir: JString<'l>) {
        let dir = text(&mut env, &dir);
        let _ = std::panic::catch_unwind(|| super::load_saved(std::path::PathBuf::from(dir)));
    }

    #[no_mangle]
    pub extern "system" fn Java_app_windm_AdBlock_isReady<'l>(_env: JNIEnv<'l>, _cls: JClass<'l>) -> jboolean {
        if super::ready() {
            JNI_TRUE
        } else {
            JNI_FALSE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RULES: &str = "||popads.net^\n||ads.example.com^$third-party\n/banner/ad-*.png\nexample.org##.cookie-banner\n##.ad-box\n@@||ads.example.com/ok.js\n";

    #[test]
    fn requests_and_page_parts_are_blocked_by_the_rules() {
        let e = build(&[RULES.to_string()]);
        let check = |url: &str, page: &str, kind: &str| e.check_network_request(&adblock::request::Request::new(url, page, kind, "GET").unwrap()).should_block();
        assert!(check("https://c1.popads.net/pop.js", "https://filehost.example/f/1", "script"));
        assert!(check("https://popads.net/", "", "document"));
        assert!(check("https://ads.example.com/x.js", "https://site.example/", "script"));
        assert!(!check("https://ads.example.com/ok.js", "https://site.example/", "script"), "an exception wins");
        assert!(check("https://cdn.site.example/banner/ad-1.png", "https://site.example/", "image"));
        assert!(!check("https://cdn.site.example/files/movie.mkv", "https://site.example/", "media"));

        use_engine(e);
        assert!(ready());
        let css = cosmetic_css("https://example.org/page", &["ad-box", "content"], &[]);
        assert!(css.contains(".cookie-banner{display:none!important}"), "{css}");
        assert!(css.contains(".ad-box{display:none!important}"), "{css}");
        assert!(!css.contains(".content"));
        assert!(!cosmetic_css("https://other.example/", &["content"], &[]).contains("cookie-banner"));
    }

    #[test]
    fn a_saved_engine_loads_back() {
        let bytes = build(&[RULES.to_string()]).serialize();
        let mut e = adblock::Engine::default();
        e.deserialize(&bytes).unwrap();
        assert!(e.check_network_request(&adblock::request::Request::new("https://popads.net/x", "https://a.example/", "script", "GET").unwrap()).should_block());
    }

    /// The real lists, once by hand (`cargo test -p windm --lib live_lists -- --ignored --nocapture`).
    #[tokio::test]
    #[ignore]
    async fn live_lists() {
        let client = crate::engine::client();
        let mut lists = Vec::new();
        for (file, url) in LISTS {
            let t = client.get(url).send().await.unwrap().text().await.unwrap();
            println!("{file}: {} KB", t.len() / 1024);
            lists.push(t);
        }
        let t0 = std::time::Instant::now();
        let e = build(&lists);
        println!("built in {:?}", t0.elapsed());
        let bytes = e.serialize();
        let t1 = std::time::Instant::now();
        let mut e2 = adblock::Engine::default();
        e2.deserialize(&bytes).unwrap();
        println!("engine.dat {} KB, loads in {:?}", bytes.len() / 1024, t1.elapsed());
        for (url, page, kind) in [
            ("https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js", "https://example.com/", "script"),
            ("https://c1.popads.net/pop.js", "https://example.com/", "script"),
            ("https://www.google-analytics.com/analytics.js", "https://example.com/", "script"),
            ("https://pixeldrain.com/api/file/abc", "https://pixeldrain.com/u/abc", "xmlhttprequest"),
            ("https://store1.gofile.io/download/web/x/file.zip", "https://gofile.io/d/x", "document"),
        ] {
            let t = std::time::Instant::now();
            let b = e2.check_network_request(&adblock::request::Request::new(url, page, kind, "GET").unwrap()).should_block();
            println!("{} {url} ({:?})", if b { "BLOCK" } else { "allow" }, t.elapsed());
        }
        use_engine(e2);
        let css = cosmetic_css("https://www.cnn.com/", &["ad-slot", "cookie-consent", "headline"], &["onetrust-banner-sdk"]);
        println!("cnn css: {} rules, {} KB", css.lines().count(), css.len() / 1024);
    }
}
