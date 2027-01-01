import { trackAICrawlerRequest } from "@datafast/ai-crawl";
import { next } from "@vercel/functions";

export const config = {
  matcher: [
    "/", "/start", "/community", "/privacy", "/terms", "/cookie-policy", "/imprint",
    "/robots.txt", "/sitemap.xml", "/llms.txt", "/llms-full.txt",
  ],
};

const publicPaths = new Set(config.matcher);

export default function proxy(request, context) {
  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/$/, "") || "/";
  if (
    ["1cv.app", "www.1cv.app"].includes(url.hostname) &&
    url.protocol === "https:" &&
    !url.port &&
    !url.username &&
    !url.password &&
    ["GET", "HEAD"].includes(request.method) &&
    publicPaths.has(pathname)
  ) {
    url.search = "";
    url.hash = "";
    const headers = new Headers();
    for (const name of [
      "user-agent", "cf-connecting-ip", "x-real-ip", "x-vercel-forwarded-for", "x-forwarded-for",
    ]) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    trackAICrawlerRequest(new Request(url, { method: request.method, headers }), context, {
      websiteId: "dfid_NfWJyZ6h8ukCyyYbi8Zsa",
    });
  }
  return next();
}
