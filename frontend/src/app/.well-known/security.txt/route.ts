import { SECURITY_EMAIL, SITE_URL } from "@/lib/site";

// Rebuilt at most daily so `Expires` keeps moving forward without a deploy.
export const revalidate = 86400;

/** RFC 9116 security.txt: where to report a vulnerability. /security.txt redirects here (next.config.ts). */
export function GET() {
  const expires = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  expires.setUTCHours(0, 0, 0, 0);

  const body = [
    ...(SECURITY_EMAIL ? [`Contact: mailto:${SECURITY_EMAIL}`] : []),
    `Contact: ${SITE_URL}/support-center#contact`,
    `Expires: ${expires.toISOString()}`,
    "Preferred-Languages: en",
    `Canonical: ${SITE_URL}/.well-known/security.txt`,
    `Policy: ${SITE_URL}/terms`,
    "",
  ].join("\n");

  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
