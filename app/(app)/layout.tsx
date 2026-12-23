import { Nav } from "@/components/nav";
import { requirePage } from "@/lib/supabase/server";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requirePage();
  return (
    <div className="lg:flex">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-sheet focus:p-2">Skip to content</a>
      <Nav email={user.email} />
      <main id="main" className="min-w-0 flex-1 px-5 py-7 sm:px-8 lg:px-11 lg:py-9"><div className="mx-auto max-w-[1180px]">{children}</div></main>
    </div>
  );
}
