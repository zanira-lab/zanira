"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { FeatureGate } from "@/components/tier/FeatureGate";
import { hasFeature } from "@/lib/tier/gates";
import { mockMeStandard } from "@/lib/tier/mock";

export default function VendorPromotionsPage() {
  const me = mockMeStandard;
  const promoEligible = hasFeature(me, "promoEligible");

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>Promotions</CardTitle>
          <div className="mt-1 text-sm text-slate-600">
            Create coupons, discounts, and promotional rules.
          </div>
        </CardHeader>
        <CardContent>
          <FeatureGate
            me={me}
            allowed={promoEligible}
            title="Coupons & Discount Rules"
            desc="Available for Premium vendors: coupon codes, min basket rules, category targeting."
          >
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border bg-white p-5">
                <div className="text-sm font-bold text-slate-900">Create coupon</div>
                <div className="mt-3 grid gap-2">
                  <Input placeholder="Code (e.g. SAVE10)" />
                  <Input placeholder="Discount % (e.g. 10)" type="number" />
                  <Input placeholder="Min order amount (XOF)" type="number" />
                  <Input placeholder="Expires (YYYY-MM-DD)" />
                  <Button onClick={() => alert("Hook: create coupon")}>Create</Button>
                </div>
              </div>

              <div className="rounded-2xl border bg-white p-5">
                <div className="text-sm font-bold text-slate-900">Active promotions</div>
                <div className="mt-2 text-sm text-slate-700">
                  Hook: list coupons, usage, remaining budget, disable.
                </div>
              </div>
            </div>
          </FeatureGate>

          <div className="mt-4 rounded-2xl border bg-white p-5">
            <div className="text-sm font-bold text-slate-900">Basics (available to all)</div>
            <div className="mt-2 text-sm text-slate-700">
              Hook: simple price drops and limited-time offers (optional for Standard).
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
