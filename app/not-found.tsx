import Link from "next/link";
export default function NotFound() {
  return <main className="mx-auto max-w-xl px-6 py-24"><h1>Nothing is stored at this address</h1><p className="mt-3 text-ink-2">The record may have been deleted, or the link may be incomplete.</p><Link href="/" className="btn btn-primary mt-6">Go to the dashboard</Link></main>;
}
