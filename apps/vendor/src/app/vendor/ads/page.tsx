"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { FeatureGate } from "@/components/tier/FeatureGate";
import { hasFeature } from "@/lib/tier/gates";
import { mockMeStandard } from "@/lib/tier/mock";

export default function VendorAdsPage() {
  const me = mockMeStandard;
  const adsTools = hasFeature(me, "adsTools");

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>Ads & Campaigns</CardTitle>
          <div className="mt-1 text-sm text-slate-600">
            Promote products, track ROI, and bid for visibility (Premium).
          </div>
        </CardHeader>
        <CardContent>
          <FeatureGate
            me={me}
            allowed={adsTools}
            title="Campaign builder"
            desc="Create campaigns with budgets, targeting, and reporting."
          >
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border bg-white p-5">
                <div className="text-sm font-bold text-slate-900">Create campaign</div>
                <div className="mt-3 grid gap-2">
                  <Input placeholder="Campaign name" />
                  <Select defaultValue="search">
                    <option value="search">Search boost</option>
                    <option value="featured">Featured slot</option>
                    <option value="category">Category placement</option>
                  </Select>
                  <Input placeholder="Daily budget (XOF)" type="number" />
                  <Input placeholder="Bid (XOF)" type="number" />
                  <Button onClick={() => alert("Hook: create campaign")}>Launch</Button>
                </div>
                <div className="mt-3 text-xs text-slate-600">
                  Hook: approvals, brand safety, and fraud limits.
                </div>
              </div>

              <div className="rounded-2xl border bg-white p-5">
                <div className="text-sm font-bold text-slate-900">Performance</div>
                <div className="mt-2 text-sm text-slate-700">
                  Hook: impressions, clicks, conversion, spend, ROI.
                </div>
              </div>
            </div>
          </FeatureGate>
        </CardContent>
      </Card>
    </div>
  );
}
