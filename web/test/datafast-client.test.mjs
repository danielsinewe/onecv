import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { generateVisitorId, generateSessionId } from 'datafast';

const config = {"domain": "1cv.app", "goal": "onecv_command_generated", "key": "onecv_datafast_consent_v1"};
const source = fileURLToPath(new URL("../datafast-client.js", import.meta.url));

// Reviewed policy fixtures are explicit and independent of the runtime expression.
const previousAgents = "ChatGPT-User|OAI-SearchBot|OAI-AdsBot|GPTBot|Claude-User|Claude-SearchBot|ClaudeBot|Perplexity-User|PerplexityBot|Google-InspectionTool|GoogleOther|Google-Extended|Google-CloudVertexBot|Google-Agent|Google-NotebookLM|Google-Read-Aloud|Googlebot|GoogleAgent|MistralAI-User|MistralAI-Index|Bingbot|msnbot|Applebot-Extended|Applebot|Amazonbot|Amzn-SearchBot|Amzn-User|DuckAssistBot|xAI-SearchBot|Grok-DeepSearch|GrokBot|xAI-Bot|xAI-Grok|xAI-Web-Crawler|meta-externalagent|meta-externalfetcher|FacebookBot|Kimi-User|Kimi-SearchBot|KimiBot|Doubaobot|Bytespider|TikTokSpider|ERNIEBot|YiyanBot|Baiduspider|Qwen-User|QwenBot|TongyiBot|AliyunBot|ChatGLM-Spider|DeepSeekBot|cohere-ai|cohere-training-data-crawler|AI2Bot|YouBot|CCBot|Googlebot-Image|Googlebot-Video|Googlebot-News|GoogleOther-Image|GoogleOther-Video|AdsBot-Google|AdsBot-Google-Mobile|Mediapartners-Google|anthropic-ai|PetalBot|Slackbot-LinkExpanding|facebookexternalhit|Twitterbot|LinkedInBot|Discordbot|TelegramBot|AhrefsBot|SemrushBot|Chrome-Lighthouse|AhrefsSiteAudit|meta-webindexer|HeadlessChrome|PhantomJS|YandexBot|DuckDuckBot|DataForSeoBot|ExaSearchBot|LinkupBot|ShapBot|KeenableBot|SofyaBot|CartographerBot|ReflectionBot".split('|');
const additionalAgents = "GeedoShopProductFinder|GeedoProductFinder|Epochal-Search|ibou-search|MJ12bot|Baiduspider-render|SemrushBot-BA|Barkrowler|BraveSearchBot|Stripebot|BingPreview|MojeekBot|deSearchBot|RiverBot|KyprosaBot|SeznamBot|SERankingBacklinksBot|Qwantbot|HaloBot|WebXtrendBot|DotBot|ISONSearchBot|FeedFetcher-Google|Pinterestbot|ZoominfoBot|KamataBot|StackScopeBot|Coccocbot-web|AprycoBot|BufferLinkPreviewBot|HarkBot|AIWebIndex".split('|');
const expectedAgents = [...previousAgents, ...additionalAgents];
assert.equal(previousAgents.length, 90);
assert.equal(additionalAgents.length, 32);
assert.equal(new Set(expectedAgents).size, 122);
const runtimeAgent = /const previewAgents = \/(.*)\/([a-z]*);/.exec(readFileSync(source, 'utf8'));
assert.ok(runtimeAgent);
assert.equal(runtimeAgent[2], 'i');
assert.equal(runtimeAgent[1], String.raw`(?:^|[\s;(,])(?:${expectedAgents.join('|')})(?=$|[\s;/),])`);

const temporary = mkdtempSync(join(dirname(source), '.datafast-test-'));
const saved = new Map();
const replace = (key, value) => { saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key)); Object.defineProperty(globalThis, key, { value, configurable: true, writable: true }); };
const cookies = new Map();
const storage = new Map();
let cookieReads = 0;
let cookieWrites = 0;
let identityWrites = 0;
let legacyTag = true;
let blockedStorage = false;
let failedWrites = false;
let removalAttempts = 0;
let blockedCookies = false;
let timerId = 0;
const timers = new Map();
const requests = [];
const windowMock = new EventTarget();
windowMock.location = new URL(`https://${config.domain}/?utm_source=customer.example&utm_campaign=Dec_launch&utm_content=alice%40example.com&raw=secret#gclid`);
windowMock.self = windowMock.top = windowMock.parent = windowMock;
windowMock.innerWidth = 1280;
windowMock.innerHeight = 720;
windowMock.screen = { width: 1280, height: 800 };
const navigatorMock = { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36', language: 'en-SG', webdriver: false, hardwareConcurrency: 4 };
windowMock.navigator = navigatorMock;
const documentMock = {
  referrer: 'https://customer.example/private/person?token=secret#fragment',
  querySelector: () => legacyTag ? {} : null,
  get cookie() { if (blockedCookies) throw Error('Cookies unavailable'); cookieReads++; return [...cookies].map(([key, value]) => key + '=' + value).join('; '); },
  set cookie(value) {
    if (blockedCookies) throw Error('Cookies unavailable');
    cookieWrites++;
    const [pair] = value.split(';');
    const position = pair.indexOf('=');
    const name = pair.slice(0, position), content = pair.slice(position + 1);
    if (content && name.startsWith('datafast_') && !/max-age=0(?:;|$)/i.test(value)) identityWrites++;
    if (content) {
      assert.match(value, /; Secure; SameSite=Lax/);
      const seconds = Number(/Max-Age=([0-9]+)/.exec(value)?.[1]);
      assert.ok(Number.isInteger(seconds) && seconds >= 0 && seconds <= (name.startsWith('__Host-') ? 365 : 30) * 86400);
      if (name.startsWith('__Host-')) assert.doesNotMatch(value, /;\s*Domain=/i);
    }
    const expiry = /(?:^|;)\s*expires=([^;]+)/i.exec(value)?.[1];
    if (/max-age=0(?:;|$)/i.test(value) || expiry && Date.parse(expiry) < Date.now()) cookies.delete(name);
    else cookies.set(name, content);
  },
};
const local = {
  getItem(key) { if (blockedStorage) throw Error('Storage unavailable'); return storage.get(key) ?? null; },
  setItem(key, value) { if (blockedStorage || failedWrites) throw Error('Storage unavailable'); storage.set(key, value); },
  removeItem(key) { if (key === config.key) removalAttempts++; if (blockedStorage || failedWrites) throw Error('Storage unavailable'); storage.delete(key); },
};
try {
  replace('window', windowMock); replace('document', documentMock); replace('navigator', navigatorMock);
  replace('screen', windowMock.screen); replace('localStorage', local); replace('sessionStorage', local);
  replace('fetch', async (url, options) => { assert.equal(url, 'https://datafa.st/api/events'); requests.push({ ...options, payload: JSON.parse(options.body) }); return new Response(JSON.stringify({ replay: { sampleRate: 100, excludedPaths: [] } })); });
  replace('setTimeout', (fn, delay) => { timers.set(++timerId, { fn, delay }); return timerId; });
  replace('clearTimeout', id => timers.delete(id));
  const visitor = generateVisitorId(), session = generateSessionId();
  cookies.set('datafast_visitor_id', visitor); cookies.set('datafast_session_id', session);
  cookies.set('datafast_visitor_first_seen_at', encodeURIComponent(new Date(Date.now() - 7 * 86400000).toISOString()));
  cookies.set('datafast_visitor_session_count', '3');
  const modulePath = join(temporary, 'client.mjs');
  writeFileSync(modulePath, stripTypeScriptTypes(readFileSync(source, 'utf8')));
  const api = await import(pathToFileURL(modulePath).href);
  const stop = api.mountDataFast('/');
  try {
    api.captureDataFastGoal(config.goal);
    assert.equal(requests.length, 0); assert.equal(cookieWrites, 0); assert.equal(cookies.get('datafast_visitor_id'), visitor);
    api.setDataFastChoice(true); assert.equal(requests.length, 0, 'old tag is sole owner before cutover');
    api.setDataFastChoice(false); assert.equal(cookies.get('datafast_visitor_id'), visitor);
    legacyTag = false;
    const replaySnapshots = [], replayResponses = [];
    const unsubscribeReplay = api.subscribeDatafastReplayPageviews(snapshot => { replaySnapshots.push(snapshot); return body => replayResponses.push(body); });
    api.setDataFastChoice(true);
    assert.equal(requests.length, 1);
    assert.equal(replaySnapshots.length, 1, 'observer prepares only the original pageview');
    const originalReplay = replaySnapshots[0];
    assert.equal(originalReplay.valid(), true);
    await new Promise(setImmediate);
    assert.equal(replayResponses[0].replay.sampleRate, 100, 'actual successful fetch response reaches its observer');
    const view = requests[0].payload;
    assert.equal(originalReplay.visitorId, view.visitorId);
    assert.equal(originalReplay.sessionId, view.sessionId);
    assert.ok(originalReplay.expiresAt <= Date.now() + 30 * 60_000);
    assert.equal(view.type, 'pageview'); assert.equal(view.visitorId, visitor); assert.equal(view.sessionId, session);
    assert.equal(view.visitorSessionNumber, 3); assert.equal(view.referrer, 'https://customer.example/');
    assert.equal(view.href, `https://${config.domain}/?utm_source=customer.example&utm_campaign=Dec_launch`);
    assert.equal(requests[0].credentials, 'omit'); assert.equal(requests[0].referrerPolicy, 'no-referrer');
    assert.doesNotMatch(JSON.stringify(view), /alice|secret|private|gclid|@/);
    api.captureDataFastGoal(config.goal);
    assert.equal(requests.at(-1).payload.visitorId, visitor); assert.equal(requests.at(-1).payload.sessionId, session);
    assert.equal(requests.at(-1).payload.extraData.eventName, config.goal);
    assert.equal(replaySnapshots.length, 1, 'goal responses cannot establish replay');
    api.setDataFastChoice(true);
    assert.equal(originalReplay.valid(), false, 'even a same-document regrant invalidates the original revision');
    unsubscribeReplay();
    const chrome = navigatorMock.userAgent;
    navigatorMock.userAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 [FBAN/FBIOS;FBAV/521.0.0.45.97;FBBV/650000000]';
    const people = requests.length; api.captureDataFastGoal(config.goal); assert.equal(requests.length, people + 1, 'real Facebook in-app browser remains eligible');
    navigatorMock.userAgent = chrome;
    let before = requests.length;
    const duplicate = api.mountDataFast('/'); duplicate(); assert.equal(requests.length, before);
    const originalNow = Date.now;
    try { Date.now = () => originalNow() + 60000; windowMock.dispatchEvent(new Event('focus')); }
    finally { Date.now = originalNow; }
    assert.equal(requests.length, before, 'returning focus cannot inflate pageviews');
    const transition = api.mountDataFast(null); transition(); assert.equal(requests.length, before, 'transitional null route remains excluded');
    const raced = api.mountDataFast('/person/private-id'); raced(); assert.equal(requests.length, before);
    windowMock.location = new URL(`https://${config.domain}/person/private-id?token=secret#profile`);
    api.captureDataFastGoal(config.goal);
    assert.equal(requests.at(-1).payload.href, `https://${config.domain}/conversion`);
    assert.doesNotMatch(JSON.stringify(requests.at(-1).payload), /private|person|secret|profile|token/);
    before = requests.length;
    api.captureDataFastGoal('forged_goal'); assert.equal(requests.length, before);
    for (const [name, value] of [['doNotTrack', '1'], ['globalPrivacyControl', true], ['webdriver', true], ['userAgent', 'GPTBot/1.2'], ['userAgent', 'Bytespider'], ['userAgent', 'Googlebot/2.1'], ['userAgent', 'Google-InspectionTool/1.0'], ['userAgent', 'AhrefsBot/7.0'], ['userAgent', 'SemrushBot/7'], ['userAgent', 'Twitterbot/1.0'], ['userAgent', 'LinkedInBot/1.0'], ['userAgent', 'Discordbot/2.0'], ['userAgent', 'TelegramBot/1.0'], ['userAgent', 'Mozilla/5.0 (compatible; PetalBot; +https://webmaster.petalsearch.com/site/petalbot)'], ['userAgent', 'PetalBot/1.0'], ['userAgent', 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)'], ['userAgent', 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)']]) {
      const previous = navigatorMock[name]; navigatorMock[name] = value;
      api.captureDataFastGoal(config.goal); assert.equal(requests.length, before, name); navigatorMock[name] = previous;
    }
    storage.set('datafast_ignore', 'true');
    api.captureDataFastGoal(config.goal); assert.equal(requests.length, before, 'preserve prior DataFast opt-out');
    storage.delete('datafast_ignore');
    cookies.set('datafast_ignore', 'true');
    api.captureDataFastGoal(config.goal); assert.equal(requests.length, before, 'cookie owner opt-out vetoes goals');
    const priorLocation = windowMock.location;
    windowMock.location = new URL(`https://${config.domain}/`);
    const ignoredVisit = api.mountDataFast('/'); ignoredVisit();
    assert.equal(requests.length, before, 'cookie owner opt-out vetoes public visits');
    windowMock.location = priorLocation;
    cookies.set('datafast_ignore', 'false'); cookies.set('other_datafast_ignore', 'true');
    api.captureDataFastGoal(config.goal); assert.equal(requests.length, before + 1, 'false and unrelated cookie flags keep real conversions');
    before = requests.length;
    cookies.delete('datafast_ignore'); cookies.delete('other_datafast_ignore');

    if (config.domain === 'phantomclaw.ai') {
      windowMock.__phantomclawAnalyticsAllowed = false;
      api.captureDataFastGoal(config.goal); assert.equal(requests.length, before, 'preserve product privacy gate');
      delete windowMock.__phantomclawAnalyticsAllowed;
    }
    const unrelated = new Event('storage'); Object.defineProperty(unrelated, 'key', { value: 'another-provider' });
    windowMock.dispatchEvent(unrelated); assert.equal(requests.length, before);
    windowMock.location = new URL(`https://${config.domain}/?owner_preview=1`);
    api.captureDataFastGoal(config.goal); assert.equal(requests.length, before);
    for (const query of ['session_id=secret', 'utm_source=' + 'x'.repeat(3000)]) {
      windowMock.location = new URL(`https://${config.domain}/?${query}`);
      const hidden = api.mountDataFast('/'); hidden(); assert.equal(requests.length, before);
    }
    windowMock.location = new URL(`https://${config.domain}/`);
    api.setDataFastChoice(false);
    assert.ok(requests.some(request => request.signal.aborted), 'withdrawal aborts pending requests');
    assert.equal(api.hasDataFastConsent(), false); assert.equal(cookies.has('datafast_visitor_id'), false);
    api.captureDataFastGoal(config.goal); assert.equal(requests.length, before);
    api.setDataFastChoice(true);
    for (const expiresAt of [Date.now() - 1, Date.now() + 31 * 86400000, 'never']) {
      storage.set(api.dataFastConsentKey, JSON.stringify({ allowed: true, expiresAt })); assert.equal(api.hasDataFastConsent(), false);
    }
    storage.set(api.dataFastConsentKey, 'invalid'); assert.equal(api.hasDataFastConsent(), false);
    storage.delete(api.dataFastConsentKey);
    api.setDataFastChoice(true);
    assert.equal(api.hasDataFastConsent(), true);
    const staleGrant = storage.get(api.dataFastConsentKey);
    failedWrites = true;
    api.setDataFastChoice(false);
    assert.equal(storage.get(api.dataFastConsentKey), staleGrant, 'fixture retains an unwritable stale grant');
    assert.ok(removalAttempts > 0, 'failed decline tries removing stale grant');
    assert.equal(cookies.get(api.dataFastDenialCookie), '1');
    assert.equal(api.hasDataFastConsent(), false);
    const reloadPath = join(temporary, 'reload.mjs');
    writeFileSync(reloadPath, stripTypeScriptTypes(readFileSync(source, 'utf8')));
    const reloaded = await import(pathToFileURL(reloadPath).href);
    assert.equal(reloaded.getDataFastChoice().allowed, false, 'host-only veto survives reload with old stored grant');
    const declined = requests.length;
    reloaded.captureDataFastGoal(config.goal); assert.equal(requests.length, declined);
    reloaded.setDataFastChoice(true); assert.equal(reloaded.hasDataFastConsent(), false, 'failed regrant cannot remove veto');
    assert.equal(cookies.get(api.dataFastDenialCookie), '1');
    failedWrites = false;
    reloaded.setDataFastChoice(true); assert.equal(reloaded.hasDataFastConsent(), true);
    assert.equal(cookies.has(api.dataFastDenialCookie), false);
    assert.equal(JSON.parse(storage.get(api.dataFastConsentKey)).allowed, true);
    const resumed = requests.length; reloaded.captureDataFastGoal(config.goal); assert.equal(requests.length, resumed + 1, 'successful persisted regrant resumes actual SDK delivery');
    windowMock.location = new URL('https://www.1cv.app/');
    const alias = reloaded.mountDataFast('/');
    assert.equal(requests.at(-1).payload.href, 'https://www.1cv.app/');
    assert.equal(requests.at(-1).payload.domain, '1cv.app');
    alias(); windowMock.location = new URL('https://1cv.app/');
    // AI application branding alone is eligible. Declared automation stays excluded.
    for (const agent of [chrome, chrome + ' Claude/1.0', chrome + ' ChatGPT/1.0', chrome + ' Gemini/1.0', chrome + ' Copilot/1.0', chrome + ' Perplexity/1.0', chrome + ' Grok/1.0', chrome + ' Atlas/1.0', chrome + ' Comet/1.0', chrome + ' Other-GPTBot/1.0', chrome + ' GPTBot_Reader/1.0', chrome + ' Chrome-LighthouseTheme/1.0', chrome + ' Meta-WebIndexerReader/1.0', 'Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 Version/4.0 Chrome/145.0.0.0 Mobile Safari/537.36']) {
      navigatorMock.userAgent = agent;
      const count = requests.length;
      reloaded.captureDataFastGoal(config.goal);
      assert.equal(requests.length, count + 1, agent);
      assert.equal(requests.at(-1).payload.extraData.eventName, config.goal);
      assert.equal(requests.at(-1).payload.language, 'en-SG');
      assert.equal(Object.hasOwn(requests.at(-1).payload, 'userAgent'), false);
    }
    // Exercise the real mounted sender and goal path, with fetch intercepted above.
    for (const name of expectedAgents) {
      for (const agent of [name, name + '/1.0', name + ' 1.0',
        'Mozilla/5.0 (compatible; ' + name + '; +https://crawler.example/)',
        chrome + ' (' + name + '/1.0)', chrome + ' (' + name.toUpperCase() + '/1.0)',
        chrome + ',' + name + '/1.0']) {
        navigatorMock.userAgent = agent;
        const count = requests.length, writes = identityWrites;
        const unmount = reloaded.mountDataFast('/');
        reloaded.captureDataFastGoal(config.goal);
        unmount();
        assert.equal(requests.length, count, agent);
        assert.equal(identityWrites, writes, 'no analytics identity creation: ' + agent);
        assert.equal(cookies.has('datafast_visitor_id'), false, agent);
        assert.equal(cookies.has('datafast_session_id'), false, agent);
      }
    }
    const lookalikes = additionalAgents.flatMap(name => [
      'Not' + name, name + 'Reader', name + '-Reader', name + '_Reader',
      'Other-' + name, 'Other_' + name,
    ]);
    for (const marker of [...lookalikes, 'Bravebot', 'Google-Lens', 'Dataprovider.com', 'WoxaSearch', 'UnknownBrowser']) {
      navigatorMock.userAgent = chrome + ' (' + marker + '/1.0)';
      reloaded.mountDataFast(null)();
      const count = requests.length;
      const unmount = reloaded.mountDataFast('/');
      reloaded.captureDataFastGoal(config.goal);
      unmount();
      assert.equal(requests.length, count + 2, 'eligible human visit and goal: ' + marker);
      assert.equal(requests.at(-2).payload.type, 'pageview', marker);
      assert.equal(requests.at(-1).payload.extraData.eventName, config.goal, marker);
      assert.equal(requests.at(-1).payload.language, 'en-SG', marker);
      assert.equal(Object.hasOwn(requests.at(-1).payload, 'userAgent'), false, marker);
    }
    // The existing SDK independently rejects an absent declaration.
    navigatorMock.userAgent = '';
    const absentCount = requests.length;
    const absentUnmount = reloaded.mountDataFast('/');
    reloaded.captureDataFastGoal(config.goal);
    absentUnmount();
    assert.equal(requests.length, absentCount, 'preserve SDK absent-UA exclusion');
    navigatorMock.userAgent = chrome;
    const changed = new Event('storage'); Object.defineProperty(changed, 'key', { value: api.dataFastConsentKey });
    windowMock.dispatchEvent(changed); assert.equal(api.hasDataFastConsent(), true, 'another tab accepts a successfully persisted explicit regrant');
    blockedCookies = true;
    assert.equal(reloaded.hasDataFastConsent(), false, 'unreadable denial cookie fails closed');
    blockedCookies = false;
    reloaded.setDataFastChoice(false);
    blockedStorage = true;
    reloaded.setDataFastChoice(true); assert.equal(reloaded.hasDataFastConsent(), false, 'blocked storage cannot lift a denial');
    reloaded.setDataFastChoice(false);
    console.log('Verified real SDK privacy gates, tag hold, legacy ID continuity, shared conversion identity, private virtual goal, no private visits, sanitized referrals/campaigns and blocked storage for', config.domain);
  } finally { stop(); }
  assert.equal(timers.size, 0);
} finally {
  rmSync(temporary, { recursive: true, force: true });
  for (const [key, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
}
