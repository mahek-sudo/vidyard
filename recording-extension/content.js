/**
 * Content Script - injected into every page.
 * Captures user interactions, extracts element metadata and DOM paths,
 * then sends step events to the background service worker.
 */

(function () {
  'use strict';

  let isRecording = false;
  let lastScrollTime = 0;
  let lastScrollTarget = null;
  let typingTimer = null;
  let pendingTypeText = '';
  let pendingTypeElement = null;
  let episodeStartTime = null;

  // ─── Helpers ──────────────────────────────────────────────────────────────

  function getCssSelector(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return '';
    if (el === document.body) return 'body';

    const parts = [];
    let current = el;
    while (current && current !== document.body && current.nodeType === Node.ELEMENT_NODE) {
      let selector = current.tagName.toLowerCase();
      if (current.id) {
        selector += `#${CSS.escape(current.id)}`;
        parts.unshift(selector);
        break;
      } else {
        const siblings = Array.from(current.parentNode?.children || []);
        const sameTag = siblings.filter(s => s.tagName === current.tagName);
        if (sameTag.length > 1) {
          const idx = sameTag.indexOf(current) + 1;
          selector += `:nth-of-type(${idx})`;
        }
      }
      parts.unshift(selector);
      current = current.parentElement;
    }
    return parts.join(' > ');
  }

  function getXPath(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return '';
    if (el.id) return `//*[@id="${el.id}"]`;

    const parts = [];
    let current = el;
    while (current && current.nodeType === Node.ELEMENT_NODE) {
      const tag = current.tagName.toLowerCase();
      const siblings = Array.from(current.parentNode?.childNodes || [])
        .filter(n => n.nodeName === current.nodeName);
      const idx = siblings.length > 1 ? `[${siblings.indexOf(current) + 1}]` : '';
      parts.unshift(`${tag}${idx}`);
      current = current.parentElement;
    }
    return '/' + parts.join('/');
  }

  function getElementType(el) {
    if (!el) return 'other';
    const tag = el.tagName?.toLowerCase() || '';
    const role = el.getAttribute?.('role') || '';
    const type = (el.getAttribute?.('type') || '').toLowerCase();

    if (tag === 'button' || role === 'button') return 'button';
    if (tag === 'a') return 'link';
    if (tag === 'input') {
      if (['checkbox', 'radio'].includes(type)) return 'checkbox';
      return 'input';
    }
    if (tag === 'textarea') return 'input';
    if (tag === 'select' || role === 'listbox' || role === 'combobox') return 'dropdown';
    if (tag === 'table') return 'table';
    if (['th', 'td', 'tr'].includes(tag)) return 'table';
    if (['nav', 'menu'].includes(tag) || role === 'navigation' || role === 'menu') return 'menu';
    if (['div', 'section', 'article', 'main'].includes(tag)) return 'other';
    if (['span', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'label'].includes(tag)) return 'text';
    if (tag === 'img' || tag === 'svg' || tag === 'i') return 'icon';
    if (role === 'tab') return 'tab';
    return 'other';
  }

  function getVisibleText(el) {
    if (!el) return '';
    const text = (
      el.getAttribute?.('aria-label') ||
      el.getAttribute?.('title') ||
      el.getAttribute?.('placeholder') ||
      el.textContent ||
      el.value ||
      ''
    ).trim();
    return text.substring(0, 200);
  }

  function getBoundingBox(el) {
    if (!el) return [0, 0, 0, 0];
    const r = el.getBoundingClientRect();
    return [
      Math.round(r.left + window.scrollX),
      Math.round(r.top + window.scrollY),
      Math.round(r.width),
      Math.round(r.height)
    ];
  }

  function buildElementMeta(el, elementId) {
    return {
      element_id: elementId,
      element_type: getElementType(el),
      bbox: getBoundingBox(el),
      text: getVisibleText(el),
      css_selector: getCssSelector(el),
      xpath: getXPath(el),
      tag: el?.tagName?.toLowerCase() || '',
      attributes: getKeyAttributes(el)
    };
  }

  function getKeyAttributes(el) {
    if (!el) return {};
    const attrs = {};
    const keys = ['id', 'name', 'class', 'href', 'src', 'type', 'role',
      'aria-label', 'aria-describedby', 'data-testid', 'data-id', 'placeholder'];
    for (const k of keys) {
      const v = el.getAttribute?.(k);
      if (v) attrs[k] = v.substring(0, 200);
    }
    return attrs;
  }

  function sendStep(actionType, actionDescription, el, extra = {}) {
    if (!isRecording) return;
    const elementId = `el_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const elementMeta = buildElementMeta(el, elementId);
    chrome.runtime.sendMessage({
      type: 'RECORD_STEP',
      payload: {
        action_type: actionType,
        action_description: actionDescription,
        url: window.location.href,
        page_title: document.title,
        interacted_element_id: elementId,
        element: elementMeta,
        scroll_x: window.scrollX,
        scroll_y: window.scrollY,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        ...extra
      }
    });
  }

  // ─── Event Listeners ──────────────────────────────────────────────────────

  function onMouseClick(e) {
    if (!isRecording) return;
    const el = e.target;
    const tag = el?.tagName?.toLowerCase() || '';
    // Ignore clicks on select — handled by onchange
    if (tag === 'select') return;

    const text = getVisibleText(el);
    const desc = text
      ? `Click on ${getElementType(el)} "${text.substring(0, 60)}"`
      : `Click on ${getElementType(el)} (${tag})`;

    sendStep('click', desc, el, {
      click_x: e.clientX + window.scrollX,
      click_y: e.clientY + window.scrollY
    });
  }

  function onInput(e) {
    if (!isRecording) return;
    const el = e.target;
    const tag = el?.tagName?.toLowerCase() || '';
    if (!['input', 'textarea'].includes(tag) && el.contentEditable !== 'true') return;

    pendingTypeText = el.value || el.textContent || '';
    pendingTypeElement = el;

    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => {
      const desc = `Type "${pendingTypeText.substring(0, 60)}" into ${getElementType(pendingTypeElement)}`;
      sendStep('type', desc, pendingTypeElement, { typed_text: pendingTypeText });
      pendingTypeText = '';
      pendingTypeElement = null;
    }, 600);
  }

  function onScroll(e) {
    if (!isRecording) return;
    const now = Date.now();
    // Debounce: emit at most one scroll event per 800ms per target
    if (now - lastScrollTime < 800 && e.target === lastScrollTarget) return;
    lastScrollTime = now;
    lastScrollTarget = e.target;

    const el = e.target === document ? document.documentElement : e.target;
    sendStep('scroll', `Scroll on ${getElementType(el)}`, el, {
      scroll_x: window.scrollX,
      scroll_y: window.scrollY
    });
  }

  function onChange(e) {
    if (!isRecording) return;
    const el = e.target;
    const tag = el?.tagName?.toLowerCase() || '';
    if (tag === 'select') {
      const selected = el.options[el.selectedIndex]?.text || el.value;
      sendStep('select', `Select "${selected}" from dropdown`, el, { selected_value: el.value });
    } else if (el.type === 'checkbox' || el.type === 'radio') {
      const state = el.checked ? 'check' : 'uncheck';
      sendStep('click', `${state} ${getElementType(el)} "${getVisibleText(el)}"`, el);
    }
  }

  function onKeyDown(e) {
    if (!isRecording) return;
    // Capture Enter/Tab as discrete type completions
    if (['Enter', 'Tab'].includes(e.key) && pendingTypeElement) {
      clearTimeout(typingTimer);
      const desc = `Type "${pendingTypeText.substring(0, 60)}" into ${getElementType(pendingTypeElement)}`;
      sendStep('type', desc, pendingTypeElement, { typed_text: pendingTypeText });
      pendingTypeText = '';
      pendingTypeElement = null;
    }
  }

  function onMouseOver(e) {
    if (!isRecording) return;
    // Only track hover on interactive elements with tooltips/aria-labels
    const el = e.target;
    const ariaLabel = el.getAttribute?.('aria-label');
    const title = el.getAttribute?.('title');
    if (!ariaLabel && !title) return;
    const label = (ariaLabel || title || '').substring(0, 60);
    // Debounce hovers heavily
    if (el._hoverSent) return;
    el._hoverSent = true;
    setTimeout(() => { el._hoverSent = false; }, 2000);
    sendStep('hover', `Hover on "${label}"`, el);
  }

  function attachListeners() {
    document.addEventListener('click', onMouseClick, true);
    document.addEventListener('input', onInput, true);
    document.addEventListener('scroll', onScroll, true);
    document.addEventListener('change', onChange, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('mouseover', onMouseOver, true);
  }

  function detachListeners() {
    document.removeEventListener('click', onMouseClick, true);
    document.removeEventListener('input', onInput, true);
    document.removeEventListener('scroll', onScroll, true);
    document.removeEventListener('change', onChange, true);
    document.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('mouseover', onMouseOver, true);
  }

  // ─── Message Handler ──────────────────────────────────────────────────────

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'START_RECORDING') {
      isRecording = true;
      episodeStartTime = msg.startTime;
      attachListeners();
      // Emit a navigate step for the initial page load
      sendStep('navigate', `Navigate to ${window.location.href}`, document.documentElement);
    } else if (msg.type === 'STOP_RECORDING') {
      isRecording = false;
      detachListeners();
      clearTimeout(typingTimer);
    } else if (msg.type === 'IS_RECORDING') {
      // Sync state when content script (re)loads in a new tab mid-session
      return Promise.resolve({ recording: isRecording });
    }
  });

  // On content script load, ask background if we should be recording
  chrome.runtime.sendMessage({ type: 'GET_RECORDING_STATE' }, (resp) => {
    if (resp?.isRecording) {
      isRecording = true;
      episodeStartTime = resp.startTime;
      attachListeners();
      sendStep('navigate', `Navigate to ${window.location.href}`, document.documentElement);
    }
  });
})();
