"use client";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

export default function ImportPage() {
  const sp = useSearchParams();
  const [url, setUrl] = useState("");

  useEffect(() => {
    const u = sp.get("url");
    if (u) setUrl(u);
  }, [sp]);

  return (
    <main className="p-6">
      <h1 className="text-2xl font-bold mb-4">Import Product</h1>
      <input
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="Paste product link"
        className="w-full max-w-2xl border rounded-lg px-4 py-3"
      />
      {/* Your existing import logic uses `url` */}
    </main>
  );
}
