# Workflow Recorder – Chrome Extension

A lightweight Chrome extension for recording computer-use workflows with full metadata, DOM paths, and per-step screenshots. Exports a ZIP in the `computer-use` dataset format.

---

## Install (Developer Mode)

1. Open Chrome → `chrome://extensions`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked** → select this `recording-extension/` folder
4. The extension icon appears in your toolbar

---

## Usage

1. Click the extension icon to open the popup
2. Fill in:
   - **Task Description** – what workflow you are recording
   - **Domain** – pick from the dropdown (browser or desktop categories)
   - **Workflow Type** – optional free-text label
   - **Platform** – `browser` or `desktop`
3. Click **Start Recording** – every interaction is now captured
4. Browse normally; use **Annotate current step** to add notes at any point
5. Click **Stop & Export** – a ZIP is saved via the browser download dialog

---

## Export Format

```
sample_<id>.zip
├── metadata.json
└── screenshots/
    ├── step_001.jpg
    ├── step_002.jpg
    └── …
```

### `metadata.json` fields

**Episode level**

| Field | Type | Description |
|-------|------|-------------|
| `sample_id` | string | Unique ID for this recording |
| `platform` | enum | `browser` or `desktop` |
| `screen_size` | object | `{ width, height }` |
| `domain` | enum | Domain enum (see spec) |
| `workflow_type` | string | Optional workflow label |
| `task_description` | string | Human-readable goal |
| `num_steps` | int | Total steps captured |
| `recorded_at` | ISO string | Start timestamp |

**Step level** (inside `steps[]`)

| Field | Type | Description |
|-------|------|-------------|
| `step_id` | int | 0-based index |
| `timestamp_ms` | int | Ms from episode start |
| `action_type` | enum | `click`, `type`, `scroll`, `select`, `hover`, `navigate`, `wait`, `drag` |
| `action_description` | string | Human-readable action |
| `screenshot_path` | string | Relative path inside ZIP |
| `interacted_element_id` | string | Unique element ID |
| `url` | string | Page URL |
| `page_title` | string | Page title |
| `scroll_x / scroll_y` | int | Page scroll offset |
| `click_x / click_y` | int | Click coordinates |
| `typed_text` | string | Text typed (if action=type) |

**Element level** (inside each step's `element` object)

| Field | Type | Description |
|-------|------|-------------|
| `element_id` | string | Unique within step |
| `element_type` | enum | `button`, `input`, `link`, `dropdown`, `checkbox`, `menu`, `tab`, `table`, `text`, `icon`, `other` |
| `bbox` | int[4] | `[x, y, width, height]` in page coordinates |
| `text` | string | Visible label / aria-label |
| `css_selector` | string | Full CSS selector path |
| `xpath` | string | XPath |
| `tag` | string | Raw HTML tag |
| `attributes` | object | Key HTML attributes |

---

## What gets captured automatically

- **Clicks** – element, coordinates, bounding box, CSS selector, XPath
- **Typing** – debounced, captures full typed text per input field
- **Scrolls** – debounced (one event per 800 ms per target)
- **Select dropdowns** – selected value and visible text
- **Checkbox / radio** – check/uncheck state
- **Navigation** – each page load emits a `navigate` step
- **Hover** – only on elements with `aria-label` or `title` (to reduce noise)
- **Screenshots** – JPEG captured at every step via `captureVisibleTab`
- **Multi-tab** – all tabs with the extension content script running are tracked

---

## Permissions used

| Permission | Reason |
|------------|--------|
| `tabs` | Query tabs to broadcast start/stop |
| `activeTab` | Screenshot of the current tab |
| `scripting` | Inject content script into new tabs |
| `storage` | Persist session config across popup open/close |
| `downloads` | Save the export ZIP |
| `<all_urls>` | Content script on any site |
