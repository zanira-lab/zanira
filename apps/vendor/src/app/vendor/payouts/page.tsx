"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { FeatureGate } from "@/components/tier/FeatureGate";
import { hasFeature } from "@/lib/tier/gates";
import { mockMeStandard } from "@/lib/tier/mock";

export default function VendorPayoutsPage() {
  const me = mockMeStandard;

  const fastPayout = hasFeature(me, "fastPayout");

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>Payouts</CardTitle>
          <div className="mt-1 text-sm text-slate-600">
            Manage payout schedule, payout method, and payout history.
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border bg-white p-5">
              <div className="text-sm font-bold text-slate-900">Payout schedule</div>
              <div className="mt-2 text-sm text-slate-700">
                {me.tier === "premium" ? (
                  <>Premium payouts: <b>T+3 / T+5</b> (faster)</>
                ) : (
                  <>Standard payouts: <b>T+14</b> (risk protection)</>
                )}
              </div>
              <div className="mt-3 text-xs text-slate-600">
                Hook: next payout date, reserve holds, settlement rules.
              </div>
            </div>

            <div className="rounded-2xl border bg-white p-5">
              <div className="text-sm font-bold text-slate-900">Payout method</div>
              <div className="mt-3 grid gap-2">
                <Select defaultValue="mobile_money">
                  <option value="mobile_money">Mobile Money</option>
                  <option value="bank">Bank Transfer</option>
                </Select>
                <Input placeholder="Account / Wallet number" />
                <Button onClick={() => alert("Hook: save payout method")}>Save</Button>
              </div>
            </div>
          </div>

          <div className="mt-4">
            <FeatureGate
              me={me}
              allowed={fastPayout}
              title="Instant / Fast payout"
              desc="Premium vendors can request faster settlements (optional, risk-scored)."
            >
              <div className="rounded-2xl border bg-white p-5">
                <div className="text-sm font-bold text-slate-900">Fast payout request</div>
                <div className="mt-2 text-sm text-slate-700">
                  Hook: risk scoring, limits, fees, and audit.
                </div>
                <Button className="mt-3" onClick={() => alert("Hook: request fast payout")}>Request payout</Button>
              </div>
            </FeatureGate>
          </div>

          <div className="mt-4 rounded-2xl border bg-white p-5">
            <div className="text-sm font-bold text-slate-900">Payout history</div>
            <div className="mt-2 text-sm text-slate-700">
              Hook: table (date, amount, status, reference, fees).
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
