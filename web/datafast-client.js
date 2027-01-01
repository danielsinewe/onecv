import { deleteCookie, generateSessionId, generateVisitorId, getCookie, getDeviceInfo, isInIframe, isLikelyBot, isValidSessionId, isValidVisitorId, } from 'datafast';
const site = {
    "domain": "1cv.app",
    "websiteId": "dfid_NfWJyZ6h8ukCyyYbi8Zsa",
    "key": "onecv_datafast_consent_v1",
    "paths": [
        "/",
        "/start",
        "/community",
        "/privacy",
        "/cookie-policy",
        "/terms",
        "/imprint"
    ],
    "goals": {
        "onecv_command_generated": "/conversion",
        "onecv_command_copied": "/conversion",
        "onecv_setup_link_copied": "/conversion",
        "onecv_setup_preview_completed": "/conversion"
    },
    "globalPrefix": "",
    "aliases": {},
    "hosts": [
        "1cv.app",
        "www.1cv.app"
    ]
};
let replayObserver;
export function subscribeDatafastReplayPageviews(observer) {
    replayObserver = observer;
    return () => { if (replayObserver === observer)
        replayObserver = undefined; };
}
function revokeReplay() {
    try {
        if (typeof window !== 'undefined')
            window.dispatchEvent(new Event('datafast-replay-revoke'));
    }
    catch { /* Optional UI bridge. */ }
}
function prepareReplay(snapshot) {
    try {
        return replayObserver?.(snapshot);
    }
    catch {
        return undefined;
    }
}
async function replayResponse(response, receive) {
    if (!receive)
        return;
    try {
        receive(response.ok === true && typeof response.json === 'function' ? await response.json() : null);
    }
    catch {
        try {
            receive(null);
        }
        catch { /* Optional observer. */ }
    }
}
export const dataFastConsentKey = site.key;
export const dataFastConsentEvent = site.key + ':change';
export const dataFastDenialCookie = '__Host-' + site.key + '_denied';
const lifetime = 30 * 24 * 60 * 60 * 1000;
let memoryChoice = null;
let consentRevision = 0;
let memoryOnly = false;
let memoryVeto = false;
let deniedChoice = null;
let identity = null;
let lastPage = '';
let renderedPath;
const pending = new Set();
const cookieNames = ['datafast_visitor_id', 'datafast_session_id', 'datafast_visitor_first_seen_at', 'datafast_visitor_session_count', 'datafast_session_start'];
const qaKeys = ['qa', '__qa', 'test_mode', 'owner_preview', 'preview_qa', 'portfolio_internal', 'onecv_qa', 'launch_qa'];
const sensitiveKeys = /^(?:token|access_?token|refresh_?token|id_?token|session_?id|session_?token|authorization|code)$/i;
// Named automation tokens reviewed against ai-crawl 1.0.9. Bare AI product
// names and longer lookalikes stay eligible. The server observer uses its SDK.
const previewAgents = /(?:^|[\s;(,])(?:ChatGPT-User|OAI-SearchBot|OAI-AdsBot|GPTBot|Claude-User|Claude-SearchBot|ClaudeBot|Perplexity-User|PerplexityBot|Google-InspectionTool|GoogleOther|Google-Extended|Google-CloudVertexBot|Google-Agent|Google-NotebookLM|Google-Read-Aloud|Googlebot|GoogleAgent|MistralAI-User|MistralAI-Index|Bingbot|msnbot|Applebot-Extended|Applebot|Amazonbot|Amzn-SearchBot|Amzn-User|DuckAssistBot|xAI-SearchBot|Grok-DeepSearch|GrokBot|xAI-Bot|xAI-Grok|xAI-Web-Crawler|meta-externalagent|meta-externalfetcher|FacebookBot|Kimi-User|Kimi-SearchBot|KimiBot|Doubaobot|Bytespider|TikTokSpider|ERNIEBot|YiyanBot|Baiduspider|Qwen-User|QwenBot|TongyiBot|AliyunBot|ChatGLM-Spider|DeepSeekBot|cohere-ai|cohere-training-data-crawler|AI2Bot|YouBot|CCBot|Googlebot-Image|Googlebot-Video|Googlebot-News|GoogleOther-Image|GoogleOther-Video|AdsBot-Google|AdsBot-Google-Mobile|Mediapartners-Google|anthropic-ai|PetalBot|Slackbot-LinkExpanding|facebookexternalhit|Twitterbot|LinkedInBot|Discordbot|TelegramBot|AhrefsBot|SemrushBot|Chrome-Lighthouse|AhrefsSiteAudit|meta-webindexer|HeadlessChrome|PhantomJS|YandexBot|DuckDuckBot|DataForSeoBot|ExaSearchBot|LinkupBot|ShapBot|KeenableBot|SofyaBot|CartographerBot|ReflectionBot|GeedoShopProductFinder|GeedoProductFinder|Epochal-Search|ibou-search|MJ12bot|Baiduspider-render|SemrushBot-BA|Barkrowler|BraveSearchBot|Stripebot|BingPreview|MojeekBot|deSearchBot|RiverBot|KyprosaBot|SeznamBot|SERankingBacklinksBot|Qwantbot|HaloBot|WebXtrendBot|DotBot|ISONSearchBot|FeedFetcher-Google|Pinterestbot|ZoominfoBot|KamataBot|StackScopeBot|Coccocbot-web|AprycoBot|BufferLinkPreviewBot|HarkBot|AIWebIndex)(?=$|[\s;/),])/i;
const campaignValue = (() => {
    try {
        return new RegExp('^[\\p{L}\\p{N}][\\p{L}\\p{N} ._~+-]*$', 'u');
    }
    catch {
        return /^[A-Za-z0-9][A-Za-z0-9 ._~+-]*$/;
    }
})();
function denialVeto() {
    if (memoryVeto)
        return true;
    try {
        return getCookie(dataFastDenialCookie) === '1';
    }
    catch {
        return null;
    }
}
export function getDataFastChoice() {
    const veto = denialVeto();
    if (veto === null)
        return null;
    if (veto) {
        if (!deniedChoice || deniedChoice.expiresAt <= Date.now())
            deniedChoice = { allowed: false, expiresAt: Date.now() + lifetime };
        return deniedChoice;
    }
    try {
        const raw = memoryOnly ? memoryChoice : JSON.parse(localStorage.getItem(dataFastConsentKey) ?? 'null');
        return raw && typeof raw.allowed === 'boolean' && Number.isFinite(raw.expiresAt) &&
            raw.expiresAt > Date.now() && raw.expiresAt <= Date.now() + lifetime ? raw : null;
    }
    catch {
        return memoryOnly && memoryChoice && memoryChoice.expiresAt > Date.now() && memoryChoice.expiresAt <= Date.now() + lifetime ? memoryChoice : null;
    }
}
function clearIdentity() {
    consentRevision++;
    revokeReplay();
    identity = null;
    lastPage = '';
    pending.forEach(controller => controller.abort());
    pending.clear();
    if (typeof window === 'undefined')
        return;
    // Do not reset the previous owner's visitor identity before its tag cutover.
    if (document.querySelector('script[data-website-id="' + site.websiteId + '"]'))
        return;
    for (const name of cookieNames) {
        try {
            deleteCookie(name, site.domain);
        }
        catch { /* Storage can be blocked. */ }
        try {
            document.cookie = name + '=; Max-Age=0; Path=/; Secure; SameSite=Lax';
        }
        catch { /* Host-only legacy variant. */ }
        try {
            localStorage.removeItem(name);
            sessionStorage.removeItem(name);
        }
        catch { /* Optional state only. */ }
    }
    try {
        sessionStorage.removeItem('datafast_pageview_state');
        sessionStorage.removeItem('datafast_replay_config');
    }
    catch { /* Optional state only. */ }
}
function stopWithoutPermission() {
    revokeReplay();
    identity = null;
    lastPage = '';
    pending.forEach(controller => controller.abort());
    pending.clear();
    // An unasked visitor's legacy ID is neither read nor reset before a choice.
    try {
        if (memoryChoice || localStorage.getItem(dataFastConsentKey) !== null)
            clearIdentity();
    }
    catch { /* No persistent choice. */ }
}
export function setDataFastChoice(allowed) {
    consentRevision++;
    revokeReplay();
    memoryChoice = { allowed, expiresAt: Date.now() + lifetime };
    if (!allowed) {
        memoryVeto = true;
        deniedChoice = memoryChoice;
        try {
            document.cookie = dataFastDenialCookie + '=1; Max-Age=31536000; Path=/; Secure; SameSite=Lax';
        }
        catch { /* Current-page veto still applies. */ }
    }
    let written = false;
    try {
        const stored = JSON.stringify(memoryChoice);
        localStorage.setItem(dataFastConsentKey, stored);
        written = localStorage.getItem(dataFastConsentKey) === stored;
        memoryOnly = !written;
    }
    catch {
        memoryOnly = true;
    }
    if (!allowed && !written) {
        try {
            localStorage.removeItem(dataFastConsentKey);
        }
        catch { /* The host-only denial cookie overrides a stale grant. */ }
    }
    if (allowed && written) {
        try {
            document.cookie = dataFastDenialCookie + '=; Max-Age=0; Path=/; Secure; SameSite=Lax';
            if (getCookie(dataFastDenialCookie) !== '1') {
                memoryVeto = false;
                deniedChoice = null;
            }
        }
        catch { /* A denial cannot be lifted without verifiable persistence. */ }
    }
    if (!allowed)
        clearIdentity();
    window.dispatchEvent(new Event(dataFastConsentEvent));
}
export function hasDataFastConsent() {
    try {
        if (typeof window === 'undefined' || !site.hosts.includes(window.location.hostname) ||
            window.location.protocol !== 'https:' || window.location.port ||
            getDataFastChoice()?.allowed !== true || isInIframe() || isLikelyBot() ||
            previewAgents.test(navigator.userAgent) ||
            ['1', 'yes'].includes(navigator.doNotTrack ?? '') ||
            navigator.globalPrivacyControl)
            return false;
        if (getCookie('datafast_ignore') === 'true')
            return false;
        try {
            if (localStorage.getItem('datafast_ignore') === 'true')
                return false;
        }
        catch { /* A current explicit in-memory choice still applies. */ }
        if (site.globalPrefix && (Reflect.get(window, '__' + site.globalPrefix + 'AnalyticsAllowed') === false ||
            ['owner', 'qa'].includes(String(Reflect.get(window, '__' + site.globalPrefix + 'AnalyticsContext') ?? ''))))
            return false;
        const url = new URL(window.location.href);
        return !qaKeys.some(key => url.searchParams.has(key));
    }
    catch {
        return false;
    }
}
function campaigns(url) {
    const clean = new URLSearchParams();
    if (url.search.length > 2048)
        return clean;
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
        const values = url.searchParams.getAll(key);
        const value = values[0]?.normalize('NFC');
        if (values.length === 1 && value && value.length <= 64 &&
            campaignValue.test(value) &&
            !/https?|www\.|[0-9]{10,}/i.test(value))
            clean.set(key, value);
    }
    return clean;
}
function publicHref(url) {
    const path = url.pathname === '/' ? '/' : url.pathname.replace(/\/$/, '');
    let sensitive = false;
    url.searchParams.forEach((_value, key) => {
        if (sensitiveKeys.test(key))
            sensitive = true;
    });
    if (!site.paths.includes(path) || url.search.length > 2048 ||
        sensitive)
        return null;
    const publicPath = site.aliases[path] ?? path;
    const href = new URL(publicPath, url.origin);
    href.search = campaigns(url).toString();
    return href.href;
}
function referrerDomain() {
    try {
        if (!document.referrer || document.referrer.length > 2048)
            return null;
        const referrer = new URL(document.referrer);
        const host = referrer.hostname.toLowerCase();
        if (!['https:', 'http:'].includes(referrer.protocol) || referrer.username || referrer.password || referrer.port ||
            host === site.domain || host === 'www.' + site.domain || !host.includes('.') ||
            /^[\d.]+$/.test(host) || host.includes(':') || /\.(?:local|localhost|internal|test|invalid)$/.test(host))
            return null;
        return 'https://' + host + '/';
    }
    catch {
        return null;
    }
}
function ids(expiresAt) {
    const now = Date.now();
    if (!identity) {
        const read = (name) => {
            try {
                return getCookie(name);
            }
            catch {
                return null;
            }
        };
        const visitor = read('datafast_visitor_id');
        const session = read('datafast_session_id');
        const firstSeen = read('datafast_visitor_first_seen_at');
        const seenTime = firstSeen ? Date.parse(firstSeen) : NaN;
        const priorCount = Number(read('datafast_visitor_session_count'));
        const count = Number.isSafeInteger(priorCount) && priorCount > 0 && priorCount < 100000 ? priorCount : 0;
        identity = {
            visitorId: visitor && isValidVisitorId(visitor) ? visitor : generateVisitorId(),
            sessionId: session && isValidSessionId(session) ? session : generateSessionId(),
            firstSeen: Number.isFinite(seenTime) && seenTime > Date.UTC(2000, 0) && seenTime <= now ? new Date(seenTime).toISOString() : new Date(now).toISOString(),
            sessions: session && isValidSessionId(session) ? Math.max(1, count) : count + 1,
            touched: now,
        };
    }
    else if (now - identity.touched > 30 * 60 * 1000) {
        identity.sessionId = generateSessionId();
        identity.sessions++;
    }
    identity.touched = now;
    const days = Math.min(lifetime, Math.max(0, expiresAt - now)) / 86400000;
    const write = (name, value, duration) => {
        const cookie = name + '=' + encodeURIComponent(value) + '; Max-Age=' + Math.max(0, Math.floor(duration * 86400)) + '; Path=/; Secure; SameSite=Lax';
        // Bound both legacy domain cookies and host-only variants to this permission.
        document.cookie = cookie + '; Domain=' + site.domain;
        document.cookie = cookie;
    };
    try {
        write('datafast_visitor_id', identity.visitorId, days);
        write('datafast_session_id', identity.sessionId, Math.min(days, 30 / 1440));
        write('datafast_visitor_first_seen_at', identity.firstSeen, days);
        write('datafast_visitor_session_count', String(identity.sessions), days);
    }
    catch { /* In-memory identity remains stable when cookies are unavailable. */ }
    return identity;
}
function send(goal) {
    try {
        if (!hasDataFastConsent()) {
            stopWithoutPermission();
            return;
        }
        // The existing 1Footer tag remains sole owner until the coordinated cutover.
        if (document.querySelector('script[data-website-id="' + site.websiteId + '"]'))
            return;
        const url = new URL(window.location.href);
        const sameRoute = renderedPath === undefined || (typeof renderedPath === 'string' &&
            (url.pathname.replace(/\/$/, '') || '/') === (renderedPath.replace(/\/$/, '') || '/'));
        const page = sameRoute ? publicHref(url) : null;
        if (!page)
            lastPage = '';
        const virtual = goal && Object.prototype.hasOwnProperty.call(site.goals, goal)
            ? site.goals[goal] : null;
        if (goal !== undefined && !virtual)
            return;
        const href = page ?? (virtual ? url.origin + virtual : null);
        if (!href) {
            lastPage = '';
            return;
        }
        if (!goal && lastPage === href)
            return;
        const choice = getDataFastChoice();
        if (!choice?.allowed)
            return;
        const person = ids(choice.expiresAt);
        const device = getDeviceInfo();
        const payload = {
            websiteId: site.websiteId, domain: site.domain, href,
            referrer: referrerDomain(), visitorId: person.visitorId, sessionId: person.sessionId,
            visitorFirstSeenAt: person.firstSeen, visitorSessionNumber: person.sessions,
            viewport: device.viewport ?? { width: 0, height: 0 },
            screenWidth: device.screenWidth ?? 0, screenHeight: device.screenHeight ?? 0,
            language: device.language ?? 'en', timezone: device.timezone ?? 'UTC',
            type: goal ? 'custom' : 'pageview', ...(goal ? { extraData: { eventName: goal } } : {}),
        };
        const controller = new AbortController();
        if (!hasDataFastConsent()) {
            stopWithoutPermission();
            return;
        }
        const revision = consentRevision;
        const sentPair = { visitorId: person.visitorId, sessionId: person.sessionId };
        const sentChoice = JSON.stringify(choice);
        const deadline = Math.min(Date.now() + 30 * 60_000, choice.expiresAt);
        const receive = !goal ? prepareReplay({
            websiteId: site.websiteId, ...sentPair, expiresAt: deadline,
            valid: () => {
                try {
                    if (consentRevision !== revision || JSON.stringify(getDataFastChoice()) !== sentChoice || !hasDataFastConsent() ||
                        !identity || identity.visitorId !== sentPair.visitorId || identity.sessionId !== sentPair.sessionId ||
                        Date.now() >= deadline || Date.now() - identity.touched >= 30 * 60_000 ||
                        document.querySelector('script[data-website-id="' + site.websiteId + '"]'))
                        return false;
                    const visitor = getCookie('datafast_visitor_id'), session = getCookie('datafast_session_id');
                    const matchingCookies = document.cookie.split(';').every(part => {
                        const index = part.indexOf('=');
                        const name = part.slice(0, index).trim();
                        if (!['datafast_visitor_id', 'datafast_session_id'].includes(name))
                            return true;
                        const value = decodeURIComponent(part.slice(index + 1));
                        return value === (name === 'datafast_visitor_id' ? sentPair.visitorId : sentPair.sessionId);
                    });
                    return matchingCookies && (!visitor || visitor === sentPair.visitorId) && (!session || session === sentPair.sessionId);
                }
                catch {
                    return false;
                }
            },
        }) : undefined;
        pending.add(controller);
        void fetch('https://datafa.st/api/events', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true,
            signal: controller.signal, body: JSON.stringify(payload),
        }).then(response => replayResponse(response, receive)).catch(() => { }).finally(() => pending.delete(controller));
        if (!goal)
            lastPage = href;
    }
    catch { /* Optional analytics must not interrupt a genuine product action. */ }
}
export function captureDataFastGoal(goal) { send(goal); }
export function mountDataFast(pathname) {
    if (typeof window === 'undefined')
        return;
    renderedPath = pathname;
    let timer;
    const sync = () => {
        clearTimeout(timer);
        const choice = getDataFastChoice();
        if (!hasDataFastConsent())
            stopWithoutPermission();
        else
            send();
        if (choice)
            timer = setTimeout(() => { sync(); window.dispatchEvent(new Event(dataFastConsentEvent)); }, Math.min(choice.expiresAt - Date.now() + 10, 2147483647));
    };
    const storage = (event) => {
        if (event.key !== dataFastConsentKey && event.key !== null)
            return;
        clearIdentity();
        memoryOnly = false;
        memoryChoice = null;
        memoryVeto = false;
        deniedChoice = null;
        sync();
        window.dispatchEvent(new Event(dataFastConsentEvent));
    };
    sync();
    window.addEventListener('storage', storage);
    window.addEventListener('focus', sync);
    window.addEventListener(dataFastConsentEvent, sync);
    return () => { clearTimeout(timer); window.removeEventListener('storage', storage); window.removeEventListener('focus', sync); window.removeEventListener(dataFastConsentEvent, sync); };
}
