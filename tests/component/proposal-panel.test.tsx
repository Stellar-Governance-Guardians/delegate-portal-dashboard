import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProposalPanel } from '@/components/proposal-panel';
import type { DecodedProposal } from '@/lib/graphql';

const GOVERNOR = 'CCKGJBCBBYNWCMSBPV67DFIG3OL72RLDKNGHWJQCR5NASAUHOQRNLEDX';
const TREASURY = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
const PROPOSER = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';

const PROPOSAL: DecodedProposal = {
  governor: 'script3',
  proposalId: '7',
  proposer: PROPOSER,
  title: 'Fund parser audit',
  description: 'Pay the auditor',
  state: 'SUCCESSFUL',
  createdLedger: 5_035_906,
  voteStart: 100,
  voteEnd: 200,
  decoding: 'VERIFIED',
  tally: { against: '40', for: '100', abstain: '5', source: 'EVENT_SUM', verified: true },
  votes: [
    {
      voter: PROPOSER,
      support: 'FOR',
      amount: '100',
      ledger: 5_035_910,
      txHash: '34dd7cef8df6234f381563fff88b27a1163557f344f39832ff0e9901711215e3',
      source: 'live',
      decoding: 'VERIFIED',
    },
  ],
  riskFlags: [
    { tier: 'LOW', matchedRule: 'no contextual rule fired', verified: false },
    { tier: 'HIGH', matchedRule: 'self_call', verified: false },
  ],
  calls: [
    {
      contractId: TREASURY,
      functionName: 'transfer',
      arguments: [PROPOSER, TREASURY, '1000'],
      decoding: 'UNVERIFIED',
      risk: { tier: 'LOW', matchedRule: 'no contextual rule fired', verified: false },
    },
    {
      contractId: GOVERNOR,
      functionName: 'set_admin',
      arguments: [PROPOSER],
      decoding: 'UNVERIFIED',
      risk: { tier: 'HIGH', matchedRule: 'self_call', verified: false },
    },
  ],
};

describe('ProposalPanel', () => {
  it('renders every call with its exact risk tier and matched rule', () => {
    render(<ProposalPanel proposalId="7" governorContract={GOVERNOR} proposal={PROPOSAL} />);

    expect(screen.getByRole('heading', { name: /Proposal 7/ })).toBeTruthy();
    expect(screen.getByText('script3')).toBeTruthy();
    // The governor appears twice: as the reviewed contract and as the target
    // of the self-call.
    expect(screen.getAllByTitle(GOVERNOR)).toHaveLength(2);
    expect(screen.getByText('transfer')).toBeTruthy();
    expect(screen.getByText('set_admin')).toBeTruthy();
    expect(screen.getByText('LOW')).toBeTruthy();
    expect(screen.getByText('no contextual rule fired')).toBeTruthy();
    expect(screen.getByText('HIGH')).toBeTruthy();
    expect(screen.getByText('self_call')).toBeTruthy();
    expect(screen.getAllByText('unverified decoding')).toHaveLength(2);
    // Two tables: the calls table (header + two calls) and the votes table
    // (header + one vote).
    expect(screen.getAllByRole('row')).toHaveLength(5);
  });

  it('shows the exact reason and no table when the indexer read failed', () => {
    render(
      <ProposalPanel
        proposalId="7"
        governorContract={GOVERNOR}
        error="Indexer request failed: ECONNREFUSED"
      />,
    );
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText(/ECONNREFUSED/)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('states an unprojected proposal as absent instead of an empty table', () => {
    render(<ProposalPanel proposalId="7" governorContract={GOVERNOR} proposal={null} />);
    expect(screen.getByText(/is not projected/)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('explains an empty call list without inventing one', () => {
    render(
      <ProposalPanel
        proposalId="7"
        governorContract={GOVERNOR}
        proposal={{ ...PROPOSAL, calls: [], decoding: 'UNVERIFIED' }}
      />,
    );
    expect(screen.getByText(/action could not be decoded/)).toBeTruthy();
    const calls = screen.getByRole('region', { name: /Decoded calls/ });
    expect(within(calls).queryByRole('table')).toBeNull();
  });
});
