/*
 * Oriel mobile shell — pane state machine, injected chrome, gestures.
 *
 * Runs inside the page context (Equicord userplugin), not in Rust. The remote
 * page keeps zero Tauri IPC; Android back support comes from WebView history,
 * so every pane transition pushes one history entry and closes on popstate.
 */

type Pane = "chat" | "channels" | "members";

const SHELL_CLASS = "oriel-shell";
// Discord rewrites <html> className at boot (theme/platform classes), wiping
// class-based flags. Data attributes it never touches, so the shell's CSS
// scope and IME state live there; the class is kept for debugging only.
const SHELL_ATTR = "data-oriel-shell";
const IME_ATTR = "data-oriel-ime";
const PANE_ATTR = "data-oriel-pane";
const html = document.documentElement;

let classWatcher: MutationObserver | null = null;
let sidebarWatcher: MutationObserver | null = null;

let pane: Pane = "chat";
let pushed = false;
let started = false;

let hamburger: HTMLButtonElement | null = null;
let closeChannels: HTMLButtonElement | null = null;
let membersHeader: HTMLDivElement | null = null;

let touchStartX = 0;
let touchStartY = 0;
let touchStartedAt = 0;
let trackingTouch = false;

// Set while the shell clicks Discord's own member-list toggle to mount or
// unmount the member list; the capture handler must not intercept that click.
let drivingMemberToggle = false;

const SWIPE_MIN_DISTANCE = 70;
const SWIPE_MAX_MS = 600;

const ICON_MENU = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const ICON_CLOSE = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const ICON_BACK = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M15 5l-7 7 7 7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function membersEl(): HTMLElement | null {
    return document.querySelector<HTMLElement>('div[class*="membersWrap"]');
}

// Discord's ≤485px compact mode unmounts the member list entirely; its own
// header toggle mounts/unmounts it. Drive that toggle from the shell.
function driveMemberToggle(label: "Show Member List" | "Hide Member List") {
    const toggle = document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
    if (!toggle) return false;
    drivingMemberToggle = true;
    toggle.click();
    drivingMemberToggle = false;
    return true;
}

function sidebarEl(): HTMLElement | null {
    return document.querySelector<HTMLElement>('div[class*="content_"] > div[class*="sidebar_"]:has([class*="guilds_"])');
}

// Discord's ≤485px compact mode keeps the sidebar unmounted on the home
// view and toggles it with its own header hamburger. Our drawer needs the
// sidebar in the DOM, so bridge to Discord's toggle when it is missing.
function ensureSidebarMounted() {
    if (sidebarEl()) return;
    document.querySelector<HTMLElement>('button[class*="btnHamburger_"]')?.click();
}

function render() {
    html.setAttribute(PANE_ATTR, pane);
}

function pushPaneEntry() {
    if (pushed) return;
    history.pushState(history.state, "", location.href);
    pushed = true;
}

export function openPane(next: Pane) {
    if (next === "members") {
        if (!membersEl() && !driveMemberToggle("Show Member List")) return;
    }
    if (next === "channels") ensureSidebarMounted();
    if (pane === "chat") pushPaneEntry();
    pane = next;
    render();

    if (next === "members" && !membersEl()) {
        // React mounts the list asynchronously — the gateway member chunk can
        // take seconds on a cold channel. Poll before giving up.
        let tries = 0;
        const poll = () => {
            if (pane !== "members" || membersEl()) return;
            if (++tries > 10) { closePane(false); return; }
            setTimeout(poll, 600);
        };
        setTimeout(poll, 600);
    }
}

export function closePane(consumeHistory = true) {
    if (pane === "chat") return;
    const paneWas = pane;
    pane = "chat";
    render();

    if (!consumeHistory) {
        // The click is about to push Discord's own route entry. Consuming ours
        // now would race that push, so leave it buried in the stack instead.
        pushed = false;
        if (paneWas === "members") driveMemberToggle("Hide Member List");
        return;
    }

    if (pushed) {
        pushed = false;
        if (paneWas === "members") driveMemberToggle("Hide Member List");
        history.back();
    }
}

function onPopState() {
    if (pane === "chat") return;
    const paneWas = pane;
    pane = "chat";
    pushed = false;
    render();
    if (paneWas === "members") driveMemberToggle("Hide Member List");
}

function isElement(value: EventTarget | null): value is Element {
    return value instanceof Element;
}

function isEditable(target: EventTarget | null) {
    return isElement(target) && !!target.closest('input, textarea, [contenteditable="true"], [role="textbox"]');
}

function isHorizontallyScrollable(target: EventTarget | null) {
    let node = isElement(target) ? target : null;
    for (let depth = 0; node && depth < 8; depth++, node = node.parentElement) {
        const overflowX = getComputedStyle(node).overflowX;
        if ((overflowX === "auto" || overflowX === "scroll") && node.scrollWidth > node.clientWidth + 8) return true;
    }
    return false;
}

function dialogOpen() {
    return !!document.querySelector('div[role="dialog"]');
}

function isOurChrome(target: EventTarget | null) {
    return isElement(target) && !!target.closest("#oriel-ui, #oriel-members-header");
}

function onTouchStart(event: TouchEvent) {
    trackingTouch = false;
    if (event.touches.length !== 1 || dialogOpen() || isOurChrome(event.target)) return;
    if (isEditable(event.target) || isHorizontallyScrollable(event.target)) return;

    const touch = event.touches[0];
    touchStartX = touch.clientX;
    touchStartY = touch.clientY;
    touchStartedAt = Date.now();
    trackingTouch = true;
}

function onTouchEnd(event: TouchEvent) {
    if (!trackingTouch) return;
    trackingTouch = false;
    if (event.changedTouches.length !== 1) return;
    if (Date.now() - touchStartedAt > SWIPE_MAX_MS) return;

    const touch = event.changedTouches[0];
    const dx = touch.clientX - touchStartX;
    const dy = touch.clientY - touchStartY;

    if (Math.abs(dx) < SWIPE_MIN_DISTANCE) return;
    if (Math.abs(dx) < Math.abs(dy) * 1.5) return;

    if (pane === "channels") {
        if (dx < 0) closePane();
        return;
    }

    if (pane === "members") {
        if (dx > 0) closePane();
        return;
    }

    if (dx > 0) {
        openPane("channels");
    } else if (membersEl()) {
        openPane("members");
    }
}

function onClickCapture(event: MouseEvent) {
    if (!isElement(event.target)) return;

    if (drivingMemberToggle) return;

    const memberToggle = event.target.closest('[aria-label="Show Member List"], [aria-label="Hide Member List"]');
    if (memberToggle) {
        event.preventDefault();
        event.stopPropagation();
        if (memberToggle.getAttribute("aria-label") === "Show Member List") openPane("members");
        else closePane();
        return;
    }

    // Any tap inside the drawer means Discord is about to navigate or open
    // something; the drawer closes either way (mobile behavior).
    if (pane === "channels" && !isOurChrome(event.target) &&
        event.target.closest('div[class*="content_"] > div[class*="sidebar_"]')) {
        closePane(false);
    }
}

function onViewportResize() {
    const viewport = window.visualViewport;
    if (!viewport) return;

    const covered = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    const keyboardOpen = covered > 100;

    if (keyboardOpen) html.setAttribute(IME_ATTR, "");
    else html.removeAttribute(IME_ATTR);
    html.style.setProperty("--oriel-ime", keyboardOpen ? `${Math.round(covered)}px` : "0px");
}

function setViewportMeta() {
    let meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!meta) {
        meta = document.createElement("meta");
        meta.name = "viewport";
        document.head.appendChild(meta);
    }

    meta.content = "width=device-width, initial-scale=1.0, maximum-scale=3.0, viewport-fit=cover, interactive-widget=resizes-content";
}

function createUi() {
    const root = document.createElement("div");
    root.id = "oriel-ui";

    hamburger = document.createElement("button");
    hamburger.type = "button";
    hamburger.className = "oriel-fab oriel-hamburger";
    hamburger.setAttribute("aria-label", "Show channel list");
    hamburger.innerHTML = ICON_MENU;
    hamburger.addEventListener("click", () => openPane("channels"));

    closeChannels = document.createElement("button");
    closeChannels.type = "button";
    closeChannels.className = "oriel-fab oriel-close-channels";
    closeChannels.setAttribute("aria-label", "Close channel list");
    closeChannels.innerHTML = ICON_CLOSE;
    closeChannels.addEventListener("click", () => closePane());

    membersHeader = document.createElement("div");
    membersHeader.id = "oriel-members-header";

    const back = document.createElement("button");
    back.type = "button";
    back.className = "oriel-members-back";
    back.setAttribute("aria-label", "Back to chat");
    back.innerHTML = ICON_BACK;
    back.addEventListener("click", () => closePane());

    const title = document.createElement("span");
    title.className = "oriel-members-title";
    title.textContent = "Members";

    membersHeader.append(back, title);
    root.append(hamburger, closeChannels);
    document.body.append(root, membersHeader);
}

function watchShellClass() {
    // Re-assert the debug class if Discord's html class management wipes it.
    classWatcher?.disconnect();
    classWatcher = new MutationObserver(() => {
        if (started && !html.classList.contains(SHELL_CLASS)) html.classList.add(SHELL_CLASS);
    });
    classWatcher.observe(html, { attributes: true, attributeFilter: ["class"] });
}

function watchSidebar() {
    // Discord unmounts the compact-mode sidebar when a DM/channel route
    // replaces it. If that happens while the drawer is open, the pane would
    // be stuck with no visible drawer and no hamburger — fall back to chat.
    sidebarWatcher?.disconnect();
    sidebarWatcher = new MutationObserver(() => {
        if (started && pane === "channels" && !sidebarEl()) closePane(false);
    });
    sidebarWatcher.observe(html, { childList: true, subtree: true });
}

export function startShell() {
    if (started) return;
    started = true;

    html.setAttribute(SHELL_ATTR, "");
    html.classList.add(SHELL_CLASS);
    render();
    setViewportMeta();
    watchShellClass();
    watchSidebar();

    if (!document.body) {
        document.addEventListener("DOMContentLoaded", createUi, { once: true });
    } else {
        createUi();
    }

    document.addEventListener("click", onClickCapture, true);
    document.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
    document.addEventListener("touchend", onTouchEnd, { capture: true, passive: true });
    document.addEventListener("touchcancel", () => { trackingTouch = false; }, { capture: true, passive: true });
    window.addEventListener("popstate", onPopState);

    window.visualViewport?.addEventListener("resize", onViewportResize);
    window.visualViewport?.addEventListener("scroll", onViewportResize);
}

export function stopShell() {
    if (!started) return;
    started = false;

    classWatcher?.disconnect();
    classWatcher = null;
    sidebarWatcher?.disconnect();
    sidebarWatcher = null;
    html.classList.remove(SHELL_CLASS);
    html.removeAttribute(SHELL_ATTR);
    html.removeAttribute(IME_ATTR);
    html.removeAttribute(PANE_ATTR);
    html.style.removeProperty("--oriel-ime");

    document.getElementById("oriel-ui")?.remove();
    document.getElementById("oriel-members-header")?.remove();
    hamburger = closeChannels = null;
    membersHeader = null;

    document.removeEventListener("click", onClickCapture, true);
    document.removeEventListener("touchstart", onTouchStart, true);
    document.removeEventListener("touchend", onTouchEnd, true);
    window.removeEventListener("popstate", onPopState);
    window.visualViewport?.removeEventListener("resize", onViewportResize);
    window.visualViewport?.removeEventListener("scroll", onViewportResize);

    pane = "chat";
    pushed = false;
}
