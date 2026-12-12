import {INTERACTION_LIMITS} from '../../config/appConfig';

// 必须在页面脚本前安装。运行在 sandbox iframe 内，DOM 引用只属于最近一次观察。
const driver = String.raw`
(() => {
  const limits = ${JSON.stringify(INTERACTION_LIMITS)};
  let last;
  let pending;
  function release() {
    last = undefined;
    clearTimeout(pending);
  }
  for (const event of ['pointerdown', 'keydown']) {
    window.addEventListener(event, e => {
      if (e.isTrusted) {
        release();
        parent.postMessage('takeover', '*');
      }
    }, true);
  }

  function visible(el) {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight &&
      rect.right > 0 && rect.left < innerWidth && style.visibility === 'visible' &&
      style.opacity !== '0' && !el.closest('[hidden],[inert],[aria-hidden="true"]');
  }
  const label = value => (value || '').trim().slice(0, limits.maxLabel);
  function describe(el, index) {
    const control = {
      ref: index + 1,
      name: label(el.getAttribute('aria-label') || el.labels?.[0]?.innerText ||
        (el.tagName === 'BUTTON' ? el.innerText : el.placeholder || el.name || el.id)),
      type: el.type || el.localName,
      disabled: el.matches(':disabled,[aria-disabled="true"]') || !!el.readOnly
    };
    if (el.matches('input,textarea,select')) control.value = label(el.value);
    if (el.matches('select')) control.options = Array.from(el.options).slice(0, limits.maxOptions).map(o => label(o.label));
    if (el.matches('input[type=checkbox],input[type=radio]')) control.checked = el.checked;
    if (el.hasAttribute('aria-pressed')) control.checked = el.getAttribute('aria-pressed') === 'true';
    return control;
  }
  function snapshot() {
    const elements = Array.from(document.querySelectorAll('button,input:not([type=password]):not([type=file]),textarea,select'))
      .filter(visible).slice(0, limits.maxControls);
    const controls = [];
    let remaining = limits.maxMessage - limits.maxText * 2 - 256;
    for (const element of elements) {
      const control = describe(element, controls.length);
      remaining -= JSON.stringify(control).length + 1;
      if (remaining < 0) break;
      controls.push(control);
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let text = '';
    while (walker.nextNode() && text.length < limits.maxText) {
      const node = walker.currentNode;
      if (node.textContent.trim() && !node.parentElement.closest('script,style,select,textarea') && visible(node.parentElement)) {
        text += node.textContent.trim() + '\n';
      }
    }
    const data = {text: text.slice(0, limits.maxText), controls};
    return {elements, data, key: JSON.stringify([scrollX, scrollY, data])};
  }
  function apply(action, before) {
    if (!last || action.version !== last.version || before.key !== last.key) return 'stale';
    if (action.action === 'up' || action.action === 'down') {
      window.scrollBy({top: (action.action === 'up' ? -1 : 1) * innerHeight * 0.8, behavior:'instant'});
      return;
    }
    const index = action.ref - 1;
    const el = before.elements[index];
    if (!el || el !== last.elements[index] || before.data.controls[index]?.disabled !== false) return 'stale';
    const rect = el.getBoundingClientRect();
    const hit = document.elementFromPoint((Math.max(0,rect.left)+Math.min(innerWidth,rect.right))/2,
      (Math.max(0,rect.top)+Math.min(innerHeight,rect.bottom))/2);
    if (!el.contains(hit)) return 'unavailable';
    if (action.action === 'click') {
      el.click();
      return;
    }
    if (action.action === 'select' && el.matches('select')) {
      const option = Array.from(el.options).find(o => !o.matches(':disabled') && o.label.trim() === action.value);
      if (!option) return 'unavailable';
      el.selectedIndex = option.index;
    } else if (action.action === 'fill' && el.matches('textarea,input:is([type=text],[type=search],[type=email],[type=number],[type=tel],[type=url],:not([type]))')) {
      el.value = action.value;
    } else return 'unavailable';
    el.dispatchEvent(new Event('input', {bubbles:true}));
    el.dispatchEvent(new Event('change', {bubbles:true}));
  }
  window.addEventListener('message', event => {
    if (event.source !== parent) return;
    const {version, action} = event.data;
    if (!version) return release();
    const before = snapshot();
    const observe = !action || action.action === 'observe';
    const status = observe ? 'observed' : apply(action, before);
    release();
    const started = performance.now();
    function report() {
      const current = snapshot();
      const changed = current.key !== before.key;
      if (!status && !changed && performance.now() - started < limits.waitMs) {
        pending = setTimeout(report, limits.settleMs);
        return;
      }
      last = {...current, version};
      const result = status || (changed ? 'changed' : 'unconfirmed');
      parent.postMessage({version, ...current.data, result}, '*');
    }
    pending = setTimeout(report, action ? limits.settleMs : 0);
  });
  window.addEventListener('DOMContentLoaded', () => parent.postMessage('ready', '*'));
})();
`;

export function pageDocument(content: string) {
  const source =
    '<!doctype html><meta charset="utf-8"><script>' +
    driver +
    '</script>' +
    content;
  const escaped = source.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  return `<!doctype html>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'">
<style>body{margin:0}iframe{width:100%;height:100%;position:fixed;border:0}</style>
<script>
window.addEventListener('message', event => {
  if (event.source !== document.querySelector('iframe')?.contentWindow) return;
  const message = JSON.stringify(event.data);
  if (message && message.length <= ${INTERACTION_LIMITS.maxMessage}) window.ReactNativeWebView.postMessage(message);
});
</script>
<iframe sandbox="allow-scripts" srcdoc="${escaped}"></iframe>`;
}
