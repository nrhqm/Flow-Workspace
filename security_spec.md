# Flow Workspace Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **PII Isolation**: `/users/{userId}` and `/users/{userId}/contacts/{contactId}` contain private PII (`email`, `phone`) and are strictly accessible only by `request.auth.uid == userId`.
2. **Directory Purity**: `/directory/{userId}` stores only non-PII workspace identity fields (`uid`, `name`, `division`, `company`, `jobTitle`, `photoUrl`, `online`, `lastSeen`, `updatedAt`). Users may only create/update their own directory card.
3. **Task Membership & Creator-Only Deletion**: `/tasks/{taskId}` can only be read or queried (`list`) by users present in `resource.data.memberIds`. Only `creatorId` can delete a task or edit core task attributes; other assigned members can only update `status`, `attachments`, and `updatedAt`.
4. **Master Gate on Task Notes**: `/tasks/{taskId}/notes/{noteId}` checks the parent task document via `get()` to ensure the requester is currently in `parent.data.memberIds` and `authorId == request.auth.uid`.
5. **Chat Membership & Community Admin RBAC**: `/chats/{chatId}` can only be read/listed by users in `resource.data.memberIds`. Community admin actions (`name`, `description`, `photoUrl`, `memberIds`, `adminIds`) require `request.auth.uid in existing().adminIds`. Regular members may only update message preview or their own `archivedBy`/`mutedBy` state.
6. **Master Gate on Chat Messages**: `/chats/{chatId}/messages/{messageId}` checks the parent chat document via `get()` to verify `request.auth.uid in parent.data.memberIds` and `senderId == request.auth.uid`.
7. **Cross-User Connection Requests**: `/contactRequests/{requestId}` strictly isolates read/list/create/update to `participantIds` (size 2), enforces `fromUid == request.auth.uid` on creation with `status: 'pending'`, and restricts accept/decline updates solely to `toUid == request.auth.uid`.
8. **Temporal & Structural Integrity**: All `createdAt` / `updatedAt` timestamps must match `request.time`; all document IDs must satisfy `^[a-zA-Z0-9_-]+$` (`<= 128` chars); all strings and arrays have strict upper bounds; shadow fields are rejected via `hasOnly()`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **PII Cross-User Read**: Authenticated user `user_b` reads `/users/user_a`.
2. **Shadow Field Injection on Profile**: `user_a` writes `/users/user_a` with ghost field `{ "isSuperAdmin": true }`.
3. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts to create `/tasks/task_1`.
4. **Task Identity Spoofing**: `user_b` creates `/tasks/task_spoof` setting `creatorId: "user_a"`.
5. **Non-Creator Task Deletion**: Assigned member `user_b` attempts to delete `/tasks/task_1` created by `user_a`.
6. **Member Privilege Escalation on Task Update**: Assigned member `user_b` tries to change `title` or `creatorId` on `user_a`'s task.
7. **Orphaned / Unauthorized Task Note**: User `user_c` (not in `task_1.memberIds`) attempts to create `/tasks/task_1/notes/note_x`.
8. **ID Poisoning**: Creating `/tasks/../../../evil` or a 200-character document ID.
9. **Resource Exhaustion (1MB String)**: Creating a task with `title` exceeding 120 chars or `memberIds` exceeding 20 entries.
10. **Non-Admin Community Hijack**: Non-admin member `user_b` updates `adminIds` or kicks members in `/chats/comm_1`.
11. **Backdated Timestamp Forgery**: Creating a message with client-spoofed `createdAt` instead of `request.time`.
12. **Blanket Query Scraping**: User `user_c` queries `/chats` or `/tasks` without `memberIds` membership match.
