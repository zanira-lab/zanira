export default function VendorHome() {
  return (
    <main className="min-h-screen bg-emerald-950 text-white flex items-center justify-center">
      <div className="bg-emerald-900/60 p-10 rounded-2xl border border-emerald-700 text-center space-y-4">
        <h1 className="text-4xl font-bold text-emerald-400">
          Vendor Portal
        </h1>
        <p className="text-emerald-200">
          Tailwind is working ✅
        </p>
        <div className="grid grid-cols-3 gap-4 mt-4">
          <div className="bg-emerald-700 p-4 rounded">Orders</div>
          <div className="bg-emerald-700 p-4 rounded">Products</div>
          <div className="bg-emerald-700 p-4 rounded">Revenue</div>
        </div>
      </div>
    </main>
  );
}
