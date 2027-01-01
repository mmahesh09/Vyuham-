/** Bump when the privacy policy changes; signup records which version the user agreed to (DPDP Act s.6(10)). */
export const PRIVACY_VERSION = "2027-01-02";

/**
 * Facts only the founders can supply. While one is null, the legal pages say it hasn't been published yet: never put
 * a bracketed placeholder or a guess here. The DPDP Act requires a named Data Fiduciary and a reachable grievance
 * contact, so fill these in, and have a lawyer review the privacy policy and terms, before launch.
 */
export const LEGAL: Record<"entity" | "address" | "grievanceOfficer" | "grievanceEmail" | "supportEmail" | "hosting" | "courts", string | null> = {
  entity: null, // registered company name
  address: null, // registered office address
  grievanceOfficer: null, // full name
  grievanceEmail: null, // a monitored mailbox
  supportEmail: null, // a monitored mailbox
  hosting: null, // where customer data is stored; render.yaml asks for Singapore, confirm it and the database's region
  courts: null, // the city whose courts have jurisdiction
};
