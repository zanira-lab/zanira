export default function AdminHome() {
  return (
    <main className="min-h-screen bg-black text-white flex items-center justify-center">
      <div className="bg-zinc-900 border border-zinc-700 p-10 rounded-2xl shadow-xl text-center space-y-4">
        <h1 className="text-4xl font-bold text-blue-400">
          Admin Dashboard
        </h1>
        <p className="text-zinc-300">
          Tailwind is working ✅
        </p>
        <button className="px-6 py-3 bg-blue-600 hover:bg-blue-500 rounded-lg font-semibold">
          Admin Action
        </button>
      </div>
    </main>
  );
}
