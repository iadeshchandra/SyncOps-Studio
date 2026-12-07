import type { MouseEvent, ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useSiteConfig } from '../lib/siteConfig';
import { FOOTER_LINKS } from '../data/content';

function JumpLink({ to, children }: { to: string; children: ReactNode }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    if (pathname !== '/') {
      navigate(`/${to}`);
      let tries = 0;
      const t = window.setInterval(() => {
        const el = document.querySelector(to);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          window.clearInterval(t);
        }
        tries += 1;
        if (tries > 40) window.clearInterval(t);
      }, 100);
    } else {
      document.querySelector(to)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };
  return (
    <a
      href={to}
      onClick={handle}
      className="block py-1.5 text-sm text-slate-400 transition-colors hover:text-slate-100"
    >
      {children}
    </a>
  );
}

export default function Footer() {
  const { config } = useSiteConfig();
  return (
    <footer className="border-t border-slate-800/80 bg-black/60">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="eyebrow mb-4">Studio</p>
          {(config.footerLinks ?? FOOTER_LINKS).map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className="block py-1.5 text-sm text-slate-400 transition-colors hover:text-slate-100"
            >
              {l.label}
            </Link>
          ))}
        </div>

        <div>
          <p className="eyebrow mb-4">Services</p>
          <Link to="/services/capi" className="block py-1.5 text-sm text-slate-400 transition-colors hover:text-slate-100">
            Server-Side Tracking & CAPI Setup
          </Link>
          <Link to="/services/analytics" className="block py-1.5 text-sm text-slate-400 transition-colors hover:text-slate-100">
            Analytics &amp; Pixel Setup
          </Link>
          <Link to="/services/appdev" className="block py-1.5 text-sm text-slate-400 transition-colors hover:text-slate-100">
            AI-Accelerated App Builds
          </Link>
          <Link to="/services/chatgpt-ads" className="block py-1.5 text-sm text-slate-400 transition-colors hover:text-slate-100">
            ChatGPT Ads Measurement
          </Link>
          <Link to="/services/deep-test" className="block py-1.5 text-sm text-slate-400 transition-colors hover:text-slate-100">
            Deep Test for AI-Built Apps
          </Link>
          <Link to="/services/assurance" className="block py-1.5 text-sm text-slate-400 transition-colors hover:text-slate-100">
            Measurement Assurance
          </Link>
          <Link to="/quote" className="block py-1.5 text-sm text-slate-400 transition-colors hover:text-slate-100">
            Get a Quote
          </Link>
          <JumpLink to="#pricing">Single-Platform CAPI Setup</JumpLink>
          <JumpLink to="#auditor">Tracking audit</JumpLink>
          <JumpLink to="#calculator">ROAS hemorrhage calculator</JumpLink>
        </div>

        <div>
          <p className="eyebrow mb-4">Resources</p>
          <Link to="/labs" className="block py-1.5 text-sm text-slate-400 transition-colors hover:text-slate-100">
            Payload builder
          </Link>
          <Link to="/labs" className="block py-1.5 text-sm text-slate-400 transition-colors hover:text-slate-100">
            CNAME record generator
          </Link>
          <Link to="/client/login" className="block py-1.5 text-sm text-slate-400 transition-colors hover:text-slate-100">
            Client login
          </Link>
        </div>

        <div>
          <p className="eyebrow mb-4">Contact</p>
          <div className="space-y-2 font-mono text-xs text-slate-400">
            <p>
              <span className="text-slate-400">email&nbsp;&nbsp;&nbsp;</span>
              <a href={`mailto:${config.contactEmail}`} className="transition-colors hover:text-slate-100">
                {config.contactEmail}
              </a>
            </p>
            <p>
              <span className="text-slate-400">response&nbsp;</span>{config.responseSla}
            </p>
            <p>
              <span className="text-slate-400">uptime&nbsp;&nbsp;&nbsp;</span>
              <span className="text-emerald-400">99.99% target</span>
            </p>
            <p>
              <span className="text-slate-400">edge&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</span>
              <span className="text-slate-300">edge dispatch design</span>
            </p>
          </div>
          <Link
            to="/status"
            className="mt-5 inline-flex items-center gap-2 rounded-md border border-emerald-800/60 bg-emerald-950/60 px-3 py-2 font-mono text-[11px] tracking-[0.12em] text-emerald-300 transition-colors hover:border-emerald-600"
          >
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse-dot" />
            STATUS · DESIGN TARGETS & DRILLS
          </Link>
        </div>
      </div>

      <div className="border-t border-slate-800/60">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
          <p className="eyebrow mb-3">Connect with the Architect</p>
          <p className="max-w-2xl text-sm leading-relaxed text-slate-400">
            Direct access to the architect who does the work — no account
            managers, no hand-offs, no ticket queue. Pick the channel you
            already live in:
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <a
              href="https://www.fiverr.com/adesh_chandra"
              target="_blank"
              rel="noreferrer"
              className="rounded-md border border-slate-800 bg-slate-900/40 px-4 py-2 text-sm font-semibold text-slate-200 transition-colors hover:border-slate-600 hover:text-white"
            >
              Fiverr — Level 1 Seller · 4.9★ (323 reviews)
            </a>
            <a
              href="https://wa.me/8801608533529"
              target="_blank"
              rel="noreferrer"
              className="rounded-md border border-slate-800 bg-slate-900/40 px-4 py-2 text-sm font-semibold text-slate-200 transition-colors hover:border-slate-600 hover:text-white"
            >
              WhatsApp — +880 1608-533529
            </a>
            <a
              href="mailto:iadeshchandra@gmail.com"
              className="rounded-md border border-slate-800 bg-slate-900/40 px-4 py-2 text-sm font-semibold text-slate-200 transition-colors hover:border-slate-600 hover:text-white"
            >
              Email — iadeshchandra@gmail.com
            </a>
          </div>
        </div>
      </div>

      <div className="border-t border-slate-800/60">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-6 sm:flex-row sm:px-6">
          <p className="text-xs text-slate-400">© 2026 SyncOps Studio. All rights reserved.</p>
          <p className="font-mono text-[11px] tracking-[0.18em] text-slate-400">
            BUILT FOR SIGNAL FIDELITY
          </p>
        </div>
      </div>
    </footer>
  );
}
