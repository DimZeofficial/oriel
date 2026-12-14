//! Bundled Equicord web build.
//!
//! Source: https://github.com/Equicord/Equicord at 19ca8f7 ("Fix Lint"),
//! built with `pnpm install --frozen-lockfile && pnpm buildWeb`.
//!
//! The two files copied into `assets/equicord/` are the extension's content
//! script pair, not the userscript pair: `browser.js` expects page context and
//! `browser.css` is what the extension normally injects alongside it.
//!
//! `browser.js` must run unwrapped at top level. It declares `var Vencord` and
//! reads `window.Vencord` internally, so wrapping it in an IIFE would hide the
//! binding and break the mod.
//!
//! To update: rebuild Equicord, copy `dist/browser/browser.{js,css}` over the
//! files in `assets/equicord/`, rebuild the app.

pub const BROWSER_JS: &str = include_str!("../assets/equicord/browser.js");
pub const BROWSER_CSS: &str = include_str!("../assets/equicord/browser.css");

const STYLE_ELEMENT_ID: &str = "equicord-styles";

/// DOM-ready CSS injector. Equicord's own script does not inject its stylesheet
/// on web, the browser extension does that, so Oriel supplies it here.
pub fn css_bootstrap() -> String {
    let css = serde_json::to_string(BROWSER_CSS).expect("bundled CSS is valid UTF-8");

    format!(
        r#"(function () {{
  var css = {css};
  function addStyles() {{
    if (document.getElementById("{STYLE_ELEMENT_ID}")) return;
    var style = document.createElement("style");
    style.id = "{STYLE_ELEMENT_ID}";
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }}
  if (document.readyState === "loading") {{
    document.addEventListener("DOMContentLoaded", addStyles, {{ once: true }});
  }} else {{
    addStyles();
  }}
}})();"#
    )
}
