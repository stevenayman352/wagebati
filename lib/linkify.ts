const URL_RE = /((?:https?:\/\/|www\.)[^\s<]+)/gi;

function normalizeHref(raw: string): string | null {
  const href = raw.startsWith("www.") ? `https://${raw}` : raw;
  try {
    const url = new URL(href);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

function trimTrailingPunctuation(url: string): { href: string; trailing: string } {
  let href = url;
  let trailing = "";
  while (/[),.!?;:\]"'>]+$/.test(href)) {
    trailing = href.slice(-1) + trailing;
    href = href.slice(0, -1);
  }
  return { href, trailing };
}

export function extractLinks(text: string | null | undefined): string[] {
  if (!text) return [];
  const seen = new Set<string>();
  const links: string[] = [];
  for (const match of text.matchAll(URL_RE)) {
    const { href: raw } = trimTrailingPunctuation(match[1] ?? "");
    const href = normalizeHref(raw);
    if (!href || seen.has(href)) continue;
    seen.add(href);
    links.push(href);
  }
  return links;
}

export function externalHref(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return url;
    return parsed.toString();
  } catch {
    return url;
  }
}

export function splitLinkifiedText(text: string) {
  const parts: Array<{ type: "text" | "link"; value: string; href?: string }> = [];
  let last = 0;
  for (const match of text.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    const rawMatch = match[1] ?? "";
    const { href: rawHref, trailing } = trimTrailingPunctuation(rawMatch);
    const href = normalizeHref(rawHref);
    if (!href) continue;
    if (start > last) parts.push({ type: "text", value: text.slice(last, start) });
    parts.push({ type: "link", value: rawHref, href });
    last = start + rawMatch.length - trailing.length;
    if (trailing) {
      parts.push({ type: "text", value: trailing });
      last = start + rawMatch.length;
    }
  }
  if (last < text.length) parts.push({ type: "text", value: text.slice(last) });
  return parts;
}
