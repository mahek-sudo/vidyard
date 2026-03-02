/**
 * Background Service Worker
 * Manages recording sessions, captures screenshots, assembles metadata,
 * and exports ZIP packages in the computer-use dataset format.
 */

'use strict';

// ─── State ────────────────────────────────────────────────────────────────────

let session = null; // active recording session

function defaultSession(config) {
  return {
    sampleId: `sample_${Date.now()}`,
    startTime: Date.now(),
    config,                     // { domain, workflowType, taskDescription, platform }
    steps: [],                  // array of step objects
    screenshots: {},            // stepIndex -> base64 dataURL
    stepCounter: 0,
    screenshotQueue: Promise.resolve()  // serialise screenshot calls
  };
}

// ─── Message Routing ──────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  switch (msg.type) {

    case 'START_RECORDING': {
      session = defaultSession(msg.config);
      broadcastToTabs({ type: 'START_RECORDING', startTime: session.startTime });
      sendResponse({ ok: true, sampleId: session.sampleId });
      break;
    }

    case 'STOP_RECORDING': {
      broadcastToTabs({ type: 'STOP_RECORDING' });
      sendResponse({ ok: true });
      break;
    }

    case 'GET_RECORDING_STATE': {
      sendResponse({
        isRecording: session !== null,
        startTime: session?.startTime || null
      });
      break;
    }

    case 'RECORD_STEP': {
      if (!session) break;
      handleStep(msg.payload, sender.tab);
      sendResponse({ ok: true });
      break;
    }

    case 'EXPORT_SESSION': {
      if (!session) { sendResponse({ ok: false, error: 'No active session' }); break; }
      exportSession().then(() => {
        session = null;
        sendResponse({ ok: true });
      }).catch(err => sendResponse({ ok: false, error: err.message }));
      return true; // async
    }

    case 'DISCARD_SESSION': {
      session = null;
      sendResponse({ ok: true });
      break;
    }

    case 'GET_STEP_COUNT': {
      sendResponse({ count: session?.steps.length || 0 });
      break;
    }
  }
  return false;
});

// ─── Step Handling ────────────────────────────────────────────────────────────

function handleStep(payload, tab) {
  const stepIndex = session.stepCounter++;
  const screenshotPath = `screenshots/step_${String(stepIndex + 1).padStart(3, '0')}.jpg`;
  const timestampMs = Date.now() - session.startTime;

  const step = {
    step_id: stepIndex,
    timestamp_ms: timestampMs,
    action_type: payload.action_type,
    action_description: payload.action_description,
    screenshot_path: screenshotPath,
    interacted_element_id: payload.interacted_element_id,
    url: payload.url || tab?.url || '',
    page_title: payload.page_title || tab?.title || '',
    element: payload.element || null,
    scroll_x: payload.scroll_x || 0,
    scroll_y: payload.scroll_y || 0,
    viewport: payload.viewport || null,
    click_x: payload.click_x,
    click_y: payload.click_y,
    typed_text: payload.typed_text,
    selected_value: payload.selected_value
  };

  session.steps.push(step);

  // Queue screenshot capture (serialised to avoid race conditions)
  const tabId = tab?.id;
  session.screenshotQueue = session.screenshotQueue.then(() =>
    captureScreenshot(tabId, stepIndex, screenshotPath)
  );
}

async function captureScreenshot(tabId, stepIndex, screenshotPath) {
  try {
    if (!tabId) return;
    const dataUrl = await chrome.tabs.captureVisibleTab(null, { format: 'jpeg', quality: 85 });
    if (session) {
      session.screenshots[stepIndex] = { dataUrl, path: screenshotPath };
    }
  } catch (err) {
    console.warn('Screenshot capture failed:', err.message);
  }
}

// ─── Broadcast to All Tabs ────────────────────────────────────────────────────

async function broadcastToTabs(msg) {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.id || !tab.url || tab.url.startsWith('chrome://')) continue;
    chrome.tabs.sendMessage(tab.id, msg).catch(() => {});
  }
}

// ─── Export ───────────────────────────────────────────────────────────────────

async function exportSession() {
  const s = session;
  const cfg = s.config;

  // Build episode metadata
  const metadata = {
    sample_id: s.sampleId,
    platform: cfg.platform || 'browser',
    screen_size: cfg.screenSize || { width: 1920, height: 1080 },
    domain: cfg.domain,
    workflow_type: cfg.workflowType || null,
    task_description: cfg.taskDescription || '',
    num_steps: s.steps.length,
    recorded_at: new Date(s.startTime).toISOString(),
    steps: s.steps.map(step => ({
      step_id: step.step_id,
      timestamp_ms: step.timestamp_ms,
      action_type: step.action_type,
      action_description: step.action_description,
      screenshot_path: step.screenshot_path,
      interacted_element_id: step.interacted_element_id,
      url: step.url,
      page_title: step.page_title,
      scroll_x: step.scroll_x,
      scroll_y: step.scroll_y,
      viewport: step.viewport,
      click_x: step.click_x,
      click_y: step.click_y,
      typed_text: step.typed_text,
      selected_value: step.selected_value,
      element: step.element
    }))
  };

  // Build ZIP using JSZip loaded via importScripts
  self.importScripts(chrome.runtime.getURL('lib/jszip.min.js'));
  const zip = new JSZip();

  zip.file('metadata.json', JSON.stringify(metadata, null, 2));

  const screenshotsFolder = zip.folder('screenshots');
  for (const [idx, shot] of Object.entries(s.screenshots)) {
    const filename = `step_${String(Number(idx) + 1).padStart(3, '0')}.jpg`;
    const base64 = shot.dataUrl.replace(/^data:image\/\w+;base64,/, '');
    screenshotsFolder.file(filename, base64, { base64: true });
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 }
  });

  const url = URL.createObjectURL(blob);
  await chrome.downloads.download({
    url,
    filename: `${s.sampleId}.zip`,
    saveAs: true
  });
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
