import Link from 'next/link';
import { loadDelegateMetrics } from '@/lib/graphql';

export const dynamic = 'force-dynamic';

/**
 * Delegate metrics as raw counts. The denominator is the number of proposals
 * that already existed at this delegate's last observed vote ledger; the
 * ratio is arithmetic over those two integers and nothing else. Delegated
 * power is the literal string the indexer returns (`unverified`) because the
 * votes contract's checkpoints are not indexed yet.
 */
export default async function DelegatePage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  const result = await loadDelegateMetrics(decodeURIComponent(address));

  return (
    <div className="space-y-6">
      <h1 className="break-all text-2xl font-semibold">Delegate {address}</h1>

      {!result.ok ? (
        <div role="alert" className="rounded border p-4" style={{ borderColor: 'var(--line)' }}>
          <p className="font-semibold" style={{ color: 'var(--danger)' }}>
            Delegate metrics unavailable
          </p>
          <p className="mt-1 text-sm break-words">
            <span className="font-semibold">Reason:</span> {result.reason}
          </p>
        </div>
      ) : (
        <>
          <section
            aria-labelledby="delegate-counts"
            className="rounded-lg border p-4"
            style={{ borderColor: 'var(--line)' }}
          >
            <h2 id="delegate-counts" className="text-base font-semibold">
              Raw counts
            </h2>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <dt style={{ color: 'var(--muted)' }}>Votes cast (numerator)</dt>
              <dd>{result.metrics.votesCast}</dd>
              <dt style={{ color: 'var(--muted)' }}>Proposals eligible (denominator)</dt>
              <dd>{result.metrics.proposalsEligible}</dd>
              <dt style={{ color: 'var(--muted)' }}>Participation ratio</dt>
              <dd>
                {result.metrics.participationRatio === null
                  ? 'no denominator: the delegate has no indexed proposals in its voting window'
                  : result.metrics.participationRatio}
              </dd>
              <dt style={{ color: 'var(--muted)' }}>Delegated power</dt>
              <dd>
                <code>{result.metrics.delegatedPower}</code>
              </dd>
            </dl>
          </section>

          <section
            aria-labelledby="delegate-formula"
            className="rounded-lg border p-4 text-sm"
            style={{ borderColor: 'var(--line)' }}
          >
            <h2 id="delegate-formula" className="text-base font-semibold">
              Published formula
            </h2>
            <p className="mt-2">
              <code>participationRatio = votesCast / proposalsEligible</code>, where{' '}
              <code>proposalsEligible</code> counts the proposals in this delegate&apos;s governor(s)
              that already existed at its last observed vote ledger. The full definition lives in the
              indexer&apos;s <code>docs/metrics.md</code>.
            </p>
            <p className="mt-2" style={{ color: 'var(--muted)' }}>
              <code>delegatedPower</code> is not a number here: the votes contract&apos;s checkpoints
              are not indexed yet, so the honest value is <code>unverified</code> rather than a zero.
            </p>
          </section>
        </>
      )}

      <Link href="/proposals" className="underline">
        Back to proposals
      </Link>
    </div>
  );
}
