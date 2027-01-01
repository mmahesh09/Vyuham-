/** Mirrors PublicCompany in backend/app/routers/showcase.py. */
export type PublicCompany = {
  id: string;
  name: string;
  website_url: string;
  description: string | null;
  case_study_url: string | null;
  logo_version: number;
};
