import Link from "next/link";
import { UserButton } from "@clerk/nextjs";
import { AppNav } from "@/components/app-nav";
import { EnsureUser } from "@/components/ensure-user";

export default function AppLayout({ children }: LayoutProps<"/app">) {
  return (
    <div className="mx-auto w-full max-w-4xl px-6 py-8">
      <header className="flex items-center justify-between gap-4">
        <Link href="/" className="font-display text-xl font-semibold">
          LendLoop
        </Link>
        <UserButton />
      </header>
      <EnsureUser>
        <AppNav />
        <main className="mt-8">{children}</main>
      </EnsureUser>
    </div>
  );
}
