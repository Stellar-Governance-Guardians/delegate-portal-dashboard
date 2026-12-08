import Link from 'next/link';
import { loadProposals, type ProposalSummary } from '@/lib/graphql';

export const dynamic = 'force-dynamic';

function StateBadge({ state }: { state: ProposalSummary['state'] }) {
  const color = state === 'UNVERIFIED' ? 'var(--muted)' : 'var(--ok)';
  return (
    <span className="rounded px-2 py-0.5 text-xs" style={{ border: `1px solid ${color}`, color }}>
      {state}
    </span>
  );
}

/**
 * Read-only proposal index. Every row is an indexer projection under the
 * governor the owner configured; nothing is synthesized when the list is
 * empty, and the exact reason is shown when the indexer cannot be read.
 */
export default async function ProposalsPage({
  searchParams,
}: {
  searchParams: Promise<{ governor?: string | string[] }>;
}) {
  const query = await searchParams;
  const governorParam = Array.isArray(query.governor) ? query.governor[0] : query.governor;
  const result = await loadProposals(governorParam);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Proposals</h1>
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        Projected by the indexer from verified governance events. Risk flags are the published rules
        that matched; the matched rule is always shown next to the tier.
      </p>

      {!result.ok ? (
        <div role="alert" className="rounded border p-4" style={{ borderColor: 'var(--line)' }}>
          <p className="font-semibold" style={{ color: 'var(--danger)' }}>
            Proposals unavailable
          </p>
          <p className="mt-1 text-sm break-words">
            <span className="font-semibold">Reason:</span> {result.reason}
          </p>
        </div>
      ) : result.proposals.edges.length === 0 ? (
        <div className="rounded border p-4" style={{ borderColor: 'var(--line)' }}>
          <p className="font-semibold">No proposals projected</p>
          <p className="mt-1 text-sm">
            The indexer answered, but has no proposal rows for this governor. Replay the committed
            fixtures or ingest a ledger window; nothing is filled in for display.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">
              Projected proposals with id, title, state, creation ledger and matched risk rules
            </caption>
            <thead>
              <tr style={{ color: 'var(--muted)' }}>
                <th scope="col" className="py-1 pr-3 font-medium">
                  Proposal
                </th>
                <th scope="col" className="py-1 pr-3 font-medium">
                  State
                </th>
                <th scope="col" className="py-1 pr-3 font-medium">
                  Created
                </th>
                <th scope="col" className="py-1 font-medium">
                  Risk flags
                </th>
              </tr>
            </thead>
            <tbody>
              {result.proposals.edges.map(({ node }) => (
                <tr key={`${node.governorContract}:${node.proposalId}`} className="border-t align-top" style={{ borderColor: 'var(--line)' }}>
                  <td className="py-2 pr-3">
                    <Link
                      href={`/proposal/${encodeURIComponent(node.proposalId)}?governor=${encodeURIComponent(node.governorContract)}`}
                      className="underline"
                    >
                      #{node.proposalId}
                    </Link>
                    <span className="mt-1 block text-xs" style={{ color: 'var(--muted)' }}>
                      {node.title ?? 'no title in the decoded event'}
                    </span>
                  </td>
                  <td className="py-2 pr-3">
                    <StateBadge state={node.state} />
                    {node.decoding === 'UNVERIFIED' ? (
                      <span className="mt-1 block text-xs" style={{ color: 'var(--danger)' }}>
                        unverified decoding
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2 pr-3">{node.createdLedger}</td>
                  <td className="py-2">
                    {node.riskFlags.length === 0 ? (
                      <span style={{ color: 'var(--muted)' }}>no rules matched</span>
                    ) : (
                      <ul className="space-y-1">
                        {node.riskFlags.map((flag) => (
                          <li key={`${flag.tier}:${flag.matchedRule}`}>
                            <code>{flag.tier}</code>{' '}
                            <span className="text-xs" style={{ color: 'var(--muted)' }}>
                              {flag.matchedRule}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-sm">
        <Link href="/status" className="underline">
          View indexer status
        </Link>
      </p>
    </div>
  );
}
