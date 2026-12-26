import type { NextFunction, Request, RequestHandler, Response } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function hostname(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/**
 * CSRF guard: refuse state-changing requests that a browser sent from another site.
 *
 * CORS only stops other sites READING responses; "simple" and body-less POSTs still
 * execute. Requests with neither header come from non-browser clients, which CSRF
 * doesn't apply to, so they pass.
 */
export function rejectCrossSiteWrites(allowedOrigins: string[]): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (SAFE_METHODS.has(req.method)) return next();

    const site = req.get('sec-fetch-site');
    const origin = req.get('origin');

    if (site === 'same-origin' || site === 'none') return next();
    if (origin && allowedOrigins.includes(origin)) return next();
    if (!site) {
      if (!origin) return next();
      // Browsers omit Sec-Fetch-Site on plain-HTTP LAN addresses. Compare hostnames
      // only: nginx forwards $host, which has no port.
      const from = hostname(origin);
      if (from && from === hostname(`http://${req.get('host') ?? ''}`)) return next();
    }
    res.status(403).json({ statusCode: 403, message: 'Cross-site request blocked' });
  };
}
