/** Choices the public request form offers. Mirrors Database and TeamSize in backend/app/routers/pilots.py. */
export const DATABASES = [
  ["postgres", "PostgreSQL"],
  ["mysql", "MySQL"],
  ["other", "Something else"],
] as const;
export const TEAM_SIZES = ["1-10", "11-50", "51-200", "200+"] as const;
