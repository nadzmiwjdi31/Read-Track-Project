"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BookOpen, Compass, House, LogOut, Menu, MessageSquareText, Network, NotebookPen, Plus, Scale, Search, Settings, Spline, UserRound, X } from "lucide-react";
import clsx from "clsx";
import { browserDb } from "@/lib/supabase/client";

const GROUPS = [
  [{ href: "/", label: "Dashboard", icon: House }, { href: "/assistant", label: "Assistant", icon: MessageSquareText }, { href: "/search", label: "Search", icon: Search }],
  [{ href: "/library", label: "Library", icon: BookOpen }, { href: "/commonplace", label: "Commonplace book", icon: NotebookPen }, { href: "/graph", label: "Knowledge graph", icon: Network }],
  [{ href: "/profile", label: "Intellectual profile", icon: UserRound }, { href: "/observatory", label: "Thinking observatory", icon: Scale }, { href: "/evolution", label: "Opinion evolution", icon: Spline }],
  [{ href: "/discover", label: "Discovery", icon: Compass }],
];

export function Nav({ email }: { email: string }) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); router.push("/search"); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  const item = ({ href, label, icon: Icon }: (typeof GROUPS)[number][number]) => {
    const on = href === "/" ? path === "/" : path.startsWith(href);
    return (
      <li key={href}>
        <Link href={href} aria-current={on ? "page" : undefined} className={clsx("flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors", on ? "bg-navy font-medium text-white" : "text-ink-2 hover:bg-line hover:text-ink")}>
          <Icon size={16} strokeWidth={1.7} aria-hidden />{label}{href === "/search" && <kbd className={clsx("ml-auto font-sans text-xs", on ? "text-white/80" : "text-ink-3")}>Ctrl K</kbd>}
        </Link>
      </li>
    );
  };

  return (
    <>
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-rail px-4 py-2.5 lg:hidden">
        <Link href="/" className="font-serif text-lg font-medium">Mindspace</Link>
        <button type="button" className="btn btn-quiet" aria-expanded={open} aria-controls="nav" onClick={() => setOpen(!open)}>{open ? <X size={18} /> : <Menu size={18} />}<span className="sr-only">Menu</span></button>
      </div>
      <div id="nav" className={clsx("z-20 flex-col border-line bg-rail px-3 py-5 max-lg:fixed max-lg:inset-x-0 max-lg:top-[49px] max-lg:bottom-0 max-lg:overflow-y-auto lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[236px] lg:shrink-0 lg:overflow-y-auto lg:border-r", open ? "flex" : "hidden")}>
        <Link href="/" className="mb-5 px-2.5 font-serif text-xl font-medium tracking-tight max-lg:hidden">Mindspace</Link>
        <div className="mb-5 flex gap-2 px-0.5">
          <Link href="/commonplace/new" className="btn btn-plain flex-1"><Plus size={14} aria-hidden />Note</Link>
          <Link href="/library/new" className="btn btn-plain flex-1"><Plus size={14} aria-hidden />Source</Link>
        </div>
        <nav aria-label="Main">
          {GROUPS.map((g, i) => <ul key={i} className={clsx("space-y-0.5", i > 0 && "mt-3 border-t border-line pt-3")}>{g.map(item)}</ul>)}
        </nav>
        <div className="mt-auto border-t border-line pt-3">
          <ul>{item({ href: "/settings", label: "Settings", icon: Settings })}</ul>
          <button type="button" className="mt-0.5 flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm text-ink-2 hover:bg-line hover:text-ink"
            onClick={async () => { await browserDb().auth.signOut(); router.push("/login"); router.refresh(); }}><LogOut size={16} strokeWidth={1.7} aria-hidden />Sign out</button>
          <p className="mt-2 truncate px-2.5 text-xs text-ink-3" title={email}>{email}</p>
        </div>
      </div>
    </>
  );
}
