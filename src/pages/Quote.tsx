import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Loader2 } from 'lucide-react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import { useConfigPageMeta } from '../lib/meta';
import { usePageWords, usePublicServiceLines, useSiteConfig } from '../lib/siteConfig';
import { saveLeadWithId, buildQuoteProblem, tooFastToBeHuman, hasLeadThrottle, setLeadThrottle, type QuoteFacts } from '../lib/leads';
import { pingQuoteAlert } from '../lib/leadAlert';
import { postQuoteLeadToBrevo } from '../lib/brevo';
import { trackEvent } from '../lib/measurement';

/**
 * Get a Quote — the door for shapes the published packages do not
 * describe (multi-store, agency rosters, custom scope). It sits BESIDE
 * the fixed packages, never instead of them, and it is not a discount
 * door: the quote comes back scoped from the same published rates.
 *
 * Handling: the request saves into the same leads system as every other
 * capture (source 'quote'), fires the owner's phone buzz, and the
 * Proactive Brief drafts the reply from the published price book only.
 * It deliberately does NOT post to the main Brevo list — that list's
 * automation promises a tracking report, which is not what this
 * visitor asked for. Instead it mirrors to a SEPARATE Brevo list with
 * no automation attached (postQuoteLeadToBrevo), storage only, and
 * only when the owner has configured that endpoint — otherwise the
 * lead stays in Firestore alone, silently.
 */

const PLATFORMS = ['Meta', 'Google', 'TikTok', 'Pinterest', 'Snapchat', 'X', 'Other'] as const;

const SPEND_BANDS = [
  'Under $1,500',
  '$1,500–$5,000',
  '$5,000–$15,000',
  'Over $15,000',
  'Not running ads yet',
] as const;

const STORE_COUNTS = ['1', '2–3', '4 or more'] as const;

const LABEL_CLS = 'font-mono text-[11px] uppercase tracking-[0.18em] text-slate-400';

export default function Quote() {
  const lines = usePublicServiceLines();
  const { config } = useSiteConfig();
  const [searchParams] = useSearchParams();
  useConfigPageMeta('quote');
  const w = usePageWords('quote');

  const initialLine = useMemo(() => {
    const wanted = searchParams.get('line');
    return lines.some((l) => l.id === wanted) ? (wanted as string) : (lines[0]?.id ?? '');
    // Lines come from compiled defaults + console overrides; the URL pick
    // is resolved once on mount by design.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [serviceLineId, setServiceLineId] = useState(initialLine);
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [adSpendBand, setAdSpendBand] = useState<string>(SPEND_BANDS[1]);
  const [storeCount, setStoreCount] = useState<string>(STORE_COUNTS[0]);
  const [problem, setProblem] = useState('');
  const [email, setEmail] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [name, setName] = useState('');
  // Honeypot: a field no human ever sees or fills. A value here means
  // a bot — the submit then shows the normal success state and saves
  // nothing (bots should not learn they were caught). Never stored.
  const [trap, setTrap] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>(() =>
    hasLeadThrottle('quote') ? 'sent' : 'idle',
  );
  const [alreadySent] = useState(() => hasLeadThrottle('quote'));
  const [leadId, setLeadId] = useState<string | null>(null);
  const shownAt = useRef(Date.now());
  const [emailError, setEmailError] = useState(false);

  const line = lines.find((l) => l.id === serviceLineId) ?? lines[0];

  const togglePlatform = (p: string) => {
    setPlatforms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  };

  const submit = async () => {
    if (trap.trim() || tooFastToBeHuman(shownAt.current)) {
      // Honeypot tripped, or submitted faster than a person could read
      // the form: pretend success, record nothing.
      setState('sent');
      return;
    }
    if (hasLeadThrottle('quote')) {
      // Already sent from this browser — show the done state, save nothing twice.
      setState('sent');
      return;
    }
    const em = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em) || !line) {
      setEmailError(true);
      return;
    }
    setEmailError(false);
    setState('sending');
    const storedProblem = buildQuoteProblem(name, problem);
    const facts: QuoteFacts = {
      serviceLineId: line.id,
      platforms,
      adSpendBand,
      storeCount,
      // The name rides inside `problem` with a `Name: … — ` marker:
      // the rules lock the quote facts map (no `name` key allowed),
      // and the console splits it back out for display.
      ...(storedProblem ? { problem: storedProblem } : {}),
      ...(whatsapp.trim() ? { whatsapp: whatsapp.trim() } : {}),
    };
    // score 0 / grade '—': no assessment was made of this visitor — the
    // number is a record-shape placeholder, and every surface that shows
    // scores renders quote leads as "—" instead (LeadsTab, the brief).
    const newLeadId = await saveLeadWithId({
      email: em,
      domain: line.name,
      score: 0,
      grade: '—',
      source: 'quote',
      quote: facts,
    });
    const saved = newLeadId !== null;
    if (saved) {
      setLeadId(newLeadId);
      setLeadThrottle('quote');
      trackEvent('quote_requested', { source: 'quote', service_line: line.id, ad_spend_band: adSpendBand });
      pingQuoteAlert(line.name, adSpendBand);
      // Mirror to the separate no-automation Brevo quote list (silent
      // when the owner has not configured that endpoint).
      postQuoteLeadToBrevo({ email: em, domain: line.name });
    }
    setState(saved ? 'sent' : 'error');
  };

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-4xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">{w.eyebrow}</p>
        <h1 className="h-display mt-2 text-3xl sm:text-4xl">{w.title}</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-slate-400">
          Multiple stores, an agency roster, a stack that mixes platforms — if none of the{' '}
          <Link to="/pricing" className="font-semibold text-cyan-300 transition-colors hover:text-cyan-200">
            published packages
          </Link>{' '}
          fits as written, describe the shape here. You get back a fixed scope at a fixed
          price — a fixed quote within one business day, from the architect personally.
        </p>
        <p className="mt-3 max-w-2xl text-sm font-medium leading-relaxed text-slate-300">
          Quotes are scoped from the same published rates — no haggling, no surprises.
        </p>

        {state === 'sent' ? (
          <div className="glass mt-10 rounded-lg p-6">
            <CheckCircle2 className="h-8 w-8 text-emerald-400" />
            <h2 className="h-display mt-3 text-xl text-slate-100">Request received — thank you</h2>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-400">
              Your shape is with the architect now. What happens next: it is read against
              the published packages, and you receive a fixed quote — scope and price, in
              writing — within one business day, at the email you gave. If one detail
              decides the scope, the reply asks that single question first.
            </p>
            {alreadySent && (
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-400">
                Your request was already sent from this browser — the architect has it;
                there is no need to send it again.
              </p>
            )}
            {leadId && (
              <p className="telemetry mt-4">
                Reference <span className="text-cyan-300">{leadId.slice(0, 8)}</span> — quote
                it if you write to the studio about this request, and either side can find
                the conversation again.
              </p>
            )}
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-400">
              Prefer to move faster? The{' '}
              <Link to="/pricing" className="font-semibold text-cyan-300 transition-colors hover:text-cyan-200">
                published packages
              </Link>{' '}
              can be ordered directly, any time.
            </p>
          </div>
        ) : (
          <form
            className="glass mt-10 rounded-lg p-6"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {/* Honeypot — off-screen, aria-hidden, never stored. */}
            <div aria-hidden="true" className="absolute -left-[9999px] top-0 h-px w-px overflow-hidden">
              <label>
                Leave this field empty
                <input
                  type="text"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={trap}
                  onChange={(e) => setTrap(e.target.value)}
                />
              </label>
            </div>
            <div className="grid gap-6 sm:grid-cols-2">
              <div>
                <label htmlFor="quote-service" className={LABEL_CLS}>
                  Service
                </label>
                <select
                  id="quote-service"
                  value={line?.id ?? ''}
                  onChange={(e) => setServiceLineId(e.target.value)}
                  className="input-dark mt-2 w-full"
                >
                  {lines.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="quote-stores" className={LABEL_CLS}>
                  Stores / domains
                </label>
                <select
                  id="quote-stores"
                  value={storeCount}
                  onChange={(e) => setStoreCount(e.target.value)}
                  className="input-dark mt-2 w-full"
                >
                  {STORE_COUNTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-6">
              <span className={LABEL_CLS}>Platforms in the stack</span>
              <div className="mt-2 flex flex-wrap gap-2">
                {PLATFORMS.map((p) => {
                  const on = platforms.includes(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => togglePlatform(p)}
                      aria-pressed={on}
                      className={`rounded-md border px-3 py-2.5 text-sm font-medium transition-colors ${
                        on
                          ? 'border-cyan-600/70 bg-cyan-950/60 text-cyan-200'
                          : 'border-slate-700/70 bg-slate-900/40 text-slate-300 hover:border-slate-500 hover:text-slate-100'
                      }`}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-6">
              <label htmlFor="quote-spend" className={LABEL_CLS}>
                Monthly ad spend
              </label>
              <select
                id="quote-spend"
                value={adSpendBand}
                onChange={(e) => setAdSpendBand(e.target.value)}
                className="input-dark mt-2 w-full sm:w-1/2"
              >
                {SPEND_BANDS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                So the quote is honest about fit — below a certain spend, the right answer
                is sometimes a cheaper tool, and the reply will say so.
              </p>
            </div>

            <div className="mt-6">
              <label htmlFor="quote-problem" className={LABEL_CLS}>
                What looks broken? <span className="normal-case tracking-normal text-slate-500">(optional)</span>
              </label>
              <textarea
                id="quote-problem"
                value={problem}
                onChange={(e) => setProblem(e.target.value)}
                rows={4}
                maxLength={1200}
                placeholder="The platform, the store, the number that does not match — screenshots can follow by email."
                className="input-dark mt-2 w-full"
              />
            </div>

            <div className="grid gap-6 sm:grid-cols-2">
              <div>
                <label htmlFor="quote-name" className={LABEL_CLS}>
                  Your name
                </label>
                <input
                  id="quote-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  maxLength={80}
                  className="input-dark mt-2 w-full"
                  autoComplete="name"
                />
              </div>
              <div>
                <label htmlFor="quote-email" className={LABEL_CLS}>
                  Email
                </label>
                <input
                  id="quote-email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (emailError) setEmailError(false);
                  }}
                  placeholder="you@brand.com"
                  className="input-dark mt-2 w-full font-mono"
                  autoComplete="email"
                />
                {emailError && (
                  <p className="mt-1.5 text-xs font-medium text-rose-300">
                    That email does not look complete — the quote is sent there, so it has to be exact.
                  </p>
                )}
              </div>
            </div>

            <div className="mt-6 sm:w-1/2">
              <label htmlFor="quote-whatsapp" className={LABEL_CLS}>
                WhatsApp <span className="normal-case tracking-normal text-slate-500">(optional)</span>
              </label>
              <input
                id="quote-whatsapp"
                type="tel"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                placeholder="+880…"
                className="input-dark mt-2 w-full font-mono"
                autoComplete="tel"
              />
            </div>

            {state === 'error' && (
              <p className="mt-6 rounded-md border border-rose-800/60 bg-rose-950/40 px-3 py-2 text-sm leading-relaxed text-rose-200">
                Your request could not be saved just now — nothing was recorded. Please
                email the studio directly at{' '}
                <a href={`mailto:${config.contactEmail}`} className="font-semibold underline underline-offset-2">
                  {config.contactEmail}
                </a>{' '}
                with the same details; it reaches the same desk.
              </p>
            )}

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button type="submit" disabled={state === 'sending'} className="btn-primary">
                {state === 'sending' ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Sending…
                  </>
                ) : (
                  <>
                    Request my fixed quote <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
              <p className="text-xs leading-relaxed text-slate-500">
                One business day. No newsletter, no obligation, no follow-up calls.
              </p>
            </div>
            <p className="mt-4 text-xs leading-relaxed text-slate-500">
              We'll email your fixed quote — and nothing else unless you ask. Reply
              'stop' to any email and we stop.
            </p>
          </form>
        )}
      </main>
      <Footer />
    </div>
  );
}
