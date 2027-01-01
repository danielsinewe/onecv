'use client';
const startupTimeout = 10_000;
const recorderUrl = 'https://1cv.app/_datafast/recording/js/recorder.js';
let loadedScript;
let trustedRecorder;
const guideUrl = 'https://1cv.app/';
const integrity = 'sha384-6OHbTJ8ZCm1r3cpNJwyLULKob2saRicJKOpDpg3hXluvaWFxqQq2v0ccHOIWxkkO';
let scope;
let generation = 0;
let state = 'off';
let permission = false;
let terminal = false;
let privateObserver;
let privacyRecords;
let drainGuard;
const preferenceControls = new Set();
export function registerDatafastReplayControl(element) {
    preferenceControls.add(element);
    return () => { preferenceControls.delete(element); };
}
let context;
let handle;
let handleIdentity;
let script;
let recorderReady = false;
// Coverage belongs to the original pageview context, including pending startup.
// Mutation history, rather than current closest(), catches remove/restore pairs.
let boundaryGuard;
let boundaryInvalid = false;
function boundaryRecordsUnsafe(records) {
  const owned = script ?? loadedScript;
  return records.some(record => {
    if (record.type === 'attributes') return record.attributeName === 'data-df-block' ||
      (record.target === owned && ['src', 'integrity', 'crossorigin', 'referrerpolicy'].includes(record.attributeName ?? ''));
    return !!owned && Array.from(record.removedNodes).some(node => node === owned || node.contains(owned));
  });
}
function boundaryUnsafe() {
  if (boundaryRecordsUnsafe(boundaryGuard?.takeRecords() ?? [])) boundaryInvalid = true;
  return boundaryInvalid;
}
function watchBoundaries() {
  boundaryGuard?.disconnect();
  boundaryInvalid = false;
  boundaryGuard = new MutationObserver(records => {
    if (boundaryRecordsUnsafe(records)) {
      boundaryInvalid = true;
      stopDatafastReplay();
    }
  });
  boundaryGuard.observe(document.documentElement, {
    attributes: true, attributeFilter: ['data-df-block', 'src', 'integrity', 'crossorigin', 'referrerpolicy'],
    childList: true, subtree: true,
  });
}
function pinnedScript(element) {
  return !!element?.isConnected && element.ownerDocument === document &&
    element.src === recorderUrl && element.integrity === integrity &&
    element.crossOrigin === 'anonymous' && element.referrerPolicy === 'no-referrer';
}

let domGuard;
let startupTimer;
let expiryTimer;
const listeners = new Set();
const publish = (next) => {
    state = next;
    listeners.forEach(listener => listener());
};
export const datafastReplayState = () => state;
export const subscribeDatafastReplay = (listener) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};
export function isDatafastGuideUrl() {
    try {
        return typeof window !== 'undefined' && window.self === window.top && window.location.href === guideUrl;
    }
    catch {
        return false;
    }
}
export function datafastGuideMounted() {
    try {
        return !!scope?.isConnected && window.location.pathname === new URL(guideUrl).pathname;
    }
    catch {
        return false;
    }
}
export function parseDatafastReplayConfig(body) {
    const replay = body?.replay;
    if (!replay ||
        (replay.enabled !== undefined && replay.enabled !== true) ||
        typeof replay.sampleRate !== 'number' ||
        !Number.isFinite(replay.sampleRate) ||
        replay.sampleRate <= 0 ||
        replay.sampleRate > 100 ||
        !Array.isArray(replay.excludedPaths) ||
        replay.excludedPaths.length > 100 ||
        !replay.excludedPaths.every(path => typeof path === 'string' &&
            path.length <= 256 &&
            /^\/[a-zA-Z0-9_/*.-]*$/.test(path)))
        return null;
    return {
        sampleRate: replay.sampleRate,
        excludedPaths: [...replay.excludedPaths],
        maskAllText: true,
    };
}
function valid(allowHidden = false) {
  privacyRecords?.(privateObserver?.takeRecords() ?? []);
    try {
        return (!boundaryUnsafe() &&
            (!recorderReady || (pinnedScript(loadedScript) && window.datafastRecorder === trustedRecorder)) &&
            !!context &&
            !terminal &&
            !!scope?.isConnected &&
            isDatafastGuideUrl() &&
            (allowHidden || document.visibilityState === 'visible') &&
            Date.now() < context.expiresAt &&
            context.valid() &&
            !document.querySelector('[data-df-unmask]') &&
            !hasOpenShadowRoot() &&
            (document.adoptedStyleSheets?.length ?? 0) === 0 &&
            !hasPrivateValue());
    }
    catch {
        return false;
    }
}
/** Invalidate async work before the provider can flush on stop or page exit. */
export function stopDatafastReplay(clearContext = true) {
    generation++;
    if (startupTimer !== undefined)
        clearTimeout(startupTimer);
    startupTimer = undefined;
    domGuard?.disconnect();
    domGuard = undefined;
    permission = false;
    if (clearContext) {
        context = undefined;
        boundaryGuard?.disconnect();
        boundaryGuard = undefined;
    }
    if (clearContext && expiryTimer !== undefined)
        clearTimeout(expiryTimer);
    if (clearContext)
        expiryTimer = undefined;
    if (script) {
        script.onload = null;
        script.onerror = null;
    }
    script = undefined;
    try {
        handle?.updateConfig?.(null);
    }
    catch { /* Optional recorder may fail. */
    }
    finally {
        try {
            handle?.stop();
        }
        catch { /* Optional recorder may fail. */
        }
        finally {
            publish('off');
        }
    }
}
// Placeholder classes survive the native block filter: allow complete reviewed
// class strings, including branch roots, rather than arbitrary token combinations.
const reviewedClasses = new Set(["", "shell nav", "shell hero", "proof", "shell setup-preview", "shell steps", "section-title", "step-grid", "step", "number", "final-cta", "shell footer", "onefooter-root", "analytics-consent"]);
const editableSelector = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
function hasPrivateValue() {
    return [...document.querySelectorAll(editableSelector)].some(element => element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
        ? element.value.length > 0 : element instanceof HTMLSelectElement
        ? element.value.length > 0 : true);
}
function block(element) { if (!element.hasAttribute('data-df-block'))
    element.setAttribute('data-df-block', ''); }
// The native serializer retains raw names even on blocked placeholders.
// Only reviewed page markup and the existing synthetic fixture vocabulary qualify.
const reviewedHtmlTags = new Set('script style html head body main section div h1 h2 h3 p span article aside header footer nav a button form input label figure figcaption img video source track code br'.split(' '));
function reviewedElement(element) {
  if (element.namespaceURI === 'http://www.w3.org/1999/xhtml')
    return reviewedHtmlTags.has(element.localName) && element.tagName === element.localName.toUpperCase();
  // SVG content is blocked at its root; descendants are never serialized.
  return element.namespaceURI === 'http://www.w3.org/2000/svg' &&
    element.localName === 'svg' && element.tagName === 'svg' && element.hasAttribute('data-df-block');
}
function hasOpenShadowRoot() {
    return [document.documentElement, ...document.documentElement.querySelectorAll('*')].some(element => element.shadowRoot !== null);
}
function mutationHasShadowRoot(record) {
    return [...record.addedNodes, ...record.removedNodes].some(node => node instanceof Element &&
        (node.shadowRoot !== null || [...node.querySelectorAll('*')].some(element => element.shadowRoot !== null)));
}
function renderedScope() {
    if (!scope?.isConnected || !scope.getClientRects().length)
        return false;
    for (let element = scope; element; element = element.parentElement) {
        const style = window.getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || style.opacity === '0')
            return false;
    }
    return true;
}
function auditDocument() {
    if (!scope || !valid())
        return false;
    for (const element of [document.documentElement, ...document.documentElement.querySelectorAll('*')]) {
        if (element.parentElement?.closest('[data-df-block]'))
            continue;
        if (!reviewedElement(element)) return false;
        if (!reviewedClasses.has(element.getAttribute('class') ?? ''))
            return false;
        if (element.hasAttribute('data-df-block'))
            continue;
        for (const attribute of element.attributes) {
            if (attribute.name === 'class')
                continue;
            if (attribute.name === 'data-dpl-id' && element === document.documentElement && /^dpl_[A-Za-z0-9]{28}$/.test(attribute.value))
                continue;
            if (attribute.name === 'data-datafast-public-guide' && element === scope && attribute.value === '')
                continue;
            if (attribute.name === 'id' && element === scope && attribute.value === "how-it-works")
                continue;
            if (attribute.name === 'lang' && element === document.documentElement && attribute.value === 'en')
                continue;
            return false;
        }
    }
    // Comments are nodes too. Only React's fixed structural markers are public.
    const comments = document.createTreeWalker(document, NodeFilter.SHOW_COMMENT);
    for (let comment = comments.nextNode(); comment; comment = comments.nextNode()) {
        if (!comment.parentElement?.closest('[data-df-block]') && !['$', '/$', '$?', '$!'].includes(comment.nodeValue ?? ''))
            return false;
    }
    return true;
}
export function protectDatafastGuide() {
    if (!scope || !valid())
        return false;
    block(document.head);
    let branch = scope;
    while (branch.parentElement) {
        for (const sibling of branch.parentElement.children)
            if (sibling !== branch && sibling !== document.head)
                block(sibling);
        branch = branch.parentElement;
        if (branch === document.documentElement)
            break;
    }
    scope.querySelectorAll('a, nav, template, header, footer, script, style, img, picture, svg, video, audio, source, track, canvas, iframe, object, embed, form, input, textarea, select, button, [contenteditable], [data-sensitive], [role="dialog"]').forEach(block);
    // Discard only marker writes performed synchronously by this reviewed audit.
    boundaryGuard?.takeRecords();
    return auditDocument();
}
function withoutBootstrapProbe(records) {
    const allowed = new Set();
    for (let index = 0; index < records.length - 1; index++) {
        const added = records[index];
        const removed = records[index + 1];
        const frame = added.addedNodes[0];
        if (added.type === 'childList' &&
            removed.type === 'childList' &&
            added.target === document.body &&
            removed.target === document.body &&
            added.addedNodes.length === 1 &&
            added.removedNodes.length === 0 &&
            removed.addedNodes.length === 0 &&
            removed.removedNodes.length === 1 &&
            removed.removedNodes[0] === frame &&
            frame instanceof Element &&
            frame.tagName === 'IFRAME' &&
            !frame.isConnected &&
            frame.parentNode === null &&
            frame.childNodes.length === 0 &&
            frame.attributes.length === 1 &&
            frame.getAttribute('style')?.replace(/\s/g, '') === 'display:none;') {
            allowed.add(added);
            allowed.add(removed);
            index++;
        }
    }
    return records.filter(record => !allowed.has(record));
}
function activate(token) {
    if (token !== generation || !permission || !context?.config)
        return;
    if (!valid() || !renderedScope())
        return refuse();
    if (document.visibilityState !== 'visible')
        return pauseDatafastReplay();
    const recorder = window.datafastRecorder;
    if (!recorder || !protectDatafastGuide())
        return refuse();
    const current = context;
    const identity = `${current.websiteId}:${current.visitorId}:${current.sessionId}`;
    if (handle && handleIdentity !== identity)
        return refuse();
    try {
        // Register before the vendor observer. Unexpected unblocked DOM changes
        // revoke before its mutation callback can serialize a newly private subtree.
        const guard = (records) => {
            if (!valid() || !auditDocument() ||
                records.some(record => {
                    if (record.type === 'attributes' && record.attributeName === 'data-df-block') return true;
                    if (record.type === 'childList' && mutationHasShadowRoot(record))
                        return true;
                    const target = record.target instanceof Element
                        ? record.target
                        : record.target.parentElement;
                    return !target?.closest('[data-df-block]') || (record.type === 'attributes' && record.attributeName === 'class' && target.hasAttribute('data-df-block'));
                }))
                stopDatafastReplay();
        };
        drainGuard = guard;
        domGuard = new MutationObserver(guard);
        domGuard.observe(document.documentElement, {
            childList: true,
            subtree: true,
            attributes: true,
            characterData: true,
        });
        guard(domGuard.takeRecords());
        if (token !== generation || !valid())
            return refuse();
        if (handle) {
            // Preserve native sampling, upload sequence and byte/duration counters.
            if (!handle.updateConfig)
                return refuse();
            handle.updateConfig(current.config);
            handle.start();
        }
        else {
            handleIdentity = identity;
            handle = recorder.start({
                websiteId: current.websiteId,
                endpoint: new URL('/_datafast/recording/api/replay', guideUrl).href,
                getSessionId: () => (valid() && permission ? context.sessionId : ''),
                getVisitorId: () => {
                    // Native flush asks for the visitor immediately before uploading and
                    // catches encoder errors. Returning an empty ID would still upload.
                    drainGuard?.(domGuard?.takeRecords() ?? []);
                    if (!permission || !valid() || !auditDocument())
                        throw new Error('Replay no longer permitted');
                    return context.visitorId;
                },
                config: current.config,
            });
        }
        // rrweb probes an untainted Element prototype with a synchronous hidden
        // iframe. Ignore only its detached, otherwise empty add/remove pair from
        // this call. Every other mutation still reaches our pre-vendor guard.
        const bootstrapRecords = domGuard?.takeRecords() ?? [];
        guard(withoutBootstrapProbe(bootstrapRecords));
        if (token !== generation || !valid() || !handle.isActive())
            return refuse();
        if (startupTimer !== undefined)
            clearTimeout(startupTimer);
        startupTimer = undefined;
        publish('active');
    }
    catch {
        refuse();
    }
}
function refuse() {
    stopDatafastReplay();
    publish('unavailable');
}
function startIfReady() {
    if (!permission || !context?.config)
        return;
    if (!valid() || !renderedScope())
        return refuse();
    if (document.visibilityState !== 'visible')
        return pauseDatafastReplay();
    const token = generation;
    if (!protectDatafastGuide())
        return refuse();
    if (recorderReady && window.datafastRecorder)
        return activate(token);
    if (script)
        return;
    if (!recorderReady && (window.datafastRecorder || [...document.scripts].some(element => ['https://datafa.st/js/recorder.js', new URL('/_datafast/recording/js/recorder.js', guideUrl).href].includes(element.src))))
        return refuse();
    script = document.createElement('script');
    script.src = new URL('/_datafast/recording/js/recorder.js', guideUrl).href;
    script.integrity = integrity;
    script.crossOrigin = 'anonymous';
    script.referrerPolicy = 'no-referrer';
    script.async = true;
    const pendingScript = script;
    script.onload = () => {
        if (token !== generation || script !== pendingScript) return;
        if (boundaryUnsafe() || !pinnedScript(pendingScript)) return refuse();
        trustedRecorder = window.datafastRecorder;
        loadedScript = pendingScript;
        recorderReady = true;
        script = undefined;
        activate(token);
    };
    script.onerror = () => {
        if (token === generation)
            refuse();
    };
    document.head.appendChild(script);
}
export function pauseDatafastReplay() { stopDatafastReplay(); }
export function startDatafastReplay(explicitAction) {
    if (!explicitAction)
        return;
    if (!valid() || !renderedScope())
        return refuse();
    if (!context?.config) return;
    if (state === 'active' || permission)
        return;
    permission = true;
    publish('waiting');
    const token = generation;
    startupTimer = setTimeout(() => {
        if (token === generation && permission)
            refuse();
    }, startupTimeout);
    startIfReady();
}
/** Bound solely to the original successful clean pageview; never sends a request. */
export function prepareDatafastReplayPageview(snapshot) {
    if (!isDatafastGuideUrl() || !scope?.isConnected || !snapshot.valid())
        return () => { };
    stopDatafastReplay();
    const pageview = { ...snapshot, config: undefined };
    context = pageview;
    watchBoundaries();
    expiryTimer = setTimeout(() => stopDatafastReplay(), Math.max(0, pageview.expiresAt - Date.now()));
    publish('off');
    return (body) => {
        if (context !== pageview || !valid())
            return;
        const config = parseDatafastReplayConfig(body);
        if (!config)
            return refuse();
        pageview.config = config;
        publish('off');
    };
}
export const datafastReplayCanStart = () => !!context?.config && valid();
/** Layout cleanup runs before this guide's DOM is replaced during SPA updates. */
export function mountDatafastGuide(element) {
    stopDatafastReplay();
    scope = element;
    const revoke = () => stopDatafastReplay();
    const storage = (event) => {
        try {
            // A clear/unknown notification cannot establish what permission changed.
            // Preserve eligibility only for unrelated keys while its source-of-truth
            // consent, identity, deadline, visibility and document checks still pass.
            const key = event.key;
            if (typeof key !== 'string' || !key ||
                /datafast|datafa\.st|consent|expir|campaign|privacy|analytics|ignore|identity|settings|internal/i.test(key) ||
                (context && !valid()))
                revoke();
        }
        catch {
            revoke();
        }
    };
    const check = () => {
        if (context && !valid())
            revoke();
        else if (permission && document.visibilityState !== 'visible')
            pauseDatafastReplay();
        else if (state === 'active' && !handle?.isActive())
            refuse();
    };
    // No application history/prototype overrides. Terminal route events burn the
    // choice, and every native dispatch rechecks the exact URL synchronously.
    const terminalRevoke = () => { terminal = true; revoke(); };
    const privateInteraction = (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target)
            return terminalRevoke();
        const control = target.closest('button');
        if (control && preferenceControls.has(control))
            return;
        if (scope?.contains(target) && !target.closest(editableSelector))
            return;
        if (target.closest('a, button, form, input, textarea, select, [contenteditable], [data-command-output], [data-start-result]') || ['beforeinput', 'input', 'paste', 'drop', 'submit'].includes(event.type))
            terminalRevoke();
    };
    const privateEvents = ['pointerdown', 'focusin', 'keydown', 'beforeinput', 'input', 'paste', 'drop', 'submit', 'click'];
    privateEvents.forEach(name => document.addEventListener(name, privateInteraction, true));
    privacyRecords = records => {
        if (records.some(record => mutationHasShadowRoot(record) || [...record.addedNodes].some(node => node instanceof Element && (node.matches(editableSelector) || !!node.querySelector(editableSelector)))))
            terminalRevoke();
    };
    privateObserver = new MutationObserver(privacyRecords);
    privateObserver.observe(document.documentElement, { childList: true, subtree: true });
    window.addEventListener('pagehide', terminalRevoke, true);
    window.addEventListener('popstate', terminalRevoke, true);
    window.addEventListener('hashchange', terminalRevoke, true);
    document.addEventListener('visibilitychange', check, true);
    window.addEventListener('storage', storage);
    window.addEventListener('datafast-replay-revoke', revoke);
    // Privacy signals and provider identity can change without a consent event.
    const timer = setInterval(check, 250);
    return () => {
        revoke();
        if (scope === element)
            scope = undefined;
        clearInterval(timer);
        window.removeEventListener('storage', storage);
        window.removeEventListener('datafast-replay-revoke', revoke);
        privateObserver?.disconnect();
        privateObserver = undefined;
        privateEvents.forEach(name => document.removeEventListener(name, privateInteraction, true));
        window.removeEventListener('pagehide', terminalRevoke, true);
        window.removeEventListener('popstate', terminalRevoke, true);
        window.removeEventListener('hashchange', terminalRevoke, true);
        document.removeEventListener('visibilitychange', check, true);
    };
}
