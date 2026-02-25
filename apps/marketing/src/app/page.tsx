export default function MarketingHome() {
  return (
    <main className="min-h-screen bg-rose-950 text-white flex items-center justify-center">
      <div className="max-w-xl text-center space-y-6">
        <h1 className="text-5xl font-extrabold text-rose-400">
          Zanira Marketing
        </h1>
        <p className="text-rose-200 text-lg">
          Influencer • Campaign • Growth Platform
        </p>
        <div className="flex gap-4 justify-center">
          <span className="px-4 py-2 bg-rose-700 rounded-full">
            Affiliates
          </span>
          <span className="px-4 py-2 bg-rose-700 rounded-full">
            Campaigns
          </span>
          <span className="px-4 py-2 bg-rose-700 rounded-full">
            Tracking
          </span>
        </div>
      </div>
    </main>
  );
}
