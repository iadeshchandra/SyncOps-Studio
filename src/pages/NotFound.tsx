import { Link } from 'react-router-dom';
import Header from '../components/Header';
import Footer from '../components/Footer';

export default function NotFound() {
  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-24 pt-20 sm:px-6">
        <p className="eyebrow">404 · page not found</p>
        <h1 className="h-display mt-3 max-w-2xl text-4xl sm:text-5xl">That page isn't here.</h1>
        <p className="mt-4 max-w-xl leading-relaxed text-slate-400">
          The address may be mistyped, or the page may have moved. Nothing is broken on your side — here are the
          places most visitors want instead:
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link to="/" className="btn-primary">Back to the homepage</Link>
          <Link
            to="/tools"
            className="inline-flex items-center justify-center rounded-md border border-slate-700 bg-slate-900/60 px-4 py-2 text-sm font-semibold text-slate-200 transition-colors hover:border-slate-500"
          >
            Try the free tools
          </Link>
          <Link
            to="/pricing"
            className="inline-flex items-center justify-center rounded-md border border-slate-700 bg-slate-900/60 px-4 py-2 text-sm font-semibold text-slate-200 transition-colors hover:border-slate-500"
          >
            See pricing
          </Link>
          <Link
            to="/contact"
            className="inline-flex items-center justify-center rounded-md border border-slate-700 bg-slate-900/60 px-4 py-2 text-sm font-semibold text-slate-200 transition-colors hover:border-slate-500"
          >
            Contact the studio
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
