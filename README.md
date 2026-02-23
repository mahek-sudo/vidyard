# Browser Session Recorder

> [!WARNING]
> This shit was 100% vibe coded with barely any human code review.
> It has been tested by a human though.

A Chrome extension that records browser sessions for training LLMs to use a browser like a human. Captures screen video, DOM snapshots, screenshots, and detailed interaction metadata (clicks, keystrokes, scrolls, form inputs, etc.).

## Installation

1. Download or clone this repository
2. Open your Chromium-based browser (Chrome, Helium, Brave, Edge, etc.)
3. Navigate to `chrome://extensions/`
4. Enable **Developer mode** (toggle in the top-right corner)
5. Click **Load unpacked**
6. Select the `browser_recorder` folder
7. The extension icon should appear in your toolbar

## Updating

1. Pull the latest changes: `git pull`
2. Go to `chrome://extensions/`
3. Click the reload button (circular arrow) on the Browser Session Recorder card

That's it — no need to remove and re-add the extension.

## Usage

1. Click the extension icon to open the popup
2. (Optional) Expand **Options** to toggle which events to record
3. Click **Start Recording**
4. A screen/window picker will appear — select what to share
   - If you won't switch tabs, choose **Tab** and pick the specific tab to record
   - If you'll use multiple tabs, choose **Window** and pick the browser window to record
5. Browse normally. The extension records across tab switches and navigations
6. Click the extension icon again and click **Stop Recording**
7. Files are automatically downloaded to a `recording_<session-id>/` folder

**Keyboard shortcut:** `Ctrl+Shift+R` (or `Cmd+Shift+R` on Mac) to toggle recording.

## Output

Each recording produces a folder containing:

- `session.json` — all recorded events and session metadata
- `video.webm` — continuous screen recording of the browser window
- `screenshots/` — JPEG screenshots taken after clicks, form changes, and navigations

### Event types

The extension captures mouse events, keyboard input, form interactions, scroll/resize, clipboard operations, drag and drop, DOM mutations, page navigations, and more. Each event includes a timestamp, the CSS selector of the target element, and a snapshot of the element's tag, attributes, classes, and text content.
# vidyard
