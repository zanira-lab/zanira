import Link from "next/link";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-gray-100 flex flex-col">
      <div className="py-6 flex justify-center">
        <Link href="/" className="text-2xl font-bold text-black">
          Zanira
        </Link>
      </div>

      <div className="flex flex-1 justify-center px-4">{children}</div>

      <footer className="py-6 text-center text-xs text-gray-500">
        © {new Date().getFullYear()} Zanira. All rights reserved.
      </footer>
    </div>
  );
}
