/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Synthetic unit/contract fixtures only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setVote, summarizeVotes, rankCandidates } from './voting.ts';
import type { Vote, Voter } from './voting.ts';
const participants: Voter[] = ['甲', '乙', '丙', '丁', '戊'].map(memberId => ({ memberId, bound: true, canVote: true }));
test('B03 five people: three preferences, neutral and nonresponse gives four responded', () => {
  let votes: Vote[] = [];
  for (const [i, level] of [3, 2, -1, 0].entries()) votes = setVote(votes, 'c', participants[i], level as 3 | 2 | -1 | 0);
  const summary = summarizeVotes(votes, 'c', participants);
  assert.equal(summary.responded, 4); assert.equal(summary.eligible, 5);
  assert.deepEqual(summary.nonResponders, ['戊']); assert.equal(summary.counts[0], 1); assert.equal(summary.score, 4);
  votes = setVote(votes, 'c', participants[0], -3);
  assert.equal(votes.length, 4); assert.equal(summarizeVotes(votes, 'c', participants).score, -2);
  votes = setVote(votes, 'c', participants[3], null);
  assert.equal(summarizeVotes(votes, 'c', participants).responded, 3);
});
test('B03 unbound and spectators excluded and cannot vote', () => {
  const unbound = { memberId: '己', bound: false, canVote: true };
  const spectator = { memberId: '庚', bound: true, canVote: false };
  assert.throws(() => setVote([], 'c', unbound, 3));
  assert.throws(() => setVote([], 'c', spectator, 0));
  const summary = summarizeVotes([{ candidateId: 'c', memberId: '己', level: 3 }], 'c', [...participants, unbound, spectator]);
  assert.equal(summary.responded, 0); assert.equal(summary.eligible, 5);
});
test('B03 equal scores retain equal ranks and no fake neutral votes', () => {
  const ranks = rankCandidates(['b', 'a'], [], participants);
  assert.deepEqual(ranks.map(r => r.rank), [1, 1]);
  assert.ok(ranks.every(r => r.counts[0] === 0 && r.nonResponders.length === 5));
});
