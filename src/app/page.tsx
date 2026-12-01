import { Suspense } from "react";
import Link from "next/link";
import { Show, SignInButton } from "@clerk/nextjs";
import { PublicToolList } from "@/components/public-tool-list";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-16">
      <header className="flex items-center justify-between">
        <span className="font-display text-xl font-semibold">LendLoop</span>
        {/* Auth state is per request; the rest of the page can be prerendered. */}
        <Suspense fallback={<span className="h-9 w-48" />}>
          <Show when="signed-out">
            <SignInButton mode="modal">
              <button className="btn-primary">Sign in to lend or borrow</button>
            </SignInButton>
          </Show>
          <Show when="signed-in">
            <Link href="/app" className="btn-primary">
              Open the board
            </Link>
          </Show>
        </Suspense>
      </header>

      <section className="mt-20">
        <h1 className="font-display text-5xl leading-tight font-semibold tracking-tight sm:text-6xl">
          Borrow what you need.
          <br />
          Lend what you don&rsquo;t.
        </h1>
        <p className="mt-6 max-w-xl text-lg text-muted">
          The drill you use twice a year is the one your neighbour needs this weekend. LendLoop keeps track of who has
          what, who asked for it and when it is due back.
        </p>
      </section>

      <section className="mt-16" aria-labelledby="available-heading">
        <h2 id="available-heading" className="text-sm font-medium tracking-wide text-muted uppercase">
          Available right now
        </h2>
        <PublicToolList />
      </section>
    </main>
  );
}
