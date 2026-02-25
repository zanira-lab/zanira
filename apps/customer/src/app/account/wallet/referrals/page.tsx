"use client";

type InviteStatus = "pending" | "legit" | "rejected";

type InvitedUserRow = {
  id: string;
  name: string;
  phoneMasked?: string;
  emailMasked?: string;
  joinedAt: string;
  status: InviteStatus;
  qualifiedAt?: string;
  rewardCents: number; // reward earned for this invite (0 if not yet qualified)
  currency: "USD";
  notes?: string;
};

function badgeClass(status: InviteStatus) {
  switch (status) {
    case "legit":
      return "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30";
    case "pending":
      return "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30";
    case "rejected":
      return "bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30";
  }
}

function fmtCurrency(cents: number, currency: string) {
  return (cents / 100).toLocaleString(undefined, {
    style: "currency",
    currency,
  });
}

export default function ReferralsPage() {
  // Mock data — replace later with API
  const rows: InvitedUserRow[] = [
    {
      id: "u_1",
      name: "Alex M.",
      phoneMasked: "+1 *** *** 2210",
      joinedAt: "Feb 07, 2026",
      status: "pending",
      rewardCents: 0,
      currency: "USD",
      notes: "Signed up, waiting for first qualifying order",
    },
    {
      id: "u_2",
      name: "Sarah K.",
      emailMasked: "sa***@gmail.com",
      joinedAt: "Feb 05, 2026",
      status: "legit",
      qualifiedAt: "Feb 06, 2026",
      rewardCents: 400,
      currency: "USD",
      notes: "Completed qualification",
    },
    {
      id: "u_3",
      name: "John D.",
      emailMasked: "jo***@outlook.com",
      joinedAt: "Feb 01, 2026",
      status: "legit",
      qualifiedAt: "Feb 03, 2026",
      rewardCents: 800,
      currency: "USD",
      notes: "Qualified via BNPL order",
    },
    {
      id: "u_4",
      name: "Unknown",
      phoneMasked: "+1 *** *** 9021",
      joinedAt: "Jan 29, 2026",
      status: "rejected",
      rewardCents: 0,
      currency: "USD",
      notes: "Duplicate / suspected fraud",
    },
  ];

  const total = rows.length;
  const legit = rows.filter((r) => r.status === "legit").length;
  const pending = rows.filter((r) => r.status === "pending").length;
  const rejected = rows.filter((r) => r.status === "rejected").length;
  const earned = rows.reduce((sum, r) => sum + r.rewardCents, 0);

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      {/* Header */}
      <header className="sticky top-0 z-10 border-b border-white/10 bg-zinc-950/80 backdrop-blur">
        <div className="mx-auto max-w-6xl px-4 py-4 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold">Account • Wallet • Referrals</h1>
            <p className="text-sm text-zinc-400">
              Track invites, qualification status, and earned rewards.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="/account/wallet"
              className="rounded-xl bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/15"
            >
              Back to Wallet
            </a>
            <button className="rounded-xl bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/15">
              Download CSV
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-6 space-y-6">
        {/* Summary cards */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
            <p className="text-xs text-zinc-400">Total invites</p>
            <p className="mt-1 text-2xl font-bold">{total}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
            <p className="text-xs text-zinc-400">Legit invites</p>
            <p className="mt-1 text-2xl font-bold text-emerald-300">{legit}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
            <p className="text-xs text-zinc-400">Pending</p>
            <p className="mt-1 text-2xl font-bold text-amber-300">{pending}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
            <p className="text-xs text-zinc-400">Earned (total)</p>
            <p className="mt-1 text-2xl font-bold">{fmtCurrency(earned, "USD")}</p>
            <p className="mt-1 text-xs text-zinc-500">
              Typically checkout-only rewards
            </p>
          </div>
        </section>

        {/* Controls */}
        <section className="rounded-2xl border border-white/10 bg-white/5 p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold">Invited users</h2>
              <p className="text-sm text-zinc-400">
                Status: pending → legit (qualified) or rejected.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button className="rounded-xl bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/15">
                Filter
              </button>
              <button className="rounded-xl bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/15">
                Search
              </button>
            </div>
          </div>

          {/* Table */}
          <div className="mt-5 overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="text-left text-zinc-400">
                <tr className="border-b border-white/10">
                  <th className="py-3 pr-4">Invited user</th>
                  <th className="py-3 pr-4">Joined</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 pr-4">Qualified</th>
                  <th className="py-3 pr-4 text-right">Reward</th>
                  <th className="py-3 pr-0 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-white/5">
                    <td className="py-4 pr-4">
                      <div className="font-semibold">{r.name}</div>
                      <div className="text-xs text-zinc-500">
                        {r.phoneMasked ?? r.emailMasked ?? "—"}
                      </div>
                      {r.notes ? (
                        <div className="mt-1 text-xs text-zinc-400">{r.notes}</div>
                      ) : null}
                    </td>

                    <td className="py-4 pr-4 text-zinc-300">{r.joinedAt}</td>

                    <td className="py-4 pr-4">
                      <span className={`rounded-full px-3 py-1 text-xs ${badgeClass(r.status)}`}>
                        {r.status}
                      </span>
                    </td>

                    <td className="py-4 pr-4 text-zinc-300">
                      {r.qualifiedAt ?? "—"}
                    </td>

                    <td className="py-4 pr-4 text-right font-semibold">
                      {r.rewardCents > 0 ? fmtCurrency(r.rewardCents, r.currency) : "—"}
                    </td>

                    <td className="py-4 pr-0 text-right">
                      <button className="rounded-lg bg-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/15">
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Footer hint */}
          <div className="mt-4 rounded-xl bg-zinc-950/60 p-4 ring-1 ring-white/10 text-xs text-zinc-400">
            Qualification rules are enforced by the backend. The UI reflects the current invite status.
          </div>
        </section>

        <footer className="pb-10 text-center text-xs text-zinc-500">
          Zanira • Referrals
        </footer>
      </div>
    </main>
  );
}
