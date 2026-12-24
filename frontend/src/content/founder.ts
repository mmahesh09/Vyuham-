/**
 * "Who builds Vyuham" on the About page. The section stays off the page while this is null.
 * Real details only, from the founder: `photo` is a path under public/, `story` is one string per paragraph.
 */
export type Founder = { name: string; photo: string; story: string[] };

export const FOUNDER = null as Founder | null;
