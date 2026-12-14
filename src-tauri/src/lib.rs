mod equicord;

use tauri::{Url, WebviewUrl, WebviewWindowBuilder};

/// The remote page the app is a client for. Everything lives on Discord's side;
/// Oriel only supplies the window.
const DISCORD_URL: &str = "https://discord.com/app";

const WINDOW_LABEL: &str = "main";

/// Equicord is injected on these hosts only.
const ALLOWED_HOSTS: [&str; 3] = ["discord.com", "ptb.discord.com", "canary.discord.com"];

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let url: Url = DISCORD_URL
                .parse()
                .expect("DISCORD_URL is a compile-time constant and must be a valid absolute URL");

            let mut builder = WebviewWindowBuilder::new(app, WINDOW_LABEL, WebviewUrl::External(url.clone()))
                .title("Oriel")
                .inner_size(1200.0, 800.0);

            let host = url.host_str().unwrap_or_default();
            if ALLOWED_HOSTS.contains(&host) {
                builder = builder
                    .initialization_script(equicord::css_bootstrap())
                    .initialization_script(equicord::BROWSER_JS);
            }

            builder.build()?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
