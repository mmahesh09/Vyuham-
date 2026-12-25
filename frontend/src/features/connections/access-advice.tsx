"use client";

import { InlineAlert } from "@/components/app/inline-alert";

type Access = { can_write?: boolean | null; on_replica?: boolean | null; read_only_sql?: string | null };

/** Says so when a connection's user can change data, with the SQL for one that can't. Nothing to say: renders nothing. */
export function WriteAccessWarning({ access }: { access: Access }) {
  if (!access.can_write) return null;
  return (
    <InlineAlert>
      <div className="flex min-w-0 flex-col gap-2">
        <p>This user can change data. Vyuham only reads, but a read-only user is safer.</p>
        {access.read_only_sql && (
          <details>
            <summary className="cursor-pointer font-medium">SQL to create a read-only user</summary>
            <pre className="mt-2 overflow-x-auto rounded-lg border border-line bg-surface p-3 text-[12.5px] leading-relaxed text-text select-all">
              {access.read_only_sql}
            </pre>
            <p className="mt-2">Run it as an admin with your own password, then connect as vyuham_reader.</p>
          </details>
        )}
      </div>
    </InlineAlert>
  );
}

/** Refreshes read whole tables, so point people at a replica when this isn't one. */
function ReplicaHint({ access }: { access: Access }) {
  if (access.on_replica !== false) return null;
  return (
    <p className="text-[13px] text-muted">
      This is your main database. If you have a read replica, connect to that instead, so refreshes never compete with your app.
    </p>
  );
}

export function AccessAdvice({ access }: { access: Access }) {
  if (!access.can_write && access.on_replica !== false) return null;
  return (
    <div className="mt-3 flex flex-col gap-3">
      <WriteAccessWarning access={access} />
      <ReplicaHint access={access} />
    </div>
  );
}
