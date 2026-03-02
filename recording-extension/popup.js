'use strict';

// ─── DOM refs ──────────────────────────────────────────────────────────────
const setupPanel     = document.getElementById('setupPanel');
const recordingPanel = document.getElementById('recordingPanel');
const exportingPanel = document.getElementById('exportingPanel');
const statusDot      = document.getElementById('statusDot');
const stepCountEl    = document.getElementById('stepCount');

const taskInput        = document.getElementById('taskInput');
const domainSelect     = document.getElementById('domainSelect');
const workflowTypeInput = document.getElementById('workflowTypeInput');
const platformSelect   = document.getElementById('platformSelect');

const startBtn  = document.getElementById('startBtn');
const stopBtn   = document.getElementById('stopBtn');
const discardBtn = document.getElementById('discardBtn');
const addNoteBtn = document.getElementById('addNoteBtn');
const stepNote   = document.getElementById('stepNote');

const activeDomainEl = document.getElementById('activeDomain');
const activeTaskEl   = document.getElementById('activeTask');

// ─── State ─────────────────────────────────────────────────────────────────
let isRecording = false;
let stepCountInterval = null;

// ─── Init ──────────────────────────────────────────────────────────────────
chrome.runtime.sendMessage({ type: 'GET_RECORDING_STATE' }, (resp) => {
  if (resp?.isRecording) {
    showRecordingUI();
  } else {
    showSetupUI();
  }
  refreshStepCount();
});

// ─── UI Helpers ────────────────────────────────────────────────────────────
function showSetupUI() {
  isRecording = false;
  setupPanel.classList.remove('hidden');
  recordingPanel.classList.add('hidden');
  exportingPanel.classList.add('hidden');
  statusDot.classList.remove('active');
  clearInterval(stepCountInterval);
}

function showRecordingUI() {
  isRecording = true;
  setupPanel.classList.add('hidden');
  recordingPanel.classList.remove('hidden');
  exportingPanel.classList.add('hidden');
  statusDot.classList.add('active');

  // Show config summary (read from storage fallback)
  chrome.storage.session.get(['recorderConfig'], (data) => {
    const cfg = data.recorderConfig || {};
    activeDomainEl.textContent = cfg.domain || '—';
    activeTaskEl.textContent   = cfg.taskDescription || '—';
  });

  // Poll step count
  clearInterval(stepCountInterval);
  stepCountInterval = setInterval(refreshStepCount, 1000);
}

function showExportingUI() {
  setupPanel.classList.add('hidden');
  recordingPanel.classList.add('hidden');
  exportingPanel.classList.remove('hidden');
  statusDot.classList.remove('active');
  clearInterval(stepCountInterval);
}

function refreshStepCount() {
  chrome.runtime.sendMessage({ type: 'GET_STEP_COUNT' }, (resp) => {
    const n = resp?.count || 0;
    stepCountEl.textContent = `${n} step${n !== 1 ? 's' : ''}`;
  });
}

// ─── Event Handlers ────────────────────────────────────────────────────────
startBtn.addEventListener('click', () => {
  const task = taskInput.value.trim();
  const domain = domainSelect.value;
  const workflowType = workflowTypeInput.value.trim() || null;
  const platform = platformSelect.value;

  const config = {
    taskDescription: task,
    domain,
    workflowType,
    platform,
    screenSize: { width: screen.width, height: screen.height }
  };

  // Persist config so recording panel can display it
  chrome.storage.session.set({ recorderConfig: config });

  chrome.runtime.sendMessage({ type: 'START_RECORDING', config }, (resp) => {
    if (resp?.ok) {
      showRecordingUI();
      activeDomainEl.textContent = domain;
      activeTaskEl.textContent   = task || '(no description)';
    }
  });
});

stopBtn.addEventListener('click', () => {
  showExportingUI();
  // Brief delay to allow final screenshot queue to flush
  setTimeout(() => {
    chrome.runtime.sendMessage({ type: 'EXPORT_SESSION' }, (resp) => {
      if (!resp?.ok) {
        console.error('Export failed:', resp?.error);
        alert(`Export failed: ${resp?.error || 'unknown error'}`);
      }
      showSetupUI();
      stepCountEl.textContent = '0 steps';
    });
  }, 600);
});

discardBtn.addEventListener('click', () => {
  if (!confirm('Discard this recording? All captured data will be lost.')) return;
  chrome.runtime.sendMessage({ type: 'DISCARD_SESSION' }, () => {
    showSetupUI();
    stepCountEl.textContent = '0 steps';
  });
});

addNoteBtn.addEventListener('click', () => {
  const note = stepNote.value.trim();
  if (!note) return;
  // Send an annotation step
  chrome.runtime.sendMessage({
    type: 'RECORD_STEP',
    payload: {
      action_type: 'wait',
      action_description: `[Annotation] ${note}`,
      url: '',
      page_title: '',
      interacted_element_id: null,
      element: null
    }
  });
  stepNote.value = '';
  refreshStepCount();
});

// Allow Enter key in annotation field
stepNote.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    addNoteBtn.click();
  }
});
