# Website UX audit, January 2027 (Task 82)

Measured on the live site on 2 January 2027 before any change: 28 public pages at 1280 and 390 px, 6 of them also at
820 px. Measured again on a local copy after the changes; the results are in the last section.

## What was wrong, and what changed

| Area | Before | Now |
| --- | --- | --- |
| Space between sections | 97 px on the homepage and its sister pages, up to 288 px on the others | One value for every page, `--section-space`: 96 px on a desktop, 64 px on a phone |
| Page width and side margins | Two systems: 56 px and 64 px margins, 1160 px and up to 1480 px wide | One: `--content` and `--gutter` (24 px, 20 px on phones) |
| Page headings (h1) | Seven sizes from 46 to 115 px | One size for every page (36 to 56 px); the homepage is larger (72 px) |
| Section headings (h2) | 34, 38 and 40 px | One size, 28 to 44 px |
| Spacing steps | 2, 4, 8, 12, 16, 24, 40, 64, 96, 144 | 2, 4, 8, 12, 16, 24, 32, 48, 96, with 64 to 96 between sections |
| Line length | Up to about 165 characters | About 95 at most |
| Text motion | Section headings only | Hero word by word, then text, then buttons. Every page's heading, and supporting text and lists on scroll |
| Cookie choice | A notice with nothing to choose; three analytics services loaded for everyone | Accept, reject or choose. Nothing optional loads before that |
| Homepage wording | Formal and hard to read | Plain words that say what each part does |
| Claims | About said AI drafts SQL and pipelines today | Says it is coming soon, like the rest of the site |

## Cookie consent

- Code: `src/lib/consent.ts` (the choice), `src/lib/analytics.ts` (PostHog), `src/components/marketing/site-analytics.tsx`
  (Vercel and Umami), `src/components/marketing/cookie-consent.tsx` (banner and settings).
- The choice is kept in the visitor's browser with its date and time, for 180 days. Raise `CONSENT_VERSION` when a
  category starts to cover something new, and everyone is asked again.
- To add a tool that is not strictly necessary: load it only when `allows("…")` says so, and list it on `/cookie-policy`.
- Import `@/lib/analytics`, never `posthog-js`, or the tool loads without consent.
- Accept All and Reject Optional are the same button in the same colour.
- Marketing is listed as "Not used", without a switch, because there is nothing to switch.
- Analytics numbers will be lower from now on. They count only visitors who accept.

## Motion rules

- One movement: a 14 px rise and a fade, 0.7 s, 60 ms between neighbours. Headings sweep in line by line.
- Each plays once. Nothing bounces, flashes or repeats.
- Only text below the first screen is hidden while it waits, and only by script. Without scripts, with reduced motion and
  in print, everything is visible.
- No new packages.

## Wording that needs a lawyer

These pages are written from what the product does. They are not legal advice and have not been reviewed by a professional.

1. Whether a choice kept only in the visitor's browser is enough proof of consent under the DPDP Act, 2023, and, for
   visitors from Europe, the GDPR and ePrivacy rules.
2. The 180-day renewal period.
3. Sending usage and error data from our server to PostHog in the United States while someone is signed in, which the
   cookie choice does not control.
4. Treating the theme choice and the app's own saved settings as strictly necessary.
5. The Data Fiduciary's name and address, the Grievance Officer, a monitored mailbox, the hosting region and the courts
   with jurisdiction. They are still missing (`src/lib/legal.ts`), and the pages say so.
6. Retention periods, breach duties and the statements about processors' contracts in the privacy policy.

## Left as it is, on purpose

- The animated clouds in the hero, the demo film, the logo, the colours and the navigation's five menus.
- "Get started free" stays the main button. "Join Waitlist" is added when that page exists, so no link leads nowhere.
- There is no AI Studio page, because there is no AI Studio.
- The headline. Task 82 suggested a new one; the owner was asked and kept "All your data. One powerful workspace."

## Results after the changes

Measured on a local development copy in Chrome on 2 January 2027, one page at a time, scrolling each from top to bottom.

| Width | Pages | Sideways overflow | Text left hidden | Layout shift |
| --- | --- | --- | --- | --- |
| 1440 px, dark | 14: home, about, data engineering, platform, pricing, blog, glossary, try, integrations, developers, support center, cookie policy, privacy, solutions | None | None | 0 |
| 820 px, dark | 5: home, about, pricing, platform, cookie policy | None | None | 0.001 at most |
| 390 px, light | 12: the desktop list without glossary and solutions | None | None | 0.05 on the homepage, 0 elsewhere |
| All three widths, dark | The other 36 pages, plus glossary and solutions | None | None | Not measured |

- Consent: 19 browser checks pass, including no optional request or cookie before a choice, keyboard use, the saved date,
  withdrawal on an open page, renewal after 180 days, and focus returning to the button that opened the panel.
- Hero: the words are in by about 0.8 s, and the text and buttons by about 1.3 s.
- With reduced motion nothing is hidden or animated on the homepage. With JavaScript off, the About page's text is visible.

## Not finished or not checked

- **Sign-in and sign-up don't work on vyuham.online**, so "Get started free" can't finish there. The address set in the
  hosting settings has to change. It is a settings change, not a page change.
- The light theme was checked on phones only, and reduced motion on the homepage only.
- Lines of text were measured on the pages in the first three rows, not on the other 36.
- Some runs showed headings left hidden on two pages. In the run that counted frames, the computer was out of memory and the
  browser had stopped drawing. Repeated with memory free, both pages showed everything.
- Safari, Firefox, real phones and screen readers were not tested.
- Loading speed has to be measured on the live site. A development copy is far slower than the real one.
- /integrations showed a React hydration error on some first loads of the development copy, and none in four loads of the
  live site, which doesn't have these changes yet. Check it again after the release.
- /support-center asks the server who is signed in, so a signed-out visitor's browser logs one 401. Nothing visible breaks.
