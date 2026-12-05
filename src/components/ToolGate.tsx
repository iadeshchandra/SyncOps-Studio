import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Wrench } from 'lucide-react';
import Header from './Header';
import Footer from './Footer';
import { useAllTools } from '../lib/tools';

/**
 * Route gate for one free tool. A tool the owner hid in the console
 * (Studio Console → Tools) never renders its page: the visitor sees
 * the same "isn't published here" state the extension pages use, with
 * a way back to the hub. 'Soon' tools still render their page — the
 * hub simply doesn't link them, exactly as a code-default 'soon' tool
 * behaved before this gate existed.
 *
 * Deliberately NOT loading-gated: the config store starts on the code
 * defaults and the saved map lands a moment later, so blocking on the
 * load would flash a "Loading…" screen on every tool visit. A hidden
 * tool can therefore show briefly on a cold load before the saved map
 * arrives — the same config-wins behaviour as the service lines.
 */
export default function ToolGate({ slug, children }: { slug: string; children: ReactNode }) {
  const { tools } = useAllTools();
  const tool = tools.find((t) => t.slug === slug);
  if (tool && tool.status === 'hidden') {
    return (
      <div className="min-h-screen bg-slate-950">
        <Header />
        <main id="main" className="mx-auto max-w-3xl px-4 pb-20 pt-16 text-center sm:px-6">
          <Wrench className="mx-auto h-10 w-10 text-slate-600" />
          <h1 className="h-display mt-5 text-2xl">This tool isn&apos;t available here</h1>
          <p className="mt-3 leading-relaxed text-slate-400">
            It may be hidden or not built yet. The hub lists every tool that is live.
          </p>
          <Link to="/tools" className="btn-primary mt-6 inline-flex">
            See all free tools <ArrowRight className="h-4 w-4" />
          </Link>
        </main>
        <Footer />
      </div>
    );
  }
  return <>{children}</>;
}
