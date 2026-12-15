/*
 * Oriel — Android shell userplugin.
 *
 * Always-on. Restyles Discord's desktop 3-column layout into a one-pane-at-a-time
 * mobile shell (channel drawer, chat, member pane) and adds the injected chrome
 * the shell controller needs. No settings; no desktop-only paths.
 */

import definePlugin from "@utils/types";

import managedStyle from "./mobile.css?managed";
import { startShell, stopShell } from "./shell";

export default definePlugin({
    name: "Oriel",
    description: "Android shell for Oriel: single-pane layout, swipe navigation, back support.",
    authors: [{ name: "Oriel", id: 0n }],
    required: true,
    managedStyle,
    start: startShell,
    stop: stopShell,
});
