import CustomerNavbar from "@/components/navigation/CustomerNavbar";

export default function CustomerHome() {
  return (
    <>
      {/* Top Navigation */}
      <CustomerNavbar />

      {/* Page Content */}
      <main className="min-h-screen bg-gradient-to-br from-indigo-900 to-purple-900 text-white flex items-center justify-center">
        <div className="bg-white/10 backdrop-blur p-10 rounded-2xl text-center space-y-4">
          <h1 className="text-4xl font-bold text-yellow-300">
            Customer App
          </h1>

          <p className="text-indigo-200">
            Tailwind is working ✅
          </p>

          <button className="bg-yellow-400 text-black px-6 py-3 rounded-xl font-semibold hover:bg-yellow-300">
            Shop Now
          </button>
        </div>
      </main>
    </>
  );
}
