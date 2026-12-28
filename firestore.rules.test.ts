import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = fs.existsSync(path.resolve('firestore.rules'))
  ? path.resolve('firestore.rules')
  : path.resolve('DRAFT_firestore.rules');
const rulesText = fs.readFileSync(rulesPath, 'utf-8');

test('Dirty Dozen security invariants are structurally enforced in Firestore rules', () => {
  // 1. Default deny catch-all at top
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);

  // 2. PII isolation on /users/{userId}
  assert.match(rulesText, /match \/users\/\{userId\}[\s\S]*?allow get: if isValidId\(userId\) && isOwner\(userId\);/);
  assert.match(rulesText, /match \/users\/\{userId\}[\s\S]*?allow list: if false;/);

  // 3. Verified email required on writes
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);

  // 4. Shadow-field protection via hasOnly on every entity blueprint
  assert.match(rulesText, /function isValidUserProfile[\s\S]*?\.hasOnly\(/);
  assert.match(rulesText, /function isValidTask[\s\S]*?\.hasOnly\(/);
  assert.match(rulesText, /function isValidChatThread[\s\S]*?\.hasOnly\(/);
  assert.match(rulesText, /function isValidChatMessage[\s\S]*?\.hasOnly\(/);

  // 5. Creator-only task deletion
  assert.match(rulesText, /allow delete: if isVerified\(\) && isValidId\(taskId\) && existing\(\)\.creatorId == request\.auth\.uid;/);

  // 6. Tiered task update separating creator vs member
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly\(\[\s*'status', 'attachments', 'updatedAt'/);

  // 7. Master Gate get() on subcollections notes & messages
  assert.match(rulesText, /get\(\/databases\/\$\(database\)\/documents\/tasks\/\$\(taskId\)\)\.data\.memberIds/);
  assert.match(rulesText, /get\(\/databases\/\$\(database\)\/documents\/chats\/\$\(chatId\)\)\.data\.memberIds/);

  // 8. ID poisoning guard regex and size check
  assert.match(rulesText, /id\.size\(\) <= 128 && id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);

  // 9. Community admin RBAC separation
  assert.match(rulesText, /request\.auth\.uid in existing\(\)\.adminIds/);

  // 10. Strict server timestamp validation
  assert.match(rulesText, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rulesText, /incoming\(\)\.updatedAt == request\.time/);

  // 11. Secure list queries on tasks and chats
  assert.match(rulesText, /allow list: if isSignedIn\(\) && request\.auth\.uid in resource\.data\.memberIds;/);

  // 12. No PII fields in directory blueprint
  const dirMatch = rulesText.match(/function isValidDirectoryMember[\s\S]*?\}/);
  assert.ok(dirMatch, 'isValidDirectoryMember must exist');
  assert.equal(dirMatch[0].includes("'email'"), false);
  assert.equal(dirMatch[0].includes("'phone'"), false);

  // 13. Cross-user contactRequests rules strictly scoped to participants
  assert.match(rulesText, /function isValidContactRequest[\s\S]*?\.hasOnly\(/);
  assert.match(rulesText, /match \/contactRequests\/\{requestId\}[\s\S]*?allow list: if isSignedIn\(\)[\s\S]*?request\.auth\.uid in resource\.data\.participantIds;/);
});
