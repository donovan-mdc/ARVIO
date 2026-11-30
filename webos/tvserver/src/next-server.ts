// Minimal next/server for ARVIO's route handlers outside Next.js.
type CookieOpts = { httpOnly?: boolean; secure?: boolean; sameSite?: string; path?: string; maxAge?: number };

function parseCookies(header: string | null) {
  const map = new Map<string, string>();
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) map.set(part.slice(0, i).trim(), decodeURIComponent(part.slice(i + 1).trim()));
  }
  return map;
}

export class NextRequest extends Request {
  nextUrl: URL;
  cookies: { get(name: string): { name: string; value: string } | undefined; has(name: string): boolean };
  constructor(input: string | URL | Request, init?: RequestInit) {
    super(input, init);
    this.nextUrl = new URL(this.url);
    const jar = parseCookies(this.headers.get("cookie"));
    this.cookies = {
      get: (name) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
      has: (name) => jar.has(name),
    };
  }
}

export class NextResponse extends Response {
  cookies: { set(name: string, value: string, opts?: CookieOpts): void; delete(name: string): void };
  constructor(body?: BodyInit | null, init?: ResponseInit) {
    super(body, init);
    const headers = this.headers;
    this.cookies = {
      set(name, value, o = {}) {
        const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${o.path ?? "/"}`];
        if (o.maxAge !== undefined) parts.push(`Max-Age=${o.maxAge}`);
        if (o.httpOnly) parts.push("HttpOnly");
        if (o.secure) parts.push("Secure");
        if (o.sameSite) parts.push(`SameSite=${o.sameSite[0].toUpperCase()}${o.sameSite.slice(1)}`);
        headers.append("set-cookie", parts.join("; "));
      },
      delete(name) { headers.append("set-cookie", `${name}=; Path=/; Max-Age=0`); },
    };
  }
  static json(data: unknown, init: ResponseInit = {}) {
    const headers = new Headers(init.headers);
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
    return new NextResponse(JSON.stringify(data), { ...init, headers });
  }
  static redirect(url: string | URL, init: number | ResponseInit = 307) {
    const status = typeof init === "number" ? init : init.status ?? 307;
    return new NextResponse(null, { status, headers: { location: String(url) } });
  }
  static next() { return new NextResponse(null, { status: 200 }); }
}
