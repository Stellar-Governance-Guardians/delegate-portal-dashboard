/**
 * Read-only GraphQL client (D3). The ONLY data source for data pages is the
 * indexer at INDEXER_URL; there is no fallback dataset and no cache of stale
 * values pretending to be live.
 *
 * Fail loud: transport errors, GraphQL errors, non-JSON bodies and responses
 * that do not match the vendored SDL's `IndexerHealth` shape all throw
 * `IndexerUnavailableError` with the exact reason. Pages render that reason.
 */

export interface IndexerHealth {
  cursorLedger: number;
  latestLedger: number;
  oldestLedger: number;
  ledgerRetentionWindow: number;
  lagLedgers: number;
  healthy: boolean;
}

export interface IndexedEvent {
  governor: string;
  topics: string[];
  ledger: number;
  txHash: string;
  contractId: string;
  payload: unknown;
  decoding: 'VERIFIED' | 'UNVERIFIED';
  source: 'live' | 'fixture-replay';
}

export interface EventConnection {
  edges: Array<{ cursor: string; node: IndexedEvent }>;
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

export class IndexerUnavailableError extends Error {
  override readonly name = 'IndexerUnavailableError';
}

/** Query mirrors `indexerHealth` in the vendored governance-v1 SDL. */
export const INDEXER_HEALTH_QUERY = `query IndexerHealth {
  indexerHealth {
    cursorLedger
    latestLedger
    oldestLedger
    ledgerRetentionWindow
    lagLedgers
    healthy
  }
}`;

export const EVENTS_QUERY = `query Events($first: Int, $after: String) {
  events(first: $first, after: $after) {
    edges { cursor node { governor topics ledger txHash contractId payload decoding } }
    pageInfo { hasNextPage endCursor }
  }
}`;

export const PROPOSAL_QUERY = `query Proposal($proposalId: String!, $governorContract: String!) {
  proposal(proposalId: $proposalId, governorContract: $governorContract) {
    governor
    proposalId
    proposer
    title
    description
    state
    createdLedger
    voteStart
    voteEnd
    decoding
    tally { against for abstain source verified }
    votes { voter support amount ledger txHash source decoding }
    riskFlags { tier matchedRule verified }
    calls {
      contractId
      functionName
      arguments
      decoding
      risk { tier matchedRule verified }
    }
  }
}`;

export const PROPOSALS_QUERY = `query Proposals($governorContract: String, $first: Int, $after: String) {
  proposals(governorContract: $governorContract, first: $first, after: $after) {
    edges { cursor node { governor governorContract proposalId title state createdLedger decoding riskFlags { tier matchedRule verified } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

export type RiskTier = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'UNVERIFIED';

/** Mirrors `RiskClassification` in the vendored governance-v1 SDL. */
export interface RiskClassification {
  tier: RiskTier;
  /** The exact published rule, or the exact reason nothing fired. */
  matchedRule: string;
  verified: boolean;
}

/** Mirrors `DecodedCall` in the vendored governance-v1 SDL. */
export interface DecodedCall {
  contractId: string;
  functionName: string;
  /** JSON: named object when VERIFIED, positional array when UNVERIFIED. */
  arguments: unknown;
  decoding: 'VERIFIED' | 'UNVERIFIED';
  risk: RiskClassification;
}

export type ProposalState =
  | 'OPEN'
  | 'SUCCESSFUL'
  | 'DEFEATED'
  | 'EXPIRED'
  | 'EXECUTED'
  | 'CANCELED'
  | 'UNVERIFIED';

export type TallySource = 'CHAIN_READ' | 'EVENT_SUM' | 'UNAVAILABLE';

export type VoteSupport = 'AGAINST' | 'FOR' | 'ABSTAIN' | 'UNVERIFIED';

/** Mirrors `ProposalTally`: raw counts plus where they came from. */
export interface ProposalTally {
  against: string;
  for: string;
  abstain: string;
  source: TallySource;
  verified: boolean;
}

/** Mirrors `Vote` in the vendored governance-v1 SDL. */
export interface ProposalVote {
  voter: string;
  support: VoteSupport;
  amount: string;
  ledger: number;
  txHash: string;
  source: 'live' | 'fixture-replay';
  decoding: 'VERIFIED' | 'UNVERIFIED';
}

/** Mirrors `DecodedProposal` in the vendored governance-v1 SDL. */
export interface DecodedProposal {
  governor: string;
  proposalId: string;
  proposer: string | null;
  title: string | null;
  description: string | null;
  state: ProposalState;
  createdLedger: number | null;
  voteStart: number | null;
  voteEnd: number | null;
  calls: DecodedCall[];
  decoding: 'VERIFIED' | 'UNVERIFIED';
  tally: ProposalTally | null;
  votes: ProposalVote[];
  riskFlags: RiskClassification[];
}

/** Mirrors `ProposalSummary` (the list row) in the vendored SDL. */
export interface ProposalSummary {
  governor: string;
  governorContract: string;
  proposalId: string;
  title: string | null;
  state: ProposalState;
  createdLedger: number;
  decoding: 'VERIFIED' | 'UNVERIFIED';
  riskFlags: RiskClassification[];
}

export interface ProposalConnection {
  edges: Array<{ cursor: string; node: ProposalSummary }>;
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

const REQUEST_TIMEOUT_MS = 4_000;

/** Validate INDEXER_URL: absolute http(s), no embedded credentials. */
export function parseIndexerUrl(raw: string | undefined): string {
  if (raw === undefined || raw.trim() === '') {
    throw new IndexerUnavailableError(
      'INDEXER_URL is not set. Set it to the governance-event-indexer GraphQL endpoint ' +
        '(for example http://127.0.0.1:4000/graphql) before running the dashboard.',
    );
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new IndexerUnavailableError(`INDEXER_URL is not a valid URL (${raw.length} characters).`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new IndexerUnavailableError(`INDEXER_URL must be http(s), got ${url.protocol}`);
  }
  if (url.username !== '' || url.password !== '') {
    throw new IndexerUnavailableError(
      'INDEXER_URL must not embed credentials: the dashboard holds no keys or secrets.',
    );
  }
  return raw;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readInt(source: Record<string, unknown>, key: string): number {
  const value = source[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new IndexerUnavailableError(
      `indexerHealth.${key} is not a non-negative integer (got ${JSON.stringify(value)}); ` +
        'the response does not match the vendored schema.',
    );
  }
  return value;
}

function readString(source: Record<string, unknown>, key: string): string {
  const value = source[key];
  if (typeof value !== 'string') throw new IndexerUnavailableError(`event.${key} is not a string.`);
  return value;
}

export function parseEventConnection(body: unknown): EventConnection {
  if (!isRecord(body)) throw new IndexerUnavailableError('GraphQL events response is not a JSON object.');
  if (Array.isArray(body['errors']) && body['errors'].length > 0) {
    throw new IndexerUnavailableError(`Indexer returned GraphQL errors: ${JSON.stringify(body['errors'])}`);
  }
  const data = body['data'];
  if (!isRecord(data) || !isRecord(data['events'])) throw new IndexerUnavailableError('GraphQL response has no events object.');
  const connection = data['events'];
  const edges = connection['edges'];
  const pageInfo = connection['pageInfo'];
  if (!Array.isArray(edges) || !isRecord(pageInfo)) throw new IndexerUnavailableError('events has an invalid connection shape.');
  return {
    edges: edges.map((edge) => {
      if (!isRecord(edge) || !isRecord(edge['node'])) throw new IndexerUnavailableError('events contains an invalid edge.');
      const node = edge['node'];
      const topics = node['topics'];
      if (!Array.isArray(topics) || topics.some((topic) => typeof topic !== 'string')) throw new IndexerUnavailableError('event.topics is invalid.');
      const decoding = node['decoding'];
      if (decoding !== 'VERIFIED' && decoding !== 'UNVERIFIED') throw new IndexerUnavailableError('event.decoding is invalid.');
      const payload = node['payload'];
      if (!isRecord(payload) || (payload['source'] !== 'live' && payload['source'] !== 'fixture-replay')) {
        throw new IndexerUnavailableError('event.payload.source is missing or invalid; provenance cannot be inferred.');
      }
      return {
        cursor: readString(edge, 'cursor'),
        node: {
          governor: readString(node, 'governor'),
          topics,
          ledger: readInt(node, 'ledger'),
          txHash: readString(node, 'txHash'),
          contractId: readString(node, 'contractId'),
          payload,
          decoding,
          source: payload['source'],
        },
      };
    }),
    pageInfo: {
      hasNextPage: pageInfo['hasNextPage'] === true,
      endCursor: pageInfo['endCursor'] === null ? null : readString(pageInfo, 'endCursor'),
    },
  };
}

/** Strict shape check against the vendored SDL — no coercion, no defaults. */
export function parseIndexerHealth(body: unknown): IndexerHealth {
  if (!isRecord(body)) {
    throw new IndexerUnavailableError('GraphQL response body is not a JSON object.');
  }
  const errors = body['errors'];
  if (Array.isArray(errors) && errors.length > 0) {
    const messages = errors
      .map((e) => (isRecord(e) && typeof e['message'] === 'string' ? e['message'] : JSON.stringify(e)))
      .join('; ');
    throw new IndexerUnavailableError(`Indexer returned GraphQL errors: ${messages}`);
  }
  const data = body['data'];
  if (!isRecord(data) || !isRecord(data['indexerHealth'])) {
    throw new IndexerUnavailableError('GraphQL response has no data.indexerHealth object.');
  }
  const health = data['indexerHealth'];
  const healthy = health['healthy'];
  if (typeof healthy !== 'boolean') {
    throw new IndexerUnavailableError('indexerHealth.healthy is not a boolean.');
  }
  return {
    cursorLedger: readInt(health, 'cursorLedger'),
    latestLedger: readInt(health, 'latestLedger'),
    oldestLedger: readInt(health, 'oldestLedger'),
    ledgerRetentionWindow: readInt(health, 'ledgerRetentionWindow'),
    lagLedgers: readInt(health, 'lagLedgers'),
    healthy,
  };
}

/**
 * Fetch indexer health. `fetchImpl` is injectable for tests only; production
 * always uses the platform fetch.
 */
export async function fetchIndexerHealth(
  indexerUrl: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<IndexerHealth> {
  const url = parseIndexerUrl(indexerUrl);

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ query: INDEXER_HEALTH_QUERY, operationName: 'IndexerHealth' }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new IndexerUnavailableError(`Indexer request failed: ${detail}`);
  }

  if (!response.ok) {
    throw new IndexerUnavailableError(`Indexer responded HTTP ${response.status} ${response.statusText}.`);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new IndexerUnavailableError('Indexer response is not valid JSON.');
  }
  return parseIndexerHealth(body);
}

export async function fetchIndexerEvents(indexerUrl: string | undefined, fetchImpl: typeof fetch = fetch): Promise<EventConnection> {
  const url = parseIndexerUrl(indexerUrl);
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ query: EVENTS_QUERY, operationName: 'Events', variables: { first: 50 } }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (err) {
    throw new IndexerUnavailableError(`Indexer request failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!response.ok) throw new IndexerUnavailableError(`Indexer responded HTTP ${response.status} ${response.statusText}.`);
  let body: unknown;
  try { body = await response.json(); } catch { throw new IndexerUnavailableError('Indexer response is not valid JSON.'); }
  return parseEventConnection(body);
}

const RISK_TIERS: readonly RiskTier[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'UNVERIFIED'];

function parseCall(value: unknown, index: number): DecodedCall {
  if (!isRecord(value)) throw new IndexerUnavailableError(`proposal.calls[${index}] is not an object.`);
  const decoding = value['decoding'];
  if (decoding !== 'VERIFIED' && decoding !== 'UNVERIFIED') {
    throw new IndexerUnavailableError(`proposal.calls[${index}].decoding is invalid.`);
  }
  const risk = value['risk'];
  if (!isRecord(risk)) throw new IndexerUnavailableError(`proposal.calls[${index}].risk is missing.`);
  const tier = risk['tier'];
  if (typeof tier !== 'string' || !RISK_TIERS.includes(tier as RiskTier)) {
    throw new IndexerUnavailableError(
      `proposal.calls[${index}].risk.tier is not a published tier (got ${JSON.stringify(tier)}).`,
    );
  }
  if (typeof risk['matchedRule'] !== 'string' || risk['matchedRule'] === '') {
    throw new IndexerUnavailableError(`proposal.calls[${index}].risk.matchedRule is missing.`);
  }
  if (typeof risk['verified'] !== 'boolean') {
    throw new IndexerUnavailableError(`proposal.calls[${index}].risk.verified is not a boolean.`);
  }
  if (!('arguments' in value)) {
    throw new IndexerUnavailableError(`proposal.calls[${index}].arguments is missing.`);
  }
  return {
    contractId: readString(value, 'contractId'),
    functionName: readString(value, 'functionName'),
    arguments: value['arguments'],
    decoding,
    risk: { tier: tier as RiskTier, matchedRule: risk['matchedRule'], verified: risk['verified'] },
  };
}

const PROPOSAL_STATES: readonly ProposalState[] = [
  'OPEN',
  'SUCCESSFUL',
  'DEFEATED',
  'EXPIRED',
  'EXECUTED',
  'CANCELED',
  'UNVERIFIED',
];
const TALLY_SOURCES: readonly TallySource[] = ['CHAIN_READ', 'EVENT_SUM', 'UNAVAILABLE'];
const VOTE_SUPPORTS: readonly VoteSupport[] = ['AGAINST', 'FOR', 'ABSTAIN', 'UNVERIFIED'];

function readNullableString(source: Record<string, unknown>, key: string): string | null {
  const value = source[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') {
    throw new IndexerUnavailableError(`proposal.${key} is neither a string nor null.`);
  }
  return value;
}

function readNullableInt(source: Record<string, unknown>, key: string): number | null {
  const value = source[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new IndexerUnavailableError(`proposal.${key} is neither a non-negative integer nor null.`);
  }
  return value;
}

function parseRisk(value: unknown, context: string): RiskClassification {
  if (!isRecord(value)) throw new IndexerUnavailableError(`${context} is missing.`);
  const tier = value['tier'];
  if (typeof tier !== 'string' || !RISK_TIERS.includes(tier as RiskTier)) {
    throw new IndexerUnavailableError(
      `${context}.tier is not a published tier (got ${JSON.stringify(tier)}).`,
    );
  }
  if (typeof value['matchedRule'] !== 'string' || value['matchedRule'] === '') {
    throw new IndexerUnavailableError(`${context}.matchedRule is missing.`);
  }
  if (typeof value['verified'] !== 'boolean') {
    throw new IndexerUnavailableError(`${context}.verified is not a boolean.`);
  }
  return { tier: tier as RiskTier, matchedRule: value['matchedRule'], verified: value['verified'] };
}

function parseTally(value: unknown): ProposalTally | null {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) throw new IndexerUnavailableError('proposal.tally is not an object.');
  const source = value['source'];
  if (typeof source !== 'string' || !TALLY_SOURCES.includes(source as TallySource)) {
    throw new IndexerUnavailableError(`proposal.tally.source is not a published source (${JSON.stringify(source)}).`);
  }
  if (typeof value['verified'] !== 'boolean') {
    throw new IndexerUnavailableError('proposal.tally.verified is not a boolean.');
  }
  return {
    against: readString(value, 'against'),
    for: readString(value, 'for'),
    abstain: readString(value, 'abstain'),
    source: source as TallySource,
    verified: value['verified'],
  };
}

function parseVote(value: unknown, index: number): ProposalVote {
  if (!isRecord(value)) throw new IndexerUnavailableError(`proposal.votes[${index}] is not an object.`);
  const support = value['support'];
  if (typeof support !== 'string' || !VOTE_SUPPORTS.includes(support as VoteSupport)) {
    throw new IndexerUnavailableError(`proposal.votes[${index}].support is invalid.`);
  }
  const decoding = value['decoding'];
  if (decoding !== 'VERIFIED' && decoding !== 'UNVERIFIED') {
    throw new IndexerUnavailableError(`proposal.votes[${index}].decoding is invalid.`);
  }
  const source = value['source'];
  if (source !== 'live' && source !== 'fixture-replay') {
    throw new IndexerUnavailableError(`proposal.votes[${index}].source is invalid.`);
  }
  return {
    voter: readString(value, 'voter'),
    support: support as VoteSupport,
    amount: readString(value, 'amount'),
    ledger: readInt(value, 'ledger'),
    txHash: readString(value, 'txHash'),
    source,
    decoding,
  };
}

/**
 * Strict shape check for the `proposal` query. `null` is a real answer: the
 * indexer has not projected that proposal. Anything malformed throws — the
 * page must never render a coerced proposal.
 */
export function parseProposal(body: unknown): DecodedProposal | null {
  if (!isRecord(body)) throw new IndexerUnavailableError('GraphQL proposal response is not a JSON object.');
  if (Array.isArray(body['errors']) && body['errors'].length > 0) {
    const messages = body['errors']
      .map((e) => (isRecord(e) && typeof e['message'] === 'string' ? e['message'] : JSON.stringify(e)))
      .join('; ');
    throw new IndexerUnavailableError(`Indexer returned GraphQL errors: ${messages}`);
  }
  const data = body['data'];
  if (!isRecord(data)) throw new IndexerUnavailableError('GraphQL response has no data object.');
  const proposal = data['proposal'];
  if (proposal === null || proposal === undefined) return null;
  if (!isRecord(proposal)) throw new IndexerUnavailableError('proposal is not an object.');
  const decoding = proposal['decoding'];
  if (decoding !== 'VERIFIED' && decoding !== 'UNVERIFIED') {
    throw new IndexerUnavailableError('proposal.decoding is invalid.');
  }
  const proposer = proposal['proposer'];
  if (proposer !== null && typeof proposer !== 'string') {
    throw new IndexerUnavailableError('proposal.proposer is neither a string nor null.');
  }
  const state = proposal['state'];
  if (typeof state !== 'string' || !PROPOSAL_STATES.includes(state as ProposalState)) {
    throw new IndexerUnavailableError(`proposal.state is not a published state (${JSON.stringify(state)}).`);
  }
  const calls = proposal['calls'];
  if (!Array.isArray(calls)) throw new IndexerUnavailableError('proposal.calls is not an array.');
  const votes = proposal['votes'];
  if (!Array.isArray(votes)) throw new IndexerUnavailableError('proposal.votes is not an array.');
  const riskFlags = proposal['riskFlags'];
  if (!Array.isArray(riskFlags)) throw new IndexerUnavailableError('proposal.riskFlags is not an array.');
  return {
    governor: readString(proposal, 'governor'),
    proposalId: readString(proposal, 'proposalId'),
    proposer,
    title: readNullableString(proposal, 'title'),
    description: readNullableString(proposal, 'description'),
    state: state as ProposalState,
    createdLedger: readNullableInt(proposal, 'createdLedger'),
    voteStart: readNullableInt(proposal, 'voteStart'),
    voteEnd: readNullableInt(proposal, 'voteEnd'),
    calls: calls.map(parseCall),
    decoding,
    tally: parseTally(proposal['tally']),
    votes: votes.map(parseVote),
    riskFlags: riskFlags.map((flag, index) => parseRisk(flag, `proposal.riskFlags[${index}]`)),
  };
}

/** Strict shape check for the `proposals` list query. */
export function parseProposalConnection(body: unknown): ProposalConnection {
  if (!isRecord(body)) throw new IndexerUnavailableError('GraphQL proposals response is not a JSON object.');
  if (Array.isArray(body['errors']) && body['errors'].length > 0) {
    throw new IndexerUnavailableError(`Indexer returned GraphQL errors: ${JSON.stringify(body['errors'])}`);
  }
  const data = body['data'];
  if (!isRecord(data) || !isRecord(data['proposals'])) {
    throw new IndexerUnavailableError('GraphQL response has no proposals object.');
  }
  const connection = data['proposals'];
  const edges = connection['edges'];
  const pageInfo = connection['pageInfo'];
  if (!Array.isArray(edges) || !isRecord(pageInfo)) {
    throw new IndexerUnavailableError('proposals has an invalid connection shape.');
  }
  return {
    edges: edges.map((edge) => {
      if (!isRecord(edge) || !isRecord(edge['node'])) {
        throw new IndexerUnavailableError('proposals contains an invalid edge.');
      }
      const node = edge['node'];
      const state = node['state'];
      if (typeof state !== 'string' || !PROPOSAL_STATES.includes(state as ProposalState)) {
        throw new IndexerUnavailableError(`proposal.state is not a published state (${JSON.stringify(state)}).`);
      }
      const decoding = node['decoding'];
      if (decoding !== 'VERIFIED' && decoding !== 'UNVERIFIED') {
        throw new IndexerUnavailableError('proposal.decoding is invalid.');
      }
      const riskFlags = node['riskFlags'];
      if (!Array.isArray(riskFlags)) throw new IndexerUnavailableError('proposal.riskFlags is not an array.');
      return {
        cursor: readString(edge, 'cursor'),
        node: {
          governor: readString(node, 'governor'),
          governorContract: readString(node, 'governorContract'),
          proposalId: readString(node, 'proposalId'),
          title: readNullableString(node, 'title'),
          state: state as ProposalState,
          createdLedger: readInt(node, 'createdLedger'),
          decoding,
          riskFlags: riskFlags.map((flag, index) => parseRisk(flag, `proposal.riskFlags[${index}]`)),
        },
      };
    }),
    pageInfo: {
      hasNextPage: pageInfo['hasNextPage'] === true,
      endCursor: pageInfo['endCursor'] === null ? null : readString(pageInfo, 'endCursor'),
    },
  };
}

/** Fetch the projected proposals, newest first. */
export async function fetchProposals(
  indexerUrl: string | undefined,
  governorContract: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<ProposalConnection> {
  const url = parseIndexerUrl(indexerUrl);
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        query: PROPOSALS_QUERY,
        operationName: 'Proposals',
        variables: { governorContract: governorContract ?? null, first: 25 },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (err) {
    throw new IndexerUnavailableError(`Indexer request failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!response.ok) {
    throw new IndexerUnavailableError(`Indexer responded HTTP ${response.status} ${response.statusText}.`);
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new IndexerUnavailableError('Indexer response is not valid JSON.');
  }
  return parseProposalConnection(body);
}

export type ProposalsResult =
  | { ok: true; proposals: ProposalConnection }
  | { ok: false; reason: string };

/** Testable wrapper for the list page: never throws, always returns a state. */
export async function loadProposals(
  governorOverride?: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<ProposalsResult> {
  try {
    const governor = governorOverride === undefined || governorOverride === null || governorOverride === ''
      ? undefined
      : resolveGovernorContract(governorOverride);
    return { ok: true, proposals: await fetchProposals(process.env['INDEXER_URL'], governor, fetchImpl) };
  } catch (err) {
    if (err instanceof IndexerUnavailableError) return { ok: false, reason: err.message };
    return { ok: false, reason: `Unexpected error: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/**
 * Resolve the governor contract a proposal page asks about. An explicit
 * `?governor=` wins; otherwise `GOVERNOR_CONTRACT_ID`. A malformed value is an
 * error state, not a silent fallback to some other contract.
 */
export function resolveGovernorContract(override?: string | null): string {
  const candidate = (override ?? '').trim() || (process.env['GOVERNOR_CONTRACT_ID'] ?? '').trim();
  if (candidate === '') {
    throw new IndexerUnavailableError(
      'A governor contract is required. Pass ?governor=<contract id> or set GOVERNOR_CONTRACT_ID ' +
        'to the governor whose proposals the indexer stores.',
    );
  }
  if (!/^C[A-Z2-7]{55}$/.test(candidate)) {
    throw new IndexerUnavailableError(
      `Governor contract is not a valid contract strkey (${candidate.length} characters).`,
    );
  }
  return candidate;
}

/** Fetch one projected proposal. `null` means the indexer has none. */
export async function fetchProposal(
  indexerUrl: string | undefined,
  proposalId: string,
  governorContract: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DecodedProposal | null> {
  const url = parseIndexerUrl(indexerUrl);
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        query: PROPOSAL_QUERY,
        operationName: 'Proposal',
        variables: { proposalId, governorContract },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (err) {
    throw new IndexerUnavailableError(`Indexer request failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!response.ok) {
    throw new IndexerUnavailableError(`Indexer responded HTTP ${response.status} ${response.statusText}.`);
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new IndexerUnavailableError('Indexer response is not valid JSON.');
  }
  return parseProposal(body);
}

export type ProposalResult =
  | { ok: true; proposal: DecodedProposal | null }
  | { ok: false; reason: string };

/** Testable wrapper for the page: never throws, always returns a state. */
export async function loadProposal(
  proposalId: string,
  governorOverride?: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<ProposalResult> {
  try {
    const governor = resolveGovernorContract(governorOverride);
    return {
      ok: true,
      proposal: await fetchProposal(process.env['INDEXER_URL'], proposalId, governor, fetchImpl),
    };
  } catch (err) {
    if (err instanceof IndexerUnavailableError) return { ok: false, reason: err.message };
    return { ok: false, reason: `Unexpected error: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export type IndexerHealthResult =
  | { ok: true; health: IndexerHealth }
  | { ok: false; reason: string };

/** Testable wrapper for pages: never throws, always returns an explicit state. */
export async function loadIndexerHealth(
  fetchImpl: typeof fetch = fetch,
): Promise<IndexerHealthResult> {
  try {
    return { ok: true, health: await fetchIndexerHealth(process.env['INDEXER_URL'], fetchImpl) };
  } catch (err) {
    if (err instanceof IndexerUnavailableError) return { ok: false, reason: err.message };
    return { ok: false, reason: `Unexpected error: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/** Mirrors `DelegateMetrics` in the vendored governance-v1 SDL. */
export interface DelegateMetrics {
  delegate: string;
  votesCast: number;
  proposalsEligible: number;
  /** votesCast / proposalsEligible; null when the denominator is zero. */
  participationRatio: number | null;
  /** Literal 'unverified' until the votes contract's checkpoints are indexed. */
  delegatedPower: string;
}

export const DELEGATE_METRICS_QUERY = `query DelegateMetrics($delegate: String!) {
  delegateMetrics(delegate: $delegate) {
    delegate
    votesCast
    proposalsEligible
    participationRatio
    delegatedPower
  }
}`;

export function parseDelegateMetrics(body: unknown): DelegateMetrics {
  if (!isRecord(body)) throw new IndexerUnavailableError('GraphQL delegateMetrics response is not a JSON object.');
  if (Array.isArray(body['errors']) && body['errors'].length > 0) {
    throw new IndexerUnavailableError(`Indexer returned GraphQL errors: ${JSON.stringify(body['errors'])}`);
  }
  const data = body['data'];
  if (!isRecord(data) || !isRecord(data['delegateMetrics'])) {
    throw new IndexerUnavailableError('GraphQL response has no delegateMetrics object.');
  }
  const metrics = data['delegateMetrics'];
  const ratio = metrics['participationRatio'];
  if (ratio !== null && (typeof ratio !== 'number' || !Number.isFinite(ratio))) {
    throw new IndexerUnavailableError('delegateMetrics.participationRatio is neither a number nor null.');
  }
  const delegatedPower = metrics['delegatedPower'];
  if (typeof delegatedPower !== 'string') {
    throw new IndexerUnavailableError('delegateMetrics.delegatedPower is not a string.');
  }
  const delegate = metrics['delegate'];
  if (typeof delegate !== 'string' || delegate === '') {
    throw new IndexerUnavailableError('delegateMetrics.delegate is not a non-empty string.');
  }
  const votesCast = metrics['votesCast'];
  if (typeof votesCast !== 'number' || !Number.isSafeInteger(votesCast) || votesCast < 0) {
    throw new IndexerUnavailableError('delegateMetrics.votesCast is not a non-negative integer.');
  }
  const proposalsEligible = metrics['proposalsEligible'];
  if (
    typeof proposalsEligible !== 'number' ||
    !Number.isSafeInteger(proposalsEligible) ||
    proposalsEligible < 0
  ) {
    throw new IndexerUnavailableError('delegateMetrics.proposalsEligible is not a non-negative integer.');
  }
  return {
    delegate,
    votesCast,
    proposalsEligible,
    participationRatio: ratio,
    delegatedPower,
  };
}

export async function fetchDelegateMetrics(
  indexerUrl: string | undefined,
  delegate: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DelegateMetrics> {
  const url = parseIndexerUrl(indexerUrl);
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        query: DELEGATE_METRICS_QUERY,
        operationName: 'DelegateMetrics',
        variables: { delegate },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (err) {
    throw new IndexerUnavailableError(`Indexer request failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!response.ok) {
    throw new IndexerUnavailableError(`Indexer responded HTTP ${response.status} ${response.statusText}.`);
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new IndexerUnavailableError('Indexer response is not valid JSON.');
  }
  return parseDelegateMetrics(body);
}

export type DelegateMetricsResult =
  | { ok: true; metrics: DelegateMetrics }
  | { ok: false; reason: string };

/** Testable wrapper for the delegate page: never throws. */
export async function loadDelegateMetrics(
  address: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DelegateMetricsResult> {
  try {
    if (!/^G[A-Z2-7]{55}$/.test(address)) {
      return {
        ok: false,
        reason: `Delegate address is not a valid account strkey (${address.length} characters).`,
      };
    }
    return { ok: true, metrics: await fetchDelegateMetrics(process.env['INDEXER_URL'], address, fetchImpl) };
  } catch (err) {
    if (err instanceof IndexerUnavailableError) return { ok: false, reason: err.message };
    return { ok: false, reason: `Unexpected error: ${err instanceof Error ? err.message : String(err)}` };
  }
}
