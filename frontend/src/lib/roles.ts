import type { Role } from "@/lib/api/client";

/** Role names as people read them. "data_engineer" was called "analyst" before 2026-12. */
export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  data_engineer: "Data engineer",
  viewer: "Viewer",
};
export const ROLE_PLURAL: Record<Role, string> = {
  owner: "Owners",
  admin: "Admins",
  data_engineer: "Data engineers",
  viewer: "Viewers",
};
/** What each role can do, in one line (app/permissions.py is the source of truth). */
export const ROLE_HINT: Record<Role, string> = {
  owner: "Everything, including billing and transferring the organization",
  admin: "Members, settings, data sources, model deployment, guardrails and AI provider keys",
  data_engineer: "Data, pipelines, SQL, dashboards, models, AI apps and evaluations",
  viewer: "Dashboards, reports and shared data; moves tasks assigned to them",
};
/** Roles that can be given to someone; ownership moves only by transfer. */
export const ASSIGNABLE_ROLES: Role[] = ["admin", "data_engineer", "viewer"];

/** A role from the API as a label, also for values an older server may still send. */
export const roleLabel = (role: string) => ROLE_LABEL[(role === "analyst" ? "data_engineer" : role) as Role] ?? role;
