#!/usr/bin/env node
/**
 * Rules invariant checker — the deploy-safety net that CAN run here.
 *
 * The Firestore emulator needs a Java runtime this machine does not
 * have, so full rules unit tests cannot run locally. What CAN run is a
 * static check that the security invariants the app was designed
 * around are still present in firestore.rules before any push:
 * if a future edit quietly drops one (a hasOnly, a pending-only claim,
 * the append-only history), this script fails loudly.
 *
 * Run before every rules push:  node scripts/check-rules.mjs
 */
import { readFileSync } from 'node:fs';

const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');

const slice = (from, to) => {
  const a = rules.indexOf(from);
  const b = rules.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error(`slice anchors not found: ${from} -> ${to}`);
  return rules.slice(a, b);
};

const ordersBlock = slice('match /orders/{orderId}', '// Public proof');
const historyBlock = slice('match /platformConfig/payment/history', '// Product showcase CMS');
const configBlock = slice('match /platformConfig/{docId}', 'match /platformConfig/payment/history');
const usersBlock = slice('match /users/{userId}', 'match /phoneRegistry');
const registryBlock = slice('match /phoneRegistry/{phone}', '// Client roster records');
const clientErrorsBlock = slice('match /clientErrors/{errorId}', '// Client roster records');
const leadsBlock = slice('match /leads/{leadId}', 'match /comments/{commentId}');
const commentsBlock = slice('match /comments/{commentId}', '\n  }\n}');
const productsBlock = slice('match /platformConfig/products/items', '// Field-notes CMS');
const articlesBlock = slice('match /platformConfig/articles/items', '// Client projects');
const extensionsBlock = slice('match /extensions/{extensionId}', 'match /comments/{commentId}');

const checks = [
  [
    'Public order create is shape-locked (hasOnly allowlist)',
    () => ordersBlock.includes('hasOnly(['),
  ],
  [
    "Public order create must start as status 'intake'",
    () => ordersBlock.includes("request.resource.data.status == 'intake'"),
  ],
  [
    'Orders are never world-readable',
    () => !ordersBlock.includes('allow read: if true'),
  ],
  [
    'Payment claims are created pending-only',
    () => ordersBlock.includes("request.resource.data.status == 'pending'"),
  ],
  [
    'Claim currencies are exactly BDT / INR / USD',
    () => ordersBlock.includes("['BDT', 'INR', 'USD']"),
  ],
  [
    'Chat sender is bound to the writer role (architect/client)',
    () =>
      ordersBlock.includes("request.resource.data.sender == 'architect'") &&
      ordersBlock.includes("request.resource.data.sender == 'client'"),
  ],
  [
    'Order files are size-capped in the rules (1,000,000)',
    () => ordersBlock.includes('request.resource.data.size <= 1000000'),
  ],
  [
    'Owner cascade-delete exists for order subcollections (>= 6 grants)',
    () => (ordersBlock.match(/allow delete: if isOwner\(\)/g) ?? []).length >= 6,
  ],
  [
    'Reviews are always created unpublished',
    () => rules.includes('request.resource.data.published == false'),
  ],
  [
    'Payment history is owner-only to read and create',
    () => historyBlock.includes('allow read, create: if isOwner();'),
  ],
  [
    'Payment history is append-only (update/delete denied to everyone)',
    () => historyBlock.includes('allow update, delete: if false;'),
  ],
  [
    'Payment config is signed-in-only, never public',
    () => configBlock.includes("docId == 'payment' && isSignedIn()"),
  ],
  [
    'Client roster records are owner-only',
    () => rules.includes('match /clients/{clientId}') && rules.includes('allow read, write: if isOwner();'),
  ],
  [
    'Audit logs are append-only',
    () => slice('match /audit_logs/{docId}', '// Audit report leads').includes('allow update, delete: if false;'),
  ],
  [
    'Client profiles are bound to the account uid',
    () => usersBlock.includes('request.auth.uid == userId'),
  ],
  [
    'Profile email must equal the sign-in token email',
    () => usersBlock.includes('request.resource.data.email == request.auth.token.email'),
  ],
  [
    'Clients can never self-verify a phone number',
    () =>
      usersBlock.includes('request.resource.data.phoneVerified == false') &&
      usersBlock.includes('request.resource.data.phoneVerified == resource.data.phoneVerified'),
  ],
  [
    'A saved profile phone must be claimed in the registry (getAfter)',
    () => usersBlock.includes('getAfter(') && usersBlock.includes('phoneRegistry'),
  ],
  [
    'Phone registry is create-only (updates denied to everyone)',
    () => registryBlock.includes('allow update: if false;'),
  ],
  [
    'Phone registry is never listable (no number enumeration)',
    () => registryBlock.includes('allow list: if false;'),
  ],
  [
    'Registry claims are bound to the claimant uid',
    () => registryBlock.includes('request.resource.data.uid == request.auth.uid'),
  ],
  [
    'Client error log create is shape-locked (hasOnly allowlist)',
    () => clientErrorsBlock.includes('hasOnly(['),
  ],
  [
    'Client error log caps the message size (500)',
    () => clientErrorsBlock.includes('request.resource.data.message.size() <= 500'),
  ],
  [
    'Client error log is readable by the owner only',
    () =>
      clientErrorsBlock.includes('allow read, update, delete: if isOwner();') &&
      !clientErrorsBlock.includes('allow read: if true'),
  ],
  [
    'Lead create is shape-locked (exact hasOnly field list)',
    () =>
      leadsBlock.includes(
        "hasOnly(['email', 'domain', 'score', 'grade', 'createdAt', 'source', 'quote', 'entryPage'])",
      ),
  ],
  [
    'Lead entryPage is optional (absent-or-guarded create field)',
    () => leadsBlock.includes("!('entryPage' in request.resource.data)"),
  ],
  [
    'Lead entryPage is a bounded path string (string, <= 200, starts with /)',
    () =>
      leadsBlock.includes('request.resource.data.entryPage is string') &&
      leadsBlock.includes('request.resource.data.entryPage.size() <= 200') &&
      leadsBlock.includes("request.resource.data.entryPage.matches('^/.*')"),
  ],
  [
    'Lead email is a bounded string (4–159 chars)',
    () =>
      leadsBlock.includes('request.resource.data.email is string') &&
      leadsBlock.includes('request.resource.data.email.size() > 3') &&
      leadsBlock.includes('request.resource.data.email.size() < 160'),
  ],
  [
    'Quote map keys are allowlisted (hasOnly)',
    () =>
      leadsBlock.includes(
        "quote.keys().hasOnly(['serviceLineId', 'platforms', 'adSpendBand', 'storeCount', 'problem', 'whatsapp'])",
      ),
  ],
  [
    'Quote map required fields are typed (serviceLineId/platforms/adSpendBand/storeCount)',
    () =>
      leadsBlock.includes('request.resource.data.quote.serviceLineId is string') &&
      leadsBlock.includes('request.resource.data.quote.platforms is list') &&
      leadsBlock.includes('request.resource.data.quote.adSpendBand is string') &&
      leadsBlock.includes('request.resource.data.quote.storeCount is string'),
  ],
  [
    'Quote problem free-text is capped (string, <= 1200)',
    () =>
      leadsBlock.includes('request.resource.data.quote.problem is string') &&
      leadsBlock.includes('request.resource.data.quote.problem.size() <= 1200'),
  ],
  [
    'Quote whatsapp free-text is capped (string, <= 32)',
    () =>
      leadsBlock.includes('request.resource.data.quote.whatsapp is string') &&
      leadsBlock.includes('request.resource.data.quote.whatsapp.size() <= 32'),
  ],
  [
    'Comments are public only once approved (never world-readable raw)',
    () =>
      commentsBlock.includes("resource.data.status == 'approved'") &&
      !commentsBlock.includes('allow read: if true'),
  ],
  [
    'Comment authors can read their own comments at any status',
    () => commentsBlock.includes('resource.data.authorUid == request.auth.uid'),
  ],
  [
    'Comment create is shape-locked (exact hasOnly field list)',
    () =>
      commentsBlock.includes(
        "'postId', 'authorUid', 'authorName', 'body', 'status',",
      ) &&
      commentsBlock.includes(
        "'parentId', 'isOwner', 'aiClass', 'aiDraft', 'createdAt'",
      ),
  ],
  [
    'Comment create is bound to the writer uid',
    () => commentsBlock.includes('request.resource.data.authorUid == request.auth.uid'),
  ],
  [
    'Non-owner comments are born pending and never owner-flagged',
    () =>
      commentsBlock.includes('request.resource.data.isOwner == false') &&
      commentsBlock.includes("request.resource.data.status == 'pending'"),
  ],
  [
    'Comment body is capped in the rules (1-1000 chars)',
    () =>
      commentsBlock.includes('request.resource.data.body is string') &&
      commentsBlock.includes('request.resource.data.body.size() <= 1000'),
  ],
  [
    'Comment author name is capped in the rules (<= 80 chars)',
    () => commentsBlock.includes('request.resource.data.authorName.size() <= 80'),
  ],
  [
    'Comment screening fields are born null (no pre-seeded class or draft)',
    () =>
      commentsBlock.includes('request.resource.data.aiClass == null') &&
      commentsBlock.includes('request.resource.data.aiDraft == null'),
  ],
  [
    'Comment createdAt is server time (== request.time)',
    () => commentsBlock.includes('request.resource.data.createdAt == request.time'),
  ],
  [
    'Comment updates are owner-only and diff-guarded to status/aiClass/aiDraft',
    () =>
      commentsBlock.includes('allow update: if isOwner()') &&
      commentsBlock.includes(".hasOnly(['status', 'aiClass', 'aiDraft'])"),
  ],
  [
    'Comment delete is owner-only',
    () => commentsBlock.includes('allow delete: if isOwner();'),
  ],
  [
    'Article items are public only once published (never world-readable raw)',
    () =>
      articlesBlock.includes('resource.data.published == true') &&
      !articlesBlock.includes('allow read: if true'),
  ],
  [
    'Product items are public only once published (never world-readable raw)',
    () =>
      productsBlock.includes('resource.data.published == true') &&
      !productsBlock.includes('allow read: if true'),
  ],
  [
    'Article/product writes stay owner-only behind the published gate',
    () =>
      articlesBlock.includes('allow write: if isOwner();') &&
      productsBlock.includes('allow write: if isOwner();'),
  ],
  [
    'Lead create requires the full core shape (hasAll email/domain/score/grade/createdAt)',
    () =>
      leadsBlock.includes(
        "hasAll(['email', 'domain', 'score', 'grade', 'createdAt'])",
      ),
  ],
  [
    'Lead createdAt is server time (== request.time)',
    () => leadsBlock.includes('request.resource.data.createdAt == request.time'),
  ],
  [
    'Extension records are public only when live (visible && not archived)',
    () =>
      extensionsBlock.includes('resource.data.visibility.visible == true') &&
      extensionsBlock.includes('resource.data.visibility.archived == false') &&
      !extensionsBlock.includes('allow read: if true'),
  ],
  [
    'Extension writes stay owner-only behind the live gate',
    () => extensionsBlock.includes('allow write: if isOwner();'),
  ],
  [
    'Extension reads keep the owner override (console sees hidden/archived)',
    () => extensionsBlock.includes('allow read: if isOwner()'),
  ],
];

let failed = 0;
for (const [name, fn] of checks) {
  let ok = false;
  try {
    ok = fn();
  } catch {
    ok = false;
  }
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failed += 1;
}
console.log(`\n${checks.length - failed}/${checks.length} invariants hold.`);
process.exit(failed === 0 ? 0 : 1);
