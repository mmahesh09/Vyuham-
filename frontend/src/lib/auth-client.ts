"use client";

import { passkeyClient } from "@better-auth/passkey/client";
import { inferAdditionalFields, oneTimeTokenClient, twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

// Same origin as the app; Better Auth's handler lives at /api/auth/*.
export const authClient = createAuthClient({
  plugins: [
    // Mirrors `user.additionalFields` in src/lib/auth.ts.
    inferAdditionalFields({
      user: { company: { type: "string", required: false }, privacyConsentVersion: { type: "string", required: false } },
    }),
    // No redirect here: useLogin sends the user to /login/two-factor itself, so it never races the /home redirect.
    twoFactorClient(),
    passkeyClient(),
    // The desktop app's browser sign-in handoff (src/app/desktop).
    oneTimeTokenClient(),
  ],
});
