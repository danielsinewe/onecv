import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { JSDOM } from 'jsdom';
const source = readFileSync(new URL('../datafast-replay.js', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { fileName: 'replay.ts', compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const url = 'https://1cv.app/';
const scriptUrl = new URL('/_datafast/recording/js/recorder.js', url).href;
const config = { replay: { sampleRate: 100, excludedPaths: [], maskAllText: false } };
const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture(href = url) {
  const w = new JSDOM(`<html lang="en"><head><meta content="HeadSecret"><style>.secret{background:url(Secret)}</style></head><body><aside><form><input><button>Profile</button></form></aside><main><section id="how-it-works" data-datafast-public-guide=""><h1>Static docs</h1><p>Static words</p></section></main><footer><button id="preferences">Settings</button></footer></body></html>`, { url: href, pretendToBeVisual: true, runScripts: 'outside-only' }).window;
  w.eval(`var exports = {}; ${code}; window.api = exports;`);
  const api = w.api, events = [], starts = [];
  let active = false, allowed = true, nativeRefusal = false;
  const scope = w.document.querySelector('section');
  scope.getClientRects = () => [{ width: 300, height: 200 }];
  const cleanup = api.mountDatafastGuide(scope);
  const preferences = w.document.querySelector('#preferences');
  api.registerDatafastReplayControl(preferences);
  const handle = { isActive: () => active, updateConfig: value => events.push(value ? 'config' : 'clear'), start: () => { events.push('restart'); active = !nativeRefusal; }, stop: () => { events.push('stop'); active = false; } };
  const prepare = (visitorId = 'visitor') => api.prepareDatafastReplayPageview({ websiteId: 'site', visitorId, sessionId: 'session', expiresAt: Date.now() + 60_000, valid: () => allowed });
  const load = () => {
    const script = w.document.querySelector(`script[src="${scriptUrl}"]`);
    assert.ok(script, 'only the exact same-origin relay script');
    assert.equal(script.integrity, 'sha384-6OHbTJ8ZCm1r3cpNJwyLULKob2saRicJKOpDpg3hXluvaWFxqQq2v0ccHOIWxkkO');
    assert.equal(script.crossOrigin, 'anonymous'); assert.equal(script.referrerPolicy, 'no-referrer');
    w.datafastRecorder = { start: options => { starts.push(options); active = !nativeRefusal; return handle; } };
    script.onload();
  };
  const start = () => { prepare()(config); api.startDatafastReplay(true); load(); assert.equal(api.datafastReplayState(), 'active'); };
  return { w, api, scope, preferences, events, starts, prepare, load, start, revoke: () => { allowed = false; }, refuse: () => { nativeRefusal = true; }, close: () => { cleanup(); w.close(); } };
}
function check(name, run) { test(name, async () => { const f = fixture(); try { await run(f); } finally { f.close(); } }); }
check('no script or recording before a separate trusted activation', f => {
  f.prepare()(config); assert.equal(f.w.document.scripts.length, 0); f.api.startDatafastReplay(false); assert.equal(f.w.document.scripts.length, 0);
});
check('original eligible config forces masking and exact identity and recording relay', f => {
  f.start(); const options = f.starts[0];
  assert.equal(options.config.maskAllText, true);
  assert.equal(options.endpoint, new URL('/_datafast/recording/api/replay', url).href);
  assert.equal(options.getVisitorId(), 'visitor'); assert.equal(options.getSessionId(), 'session');
  for (const selector of ['head', 'aside', 'footer']) assert.ok(f.w.document.querySelector(selector).hasAttribute('data-df-block'));
});
check('early action stays off; original grant publishes readiness and needs a fresh action', f => {
  const receive = f.prepare(); let publications = 0;
  const unsubscribe = f.api.subscribeDatafastReplay(() => publications++);
  assert.equal(f.api.datafastReplayCanStart(), false);
  f.api.startDatafastReplay(false); f.api.startDatafastReplay(true);
  assert.equal(f.api.datafastReplayState(), 'off'); assert.equal(f.w.document.scripts.length, 0);
  receive(config); assert.equal(f.api.datafastReplayCanStart(), true);
  assert.ok(publications > 0); assert.equal(f.w.document.scripts.length, 0);
  f.api.startDatafastReplay(true); f.load(); assert.equal(f.api.datafastReplayState(), 'active');
  unsubscribe();
});
check('native handle restart binds getters to the current context and new guard', f => {
  f.start(); const getter = f.starts[0].getVisitorId;
  f.api.stopDatafastReplay(false); f.api.startDatafastReplay(true);
  assert.equal(f.starts.length, 1); assert.equal(getter(), 'visitor'); assert.ok(f.events.includes('restart'));
  f.scope.setAttribute('data-secret', 'FastSecret');
  assert.throws(getter, /no longer permitted/); assert.equal(f.api.datafastReplayState(), 'off');
});
check('restart with a different context object and same original IDs uses live binding', f => {
  f.start(); f.api.stopDatafastReplay(); f.prepare()(config); f.api.startDatafastReplay(true);
  assert.equal(f.starts.length, 1); assert.equal(f.starts[0].getVisitorId(), 'visitor');
});
check('identity change refuses native handle reuse', f => {
  f.start(); f.api.stopDatafastReplay(); f.prepare('different')(config); f.api.startDatafastReplay(true);
  assert.equal(f.api.datafastReplayState(), 'unavailable'); assert.throws(f.starts[0].getVisitorId, /no longer permitted/);
});
check('prefilled values fail before any recorder load', f => {
  f.w.document.querySelector('input').value = 'PrivateSecret'; f.prepare()(config); f.api.startDatafastReplay(true);
  assert.equal(f.w.document.scripts.length, 0);
});
for (const name of ['pointerdown', 'focusin', 'keydown', 'beforeinput', 'input', 'paste', 'drop', 'submit']) {
  check(`private ${name} veto runs in capture before native handlers`, f => {
    f.start(); let stateAtHandler;
    const input = f.w.document.querySelector('input');
    input.addEventListener(name, () => { stateAtHandler = f.api.datafastReplayState(); });
    input.dispatchEvent(new f.w.Event(name, { bubbles: true }));
    assert.equal(stateAtHandler, 'off'); assert.throws(f.starts[0].getVisitorId, /no longer permitted/);
    f.prepare()(config); f.api.startDatafastReplay(true); assert.notEqual(f.api.datafastReplayState(), 'active');
  });
}
check('registered preference controls remain usable while recording', async f => {
  f.start(); f.preferences.dispatchEvent(new f.w.Event('pointerdown', { bubbles: true }));
  f.preferences.dispatchEvent(new f.w.Event('focusin', { bubbles: true }));
  f.preferences.textContent = 'New settings state'; await tick();
  assert.equal(f.api.datafastReplayState(), 'active');
});
check('new empty editable surfaces are drained before native dispatch', f => {
  f.start(); f.w.document.querySelector('aside').append(f.w.document.createElement('input'));
  assert.throws(f.starts[0].getVisitorId, /no longer permitted/);
});
check('direct submission before Start burns eligibility without reading values', f => {
  f.prepare()(config); f.w.document.querySelector('form').dispatchEvent(new f.w.Event('submit', { bubbles: true }));
  f.api.startDatafastReplay(true); assert.equal(f.w.document.scripts.length, 0);
});
check('unblocked comments fail audit; blocked head comments stay excluded', f => {
  f.w.document.head.append(f.w.document.createComment('HeadSecret'));
  f.scope.append(f.w.document.createComment('CommentSecret'));
  f.prepare()(config); f.api.startDatafastReplay(true); assert.equal(f.w.document.scripts.length, 0);
});
check('strict placeholder class values fail before native snapshot', f => {
  f.w.document.querySelector('aside').className = 'ClassSecret'; f.prepare()(config); f.api.startDatafastReplay(true);
  assert.equal(f.w.document.scripts.length, 0);
});
check('ancestor attribute and style secrets fail before script bootstrap', f => {
  f.w.document.querySelector('main').setAttribute('data-secret', 'AncestorSecret');
  f.prepare()(config); f.api.startDatafastReplay(true); assert.equal(f.w.document.scripts.length, 0);
});
check('late comments and class mutations are drained before dispatch', f => {
  f.start(); f.scope.append(f.w.document.createComment('FastCommentSecret'));
  assert.throws(f.starts[0].getVisitorId, /no longer permitted/);
});
check('fresh shadow attachment with no light DOM mutation blocks upload', f => {
  f.start(); f.w.document.querySelector('aside').attachShadow({ mode: 'open' }).innerHTML = '<p>ShadowSecret</p>';
  assert.throws(f.starts[0].getVisitorId, /no longer permitted/);
});
check('detached shadow host in a blocked branch blocks immediate upload', f => {
  const host = f.w.document.createElement('span'); f.w.document.querySelector('aside').append(host);
  f.start(); host.attachShadow({ mode: 'open' }).innerHTML = '<p>DetachedSecret</p>'; host.remove();
  assert.throws(f.starts[0].getVisitorId, /no longer permitted/);
});
check('initial shadow roots fail before bootstrap', f => {
  f.w.document.querySelector('aside').attachShadow({ mode: 'open' }); f.prepare()(config); f.api.startDatafastReplay(true);
  assert.equal(f.w.document.scripts.length, 0);
});
check('hiding discards original context and delayed response without automatic restart', f => {
  const receive = f.prepare(); f.api.startDatafastReplay(true);
  Object.defineProperty(f.w.document, 'visibilityState', { configurable: true, value: 'hidden' }); f.w.document.dispatchEvent(new f.w.Event('visibilitychange'));
  receive(config); Object.defineProperty(f.w.document, 'visibilityState', { configurable: true, value: 'visible' });
  f.api.startDatafastReplay(true); assert.equal(f.w.document.scripts.length, 0);
});
check('consent withdrawal nulls native configuration before stop and getter throws', f => {
  f.start(); f.revoke(); f.w.dispatchEvent(new f.w.Event('datafast-replay-revoke'));
  assert.deepEqual(f.events.slice(-2), ['clear', 'stop']); assert.throws(f.starts[0].getVisitorId, /no longer permitted/);
});
check('programmatic URL changes veto getter without application history overrides', f => {
  const push = f.w.history.pushState; f.start(); assert.equal(f.w.history.pushState, push);
  f.w.history.replaceState({}, '', '/private?token=PrivateSecret'); assert.throws(f.starts[0].getVisitorId, /no longer permitted/);
});
check('terminal routing events prevent regrant even on a return to the same URL', f => {
  f.start(); f.w.dispatchEvent(new f.w.PopStateEvent('popstate')); f.prepare()(config); f.api.startDatafastReplay(true);
  assert.notEqual(f.api.datafastReplayState(), 'active');
});
check('unknown recorders and SRI/script failures remain unavailable', f => {
  f.prepare()(config); f.w.datafastRecorder = {}; f.api.startDatafastReplay(true); assert.equal(f.w.document.scripts.length, 0);
});
check('script failure clears callbacks and buffered permission', f => {
  f.prepare()(config); f.api.startDatafastReplay(true); const script = f.w.document.scripts[0]; script.onerror();
  assert.equal(script.onload, null); assert.equal(f.api.datafastReplayState(), 'unavailable');
});
check('native sampling or exclusions refusal remains unavailable', f => {
  f.prepare()(config); f.api.startDatafastReplay(true); f.refuse(); f.load(); assert.equal(f.api.datafastReplayState(), 'unavailable');
});
check('malformed provider config never loads a script', f => {
  for (const body of [null, {}, { replay: { sampleRate: 0, excludedPaths: [] } }, { replay: { sampleRate: 101, excludedPaths: [] } }, { replay: { enabled: false, sampleRate: 100, excludedPaths: [] } }, { replay: { sampleRate: 100, excludedPaths: ['/private?Secret'] } }]) {
    f.prepare()(body); f.api.startDatafastReplay(true); assert.equal(f.w.document.scripts.length, 0);
  }
});
check('scope cleanup rejects stale callbacks and does not synthesize pageviews', f => {
  const receive = f.prepare(); f.api.mountDatafastGuide(f.scope)(); receive(config); f.api.startDatafastReplay(true);
  assert.equal(f.w.document.scripts.length, 0); assert.equal(f.starts.length, 0);
});
check('hidden or nonrendered scope is never recorded', f => {
  f.scope.getClientRects = () => []; f.prepare()(config); f.api.startDatafastReplay(true); assert.equal(f.w.document.scripts.length, 0);
});
test('only the exact clean production URL establishes context', () => {
  for (const href of [url + '?x=Secret', url + '#Secret', url.replace('https:', 'http:'), url.replace('://', '://user:Secret@'), url.replace('://', '://www.')]) {
    const f = fixture(href); try { f.prepare()(config); f.api.startDatafastReplay(true); assert.equal(f.w.document.scripts.length, 0); } finally { f.close(); }
  }
});

test('actual homepage bootstrap registers scope and original observer before sending and keeps settings usable', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const w = new JSDOM(html, { url, pretendToBeVisual: true, runScripts: 'outside-only' }).window;
  w.eval(`var exports = {}; ${code}; window.api = exports;`);
  const api = w.api;
  const scope = w.document.querySelector('#how-it-works'); scope.getClientRects = () => [{ width: 300, height: 200 }];
  let observer, receive, sends = 0;
  const sender = {
    dataFastConsentEvent: 'fixture-consent', getDataFastChoice: () => ({ allowed: true, expiresAt: 9999999999999 }), hasDataFastConsent: () => true,
    setDataFastChoice: () => {}, captureDataFastGoal: () => {},
    subscribeDatafastReplayPageviews: callback => { observer = callback; return () => {}; },
    mountDataFast: () => {
      sends++;
      receive = observer({ websiteId: 'site', visitorId: 'visitor', sessionId: 'session', expiresAt: Date.now() + 60_000, valid: () => true });
    },
  };
  const modules = {
    './datafast-replay.js': api, './datafast-client.js': sender,
    './launch-events.js': { createLaunchTracker: () => () => false },
    './public-ahrefs.js': { createPublicAhrefs: () => ({ choice: () => 'granted', sync: () => {}, setChoice: () => {} }) },
  };
  w.localStorage.setItem('onecv_google_analytics_consent', 'granted');
  const analytics = ts.transpileModule(readFileSync(new URL('../analytics.js', import.meta.url), 'utf8'), { fileName: 'analytics.ts', compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  w.modules = modules;
  try {
    w.eval(`var exports = {}; var require = key => window.modules[key]; ${analytics}`);
    w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
    assert.equal(sends, 1); assert.equal(api.datafastReplayCanStart(), false);
    assert.equal(w.document.querySelector('[data-replay-start]').disabled, true);
    receive(config); assert.equal(api.datafastReplayCanStart(), true);
    assert.equal(w.document.querySelector('[data-replay-start]').disabled, false);
    api.startDatafastReplay(true);
    const script = w.document.querySelector(`script[src="${scriptUrl}"]`); assert.ok(script);
    let active = true;
    w.datafastRecorder = { start: () => ({ isActive: () => active, updateConfig: () => {}, stop: () => { active = false; }, start: () => { active = true; } }) };
    script.onload(); assert.equal(api.datafastReplayState(), 'active', 'real homepage classes and attributes pass the strict audit');
    w.document.querySelector('[data-analytics-settings]').dispatchEvent(new w.Event('pointerdown', { bubbles: true }));
    assert.equal(api.datafastReplayState(), 'active');
    assert.equal(sends, 1);
  } finally { api.stopDatafastReplay(); w.close(); }
});

check('preexisting relative recorder scripts are an unknown-owner conflict', f => {
  f.prepare()(config); const script = f.w.document.createElement('script'); script.src = '/_datafast/recording/js/recorder.js'; f.w.document.head.append(script);
  f.api.startDatafastReplay(true); assert.equal(f.w.document.scripts.length, 1); assert.equal(f.api.datafastReplayState(), 'unavailable');
});

for (const placement of ['scope', 'blocked root']) {
  for (const [namespace, name] of [
    ['http://www.w3.org/1999/xhtml', 'private-customer-alice'],
    ['http://www.w3.org/1999/xhtml', 'unknown'],
    ['urn:private-customer-alice', 'div'],
    ['http://www.w3.org/2000/svg', 'private-customer-alice'],
    ['http://www.w3.org/2000/svg', 'div'],
    ['http://www.w3.org/1999/xhtml', 'svg'],
  ]) check('unreviewed retained name or namespace before activation: '+placement+' '+namespace+' '+name, f => {
    const node = f.w.document.createElementNS(namespace, name);
    (placement === 'scope' ? f.scope : f.w.document.body).append(node);
    f.prepare()(config); f.api.startDatafastReplay(true);
    assert.equal(f.w.document.scripts.length, 0);
    assert.equal(f.api.datafastReplayState(), 'unavailable');
  });
}
check('initial constructed document stylesheet prevents recorder bootstrap', f => {
  f.w.document.adoptedStyleSheets = [new f.w.CSSStyleSheet()];
  f.prepare()(config); f.api.startDatafastReplay(true);
  assert.equal(f.w.document.scripts.length, 0);
  assert.equal(f.api.datafastReplayState(), 'unavailable');
});
check('late constructed document stylesheet vetoes dispatch without a DOM mutation', f => {
  f.start();
  const observer = new f.w.MutationObserver(() => {});
  observer.observe(f.w.document, { subtree: true, childList: true, attributes: true, characterData: true });
  f.w.document.adoptedStyleSheets = [new f.w.CSSStyleSheet()];
  assert.equal(observer.takeRecords().length, 0);
  observer.disconnect();
  assert.throws(() => f.starts[0].getVisitorId(), /no longer permitted/);
  assert.equal(f.api.datafastReplayState(), 'off');
});

for (const stage of ['grant', 'loading', 'active']) {
  for (const change of ['remove', 'remove-restore', 'add']) check('marker mutation vetoes '+stage+' '+change, f => {
    f.w.document.head.setAttribute('data-df-block', '');
    f.prepare()(config);
    if (stage !== 'grant') f.api.startDatafastReplay(true);
    if (stage === 'active') f.load();
    const target = change === 'add' ? f.w.document.querySelector('[data-datafast-public-guide]') : f.w.document.head;
    if (change !== 'add') {
      target.removeAttribute('data-df-block');
      if (change === 'remove-restore') target.setAttribute('data-df-block', '');
    } else target.setAttribute('data-df-block', '');
    if (stage === 'active') assert.throws(() => f.starts[0].getVisitorId());
    else if (stage === 'loading') {
      const script = Array.from(f.w.document.scripts).find(script => script.src.includes('/recording/js/recorder.js'));
      if (script?.onload) f.load();
    } else f.api.startDatafastReplay(true);
    assert.notEqual(f.api.datafastReplayState(), 'active');
    if (stage !== 'active') assert.equal(f.starts.length, 0);
  });
}
for (const change of ['remove', 'replace', 'src', 'integrity', 'crossOrigin', 'referrerPolicy']) check('owned pending script pin rejects '+change, f => {
  f.prepare()(config); f.api.startDatafastReplay(true);
  const script = Array.from(f.w.document.scripts).find(script => script.src.includes('/recording/js/recorder.js'));
  const loaded = script.onload;
  if (change === 'remove') script.remove();
  else if (change === 'replace') script.replaceWith(script.cloneNode());
  else script[change] = change === 'src' ? 'https://invalid.example/recorder.js' : 'tampered';
  let starts = 0;
  f.w.datafastRecorder = { start() { starts++; throw Error('Must not start'); } };
  loaded();
  assert.equal(starts, 0); assert.equal(f.api.datafastReplayState(), 'unavailable');
});
check('saved onload callback after Stop never revives or publishes ready', f => {
  f.prepare()(config); f.api.startDatafastReplay(true);
  const script = Array.from(f.w.document.scripts).find(script => script.src.includes('/recording/js/recorder.js'));
  const loaded = script.onload; f.api.stopDatafastReplay(false);
  f.w.datafastRecorder = { start() { throw Error('Must not start'); } };
  loaded(); assert.equal(f.api.datafastReplayState(), 'off'); assert.equal(f.starts.length, 0);
});
check('loaded owned script pin stays required at dispatch', f => {
  f.prepare()(config); f.api.startDatafastReplay(true); f.load();
  Array.from(f.w.document.scripts).find(script => script.src.includes('/recording/js/recorder.js')).remove();
  assert.throws(() => f.starts[0].getVisitorId());
});

for (const change of ['src', 'integrity', 'crossOrigin', 'referrerPolicy', 'remove-restore']) check('pending script history rejects transient '+change, f => {
  f.prepare()(config); f.api.startDatafastReplay(true);
  const script = Array.from(f.w.document.scripts).find(script => script.src.includes('/recording/js/recorder.js'));
  const loaded = script.onload;
  if (change === 'remove-restore') { script.remove(); f.w.document.head.append(script); }
  else { const attribute = change.toLowerCase(), original = script.getAttribute(attribute); script.setAttribute(attribute, change === 'src' ? 'https://invalid.example/recorder.js' : 'tampered'); if (original === null) script.removeAttribute(attribute); else script.setAttribute(attribute, original); }
  let starts = 0;
  f.w.datafastRecorder = { start() { starts++; throw Error('Must not start'); } };
  loaded(); assert.equal(starts, 0); assert.equal(f.api.datafastReplayState(), 'unavailable');
});
