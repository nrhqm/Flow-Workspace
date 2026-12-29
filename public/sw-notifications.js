/* Flow Workspace — PWA & Mobile Browser Notification Service Worker Extension */

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const action = event.action || 'open';

  const params = new URLSearchParams();
  if (data.targetView) params.set('view', data.targetView);
  if (data.taskId) params.set('taskId', data.taskId);
  if (data.taskDate) params.set('taskDate', data.taskDate);
  if (data.chatId) params.set('chatId', data.chatId);
  if (action === 'reply') params.set('focusReply', '1');

  const query = params.toString();
  const targetUrl = query ? `/?${query}` : '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientsList) => {
        for (const client of clientsList) {
          if ('focus' in client) {
            client.postMessage({
              type: 'FLOW_SW_NOTIFICATION_TAP',
              payload: { ...data, focusReply: action === 'reply' },
            });
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
