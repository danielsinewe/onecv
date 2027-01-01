import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const hosts = ['1cv.app', 'www.1cv.app'];
const paths = [
  '/', '/start', '/community', '/privacy', '/terms', '/cookie-policy', '/imprint',
  '/robots.txt', '/sitemap.xml', '/llms.txt', '/llms-full.txt',
];
const crawler = 'GPTBot/1.2';
const chrome = 'Mozilla/5.0 AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';
const websiteId = 'dfid_NfWJyZ6h8ukCyyYbi8Zsa';
const allowedHeaders = {
  'user-agent': crawler,
  'cf-connecting-ip': '192.0.2.1',
  'x-real-ip': '192.0.2.2',
  'x-vercel-forwarded-for': '192.0.2.3',
  'x-forwarded-for': '192.0.2.4, 192.0.2.5',
};
const headers = {
  ...allowedHeaders,
  cookie: 'session=cookie-secret',
  authorization: 'Bearer authorization-secret',
  referer: 'https://example.com/referrer-secret',
  host: 'host-spoof.example',
  'x-forwarded-host': 'forwarded-spoof.example',
};
function assertNext(response) {
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-middleware-next'), '1');
}

// A narrow spy verifies the exact SDK boundary; the second test uses the locked SDK.
test('proxy allows only production public GET/HEAD requests and sanitizes SDK input', async () => {
  const calls = [];
  const key = Symbol.for('onecv.datafast-proxy.test');
  globalThis[key] = (...args) => calls.push(args);
  const spy = 'data:text/javascript,' + encodeURIComponent(
    'export const trackAICrawlerRequest = (...args) => globalThis[Symbol.for("onecv.datafast-proxy.test")](...args);',
  );
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      return specifier === '@datafast/ai-crawl'
        ? { url: spy, shortCircuit: true }
        : nextResolve(specifier, context);
    },
  });
  try {
    const { default: proxy, config } = await import('../proxy.js?boundary-test');
    assert.deepEqual(config.matcher, paths);
    const context = { waitUntil() { assert.fail('spy must not schedule background work'); } };
    function checkAllowed(url, method = 'GET', userAgent = crawler) {
      const before = calls.length;
      assertNext(proxy(new Request(url, { method, headers: { ...headers, 'user-agent': userAgent } }), context));
      assert.equal(calls.length, before + 1, `${method} ${url}`);
      const [forwarded, actualContext, options] = calls.at(-1);
      const clean = new URL(url);
      clean.search = ''; clean.hash = '';
      assert.equal(forwarded.url, clean.href);
      assert.equal(forwarded.method, method);
      assert.deepEqual(Object.fromEntries(forwarded.headers), { ...allowedHeaders, 'user-agent': userAgent });
      assert.equal(actualContext, context);
      assert.deepEqual(options, { websiteId });
    }
    for (const host of hosts) {
      for (const path of paths) {
        for (const method of ['GET', 'HEAD']) {
          checkAllowed(`https://${host}${path}?token=query-secret#fragment-secret`, method);
        }
        if (path !== '/') checkAllowed(`https://${host}${path}/`);
      }
      checkAllowed(`https://${host}/`, 'GET', chrome);
      checkAllowed(`https://${host}:443/`);
    }
    checkAllowed('https://WWW.1CV.APP/');
    const rejected = [
      'https://example.com/', 'https://preview.vercel.app/',
      'https://1cv.app.example.com/', 'https://www.1cv.app.example.com/',
      'https://sub.1cv.app/',
      ...hosts.flatMap(host => [
        `http://${host}/`, `https://${host}:444/`,
        `https://user:password@${host}/`, `https://user@${host}/`,
        `https://:password@${host}/`, `https://${host}/person/private-id`,
        `https://${host}/api/private`, `https://${host}/unknown`,
        `https://${host}/community//`,
      ]),
    ];
    for (const url of rejected) {
      const before = calls.length;
      // Native Request forbids userinfo; request-like input reaches the URL guard.
      assertNext(proxy({ url, method: 'GET', headers: new Headers({
        ...headers, host: 'www.1cv.app', 'x-forwarded-host': 'www.1cv.app',
      }) }, context));
      assert.equal(calls.length, before, url);
    }
    for (const host of hosts) {
      for (const method of ['POST', 'OPTIONS']) {
        const before = calls.length;
        assertNext(proxy(new Request(`https://${host}/`, { method, headers }), context));
        assert.equal(calls.length, before, method);
      }
    }
  } finally {
    hook.deregister();
    delete globalThis[key];
  }
});

test('real SDK sends sanitized crawler events per host and filters normal browsers', async () => {
  const originalFetch = globalThis.fetch;
  const sent = [];
  const tasks = [];
  // Catch every endpoint without delegating to the network, even on failure.
  globalThis.fetch = async (url, init) => {
    sent.push({ url, init });
    return new Response('{}');
  };
  try {
    const { default: proxy } = await import('../proxy.js?real-sdk-test');
    const context = { waitUntil(task) { tasks.push(task); } };
    for (const host of hosts) {
      const before = sent.length;
      const scheduled = tasks.length;
      assertNext(proxy(new Request(`https://${host}/`, { headers }), context));
      await Promise.all(tasks);
      assert.equal(tasks.length, scheduled + 1);
      assert.equal(sent.length, before + 1);
      const { url, init } = sent.at(-1);
      assert.equal(url, 'https://datafa.st/api/ai-crawls');
      assert.equal(init.method, 'POST');
      assert.deepEqual(init.headers, { 'Content-Type': 'application/json' });
      assert.deepEqual(JSON.parse(init.body), {
        websiteId, domain: host, href: `https://${host}/`, referrer: null,
        ai: { provider: 'OpenAI', agent: 'GPTBot', category: 'training', userAgent: crawler,
          ip: '192.0.2.1', source: 'server_middleware' },
      });
      assertNext(proxy(new Request(`https://${host}/?token=query-secret#fragment-secret`, { headers }), context));
      await Promise.all(tasks);
      assert.equal(sent.length, before + 2);
      assert.equal(JSON.parse(sent.at(-1).init.body).href, `https://${host}/`);
      assert.doesNotMatch(sent.at(-1).init.body, /query-secret|fragment-secret|cookie-secret|authorization-secret|referrer-secret|spoof/);
      const humans = sent.length;
      const humanTasks = tasks.length;
      assertNext(proxy(new Request(`https://${host}/`, { headers: { 'user-agent': chrome } }), context));
      await Promise.all(tasks);
      assert.equal(sent.length, humans);
      assert.equal(tasks.length, humanTasks);
    }
  } finally {
    await Promise.all(tasks);
    globalThis.fetch = originalFetch;
  }
});
