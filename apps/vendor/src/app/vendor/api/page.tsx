"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FeatureGate } from "@/components/tier/FeatureGate";
import { hasFeature } from "@/lib/tier/gates";
import { mockMeStandard } from "@/lib/tier/mock";

export default function VendorApiPage() {
  const me = mockMeStandard;
  const apiAccess = hasFeature(me, "apiAccess");

  const [webhookUrl, setWebhookUrl] = useState("");

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>API & Webhooks</CardTitle>
          <div className="mt-1 text-sm text-slate-600">
            Integrate inventory sync, order events, and automation (Premium).
          </div>
        </CardHeader>
        <CardContent>
          <FeatureGate
            me={me}
            allowed={apiAccess}
            title="API keys"
            desc="Generate API keys and set webhooks. All keys must be scoped and revocable."
          >
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border bg-white p-5">
                <div className="text-sm font-bold text-slate-900">API keys</div>
                <div className="mt-2 text-sm text-slate-700">
                  Hook: create key, show once, revoke, rotate.
                </div>
                <div className="mt-3 flex gap-2">
                  <Button onClick={() => alert("Hook: create key (show once)")}>Create key</Button>
                  <Button variant="outline" onClick={() => alert("Hook: list keys")}>Refresh</Button>
                </div>
                <div className="mt-3 text-xs text-slate-600">
                  Security: never store raw keys, store hash + last4, bind to vendorId, rate-limit.
                </div>
              </div>

              <div className="rounded-2xl border bg-white p-5">
                <div className="text-sm font-bold text-slate-900">Webhooks</div>
                <div className="mt-3 grid gap-2">
                  <Input
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="Webhook URL (https://...)"
                  />
                  <Button onClick={() => alert("Hook: save webhook + verify challenge")}>Save webhook</Button>
                </div>
                <div className="mt-3 text-xs text-slate-600">
                  Hook: signed payloads, retries, dead-letter, event types: order.created, order.shipped, payout.paid.
                </div>
              </div>
            </div>
          </FeatureGate>
        </CardContent>
      </Card>
    </div>
  );
}
