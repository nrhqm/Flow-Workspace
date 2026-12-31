import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');
const appMainDir = path.join(androidDir, 'app', 'src', 'main');
const resDir = path.join(appMainDir, 'res');
const sourceResDir = path.join(rootDir, 'android-assets', 'res');
const javaPkgDir = path.join(
  appMainDir,
  'java',
  'com',
  'eightstudio',
  'flowworkspace'
);

if (!fs.existsSync(appMainDir)) {
  console.error('Android project directory not found. Run `npx cap add android` first.');
  process.exit(1);
}

// 1. Copy generated brand mipmap icons & notification status icons
if (fs.existsSync(sourceResDir)) {
  const entries = fs.readdirSync(sourceResDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const srcSub = path.join(sourceResDir, entry.name);
    const dstSub = path.join(resDir, entry.name);
    fs.mkdirSync(dstSub, { recursive: true });
    for (const file of fs.readdirSync(srcSub)) {
      fs.copyFileSync(path.join(srcSub, file), path.join(dstSub, file));
    }
  }
}

// 2. Ensure white adaptive launcher background matching custom logo
const valuesDir = path.join(resDir, 'values');
fs.mkdirSync(valuesDir, { recursive: true });
fs.writeFileSync(
  path.join(valuesDir, 'ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#FFFFFF</color>
</resources>
`
);

const anydpiDir = path.join(resDir, 'mipmap-anydpi-v26');
fs.mkdirSync(anydpiDir, { recursive: true });
const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
`;
fs.writeFileSync(path.join(anydpiDir, 'ic_launcher.xml'), adaptiveXml);
fs.writeFileSync(path.join(anydpiDir, 'ic_launcher_round.xml'), adaptiveXml);

// 3. Configure strings.xml (App Name, Home Screen Widget description, Launcher Shortcuts)
fs.writeFileSync(
  path.join(valuesDir, 'strings.xml'),
  `<?xml version='1.0' encoding='utf-8'?>
<resources>
    <string name="app_name">Flow Workspace</string>
    <string name="title_activity_main">Flow Workspace</string>
    <string name="package_name">com.eightstudio.flowworkspace</string>
    <string name="custom_url_scheme">com.eightstudio.flowworkspace</string>
    <string name="widget_daily_tasks_desc">View &amp; complete Daily Tasks and add a new schedule right from your Home Screen.</string>
    <string name="shortcut_add_schedule_short">Add Schedule</string>
    <string name="shortcut_add_schedule_long">Add New Schedule</string>
    <string name="shortcut_daily_tasks_short">Daily Tasks</string>
    <string name="shortcut_daily_tasks_long">Today\\'s Task</string>
</resources>
`
);

// 4. Write Home Screen Daily Tasks Widget Drawables, Layouts, Provider Info & Launcher Shortcuts
const drawableDir = path.join(resDir, 'drawable');
const layoutDir = path.join(resDir, 'layout');
const xmlDir = path.join(resDir, 'xml');
fs.mkdirSync(drawableDir, { recursive: true });
fs.mkdirSync(layoutDir, { recursive: true });
fs.mkdirSync(xmlDir, { recursive: true });

fs.writeFileSync(
  path.join(drawableDir, 'widget_bg_card.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#FFFFFF" />
    <corners android:radius="22dp" />
    <stroke android:width="1dp" android:color="#E2E8F0" />
</shape>
`
);

fs.writeFileSync(
  path.join(drawableDir, 'widget_btn_cobalt.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#435DF9" />
    <corners android:radius="999dp" />
</shape>
`
);

fs.writeFileSync(
  path.join(drawableDir, 'widget_item_bg.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#F7F8FC" />
    <corners android:radius="14dp" />
    <stroke android:width="1dp" android:color="#E8ECF4" />
</shape>
`
);

fs.writeFileSync(
  path.join(drawableDir, 'widget_check_open.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="oval">
    <size android:width="22dp" android:height="22dp" />
    <solid android:color="#FFFFFF" />
    <stroke android:width="2dp" android:color="#94A3B8" />
</shape>
`
);

fs.writeFileSync(
  path.join(drawableDir, 'widget_check_done.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item>
        <shape android:shape="oval">
            <size android:width="22dp" android:height="22dp" />
            <solid android:color="#435DF9" />
        </shape>
    </item>
    <item
        android:width="14dp"
        android:height="14dp"
        android:gravity="center">
        <vector
            android:width="24dp"
            android:height="24dp"
            android:viewportWidth="24"
            android:viewportHeight="24">
            <path
                android:pathData="M20,6L9,17L4,12"
                android:strokeWidth="3"
                android:strokeColor="#FFFFFF"
                android:strokeLineCap="round"
                android:strokeLineJoin="round"
                android:fillColor="#00000000" />
        </vector>
    </item>
</layer-list>
`
);

fs.writeFileSync(
  path.join(layoutDir, 'widget_daily_tasks.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:id="@+id/widget_root"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="vertical"
    android:background="@drawable/widget_bg_card"
    android:padding="14dp">

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:orientation="horizontal"
        android:gravity="center_vertical"
        android:paddingBottom="10dp">

        <LinearLayout
            android:id="@+id/widget_header_open"
            android:layout_width="0dp"
            android:layout_height="wrap_content"
            android:layout_weight="1"
            android:orientation="vertical">

            <TextView
                android:id="@+id/widget_title"
                android:layout_width="wrap_content"
                android:layout_height="wrap_content"
                android:text="Daily Tasks"
                android:textColor="#111827"
                android:textSize="15sp"
                android:textStyle="bold"
                android:maxLines="1"
                android:ellipsize="end" />

            <TextView
                android:id="@+id/widget_subtitle"
                android:layout_width="wrap_content"
                android:layout_height="wrap_content"
                android:text="Flow Workspace · Today"
                android:textColor="#64748B"
                android:textSize="11sp"
                android:maxLines="1"
                android:ellipsize="end" />
        </LinearLayout>

        <TextView
            android:id="@+id/widget_btn_add_schedule"
            android:layout_width="wrap_content"
            android:layout_height="34dp"
            android:gravity="center"
            android:paddingLeft="13dp"
            android:paddingRight="13dp"
            android:background="@drawable/widget_btn_cobalt"
            android:text="+ Schedule"
            android:textColor="#FFFFFF"
            android:textSize="12sp"
            android:textStyle="bold" />
    </LinearLayout>

    <ListView
        android:id="@+id/widget_task_list"
        android:layout_width="match_parent"
        android:layout_height="0dp"
        android:layout_weight="1"
        android:divider="@android:color/transparent"
        android:dividerHeight="6dp"
        android:scrollbars="none" />

    <LinearLayout
        android:id="@+id/widget_empty_view"
        android:layout_width="match_parent"
        android:layout_height="0dp"
        android:layout_weight="1"
        android:gravity="center"
        android:orientation="vertical"
        android:padding="12dp">

        <TextView
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:text="No schedules for today"
            android:textColor="#475569"
            android:textSize="13sp"
            android:textStyle="bold" />

        <TextView
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginTop="3dp"
            android:text="Tap + Schedule to create a new task"
            android:textColor="#94A3B8"
            android:textSize="11sp" />
    </LinearLayout>
</LinearLayout>
`
);

fs.writeFileSync(
  path.join(layoutDir, 'widget_task_item.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:id="@+id/widget_item_row"
    android:layout_width="match_parent"
    android:layout_height="wrap_content"
    android:orientation="horizontal"
    android:gravity="center_vertical"
    android:background="@drawable/widget_item_bg"
    android:paddingLeft="10dp"
    android:paddingRight="12dp"
    android:paddingTop="9dp"
    android:paddingBottom="9dp">

    <FrameLayout
        android:id="@+id/widget_item_check_wrap"
        android:layout_width="32dp"
        android:layout_height="32dp"
        android:layout_marginRight="8dp">

        <ImageView
            android:id="@+id/widget_item_check_icon"
            android:layout_width="22dp"
            android:layout_height="22dp"
            android:layout_gravity="center"
            android:contentDescription="Complete task"
            android:src="@drawable/widget_check_open" />
    </FrameLayout>

    <LinearLayout
        android:id="@+id/widget_item_body"
        android:layout_width="0dp"
        android:layout_height="wrap_content"
        android:layout_weight="1"
        android:orientation="vertical">

        <TextView
            android:id="@+id/widget_item_title"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:text="Task title"
            android:textColor="#111827"
            android:textSize="13sp"
            android:textStyle="bold"
            android:maxLines="1"
            android:ellipsize="end" />

        <TextView
            android:id="@+id/widget_item_meta"
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="1dp"
            android:text="09:00 – 10:00 · Division"
            android:textColor="#435DF9"
            android:textSize="11sp"
            android:maxLines="1"
            android:ellipsize="end" />
    </LinearLayout>
</LinearLayout>
`
);

fs.writeFileSync(
  path.join(xmlDir, 'daily_tasks_widget_info.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:minWidth="250dp"
    android:minHeight="140dp"
    android:minResizeWidth="180dp"
    android:minResizeHeight="110dp"
    android:updatePeriodMillis="1800000"
    android:initialLayout="@layout/widget_daily_tasks"
    android:description="@string/widget_daily_tasks_desc"
    android:resizeMode="horizontal|vertical"
    android:widgetCategory="home_screen" />
`
);

fs.writeFileSync(
  path.join(xmlDir, 'shortcuts.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
    <shortcut
        android:shortcutId="add_schedule"
        android:enabled="true"
        android:icon="@mipmap/ic_launcher"
        android:shortcutShortLabel="@string/shortcut_add_schedule_short"
        android:shortcutLongLabel="@string/shortcut_add_schedule_long">
        <intent
            android:action="com.eightstudio.flowworkspace.ACTION_NEW_SCHEDULE"
            android:targetPackage="com.eightstudio.flowworkspace"
            android:targetClass="com.eightstudio.flowworkspace.MainActivity" />
    </shortcut>
    <shortcut
        android:shortcutId="daily_tasks"
        android:enabled="true"
        android:icon="@mipmap/ic_launcher"
        android:shortcutShortLabel="@string/shortcut_daily_tasks_short"
        android:shortcutLongLabel="@string/shortcut_daily_tasks_long">
        <intent
            android:action="com.eightstudio.flowworkspace.ACTION_OPEN_TODAY"
            android:targetPackage="com.eightstudio.flowworkspace"
            android:targetClass="com.eightstudio.flowworkspace.MainActivity" />
    </shortcut>
</shortcuts>
`
);

// 5. Write Native Java Classes (Store, Notification Direct Reply Receiver, Widget Service & Provider, JS Bridge, MainActivity)
fs.mkdirSync(javaPkgDir, { recursive: true });

fs.writeFileSync(
  path.join(javaPkgDir, 'FlowNativeStore.java'),
  `package com.eightstudio.flowworkspace;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONObject;

public final class FlowNativeStore {
    private static final String PREFS_NAME = "flow_native_store_v1";
    private static final String KEY_PENDING_REPLIES = "pending_replies_json";
    private static final String KEY_PENDING_TOGGLES = "pending_widget_toggles_json";
    private static final String KEY_WIDGET_PAYLOAD = "widget_payload_json";
    private static final String KEY_LAUNCH_ACTION = "pending_launch_action_json";
    private static final Object LOCK = new Object();

    private FlowNativeStore() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static void enqueueReply(Context ctx, String chatId, String replyText) {
        if (chatId == null || chatId.isEmpty() || replyText == null || replyText.trim().isEmpty()) {
            return;
        }
        synchronized (LOCK) {
            try {
                SharedPreferences sp = prefs(ctx);
                JSONArray arr = new JSONArray(sp.getString(KEY_PENDING_REPLIES, "[]"));
                JSONObject item = new JSONObject();
                item.put("chatId", chatId);
                item.put("text", replyText.trim());
                item.put("createdAtMs", System.currentTimeMillis());
                arr.put(item);

                JSONArray trimmed = new JSONArray();
                int start = Math.max(0, arr.length() - 40);
                for (int i = start; i < arr.length(); i++) {
                    trimmed.put(arr.get(i));
                }
                sp.edit().putString(KEY_PENDING_REPLIES, trimmed.toString()).apply();
            } catch (Exception ignored) {
            }
        }
    }

    public static String consumePendingReplies(Context ctx) {
        synchronized (LOCK) {
            SharedPreferences sp = prefs(ctx);
            String json = sp.getString(KEY_PENDING_REPLIES, "[]");
            sp.edit().putString(KEY_PENDING_REPLIES, "[]").apply();
            return json != null ? json : "[]";
        }
    }

    public static void saveWidgetPayload(Context ctx, String payloadJson) {
        synchronized (LOCK) {
            prefs(ctx).edit().putString(KEY_WIDGET_PAYLOAD, payloadJson != null ? payloadJson : "{}").apply();
        }
    }

    public static JSONObject readWidgetPayload(Context ctx) {
        synchronized (LOCK) {
            try {
                String raw = prefs(ctx).getString(KEY_WIDGET_PAYLOAD, "{}");
                return new JSONObject(raw != null ? raw : "{}");
            } catch (Exception e) {
                return new JSONObject();
            }
        }
    }

    public static void toggleWidgetTaskOptimistic(Context ctx, String taskId) {
        if (taskId == null || taskId.isEmpty()) return;
        synchronized (LOCK) {
            try {
                SharedPreferences sp = prefs(ctx);
                JSONObject payload = new JSONObject(sp.getString(KEY_WIDGET_PAYLOAD, "{}"));
                JSONArray tasks = payload.optJSONArray("tasks");
                String nextStatus = "done";

                if (tasks != null) {
                    int openCount = 0;
                    for (int i = 0; i < tasks.length(); i++) {
                        JSONObject t = tasks.optJSONObject(i);
                        if (t == null) continue;
                        if (taskId.equals(t.optString("id"))) {
                            String curr = t.optString("status", "open");
                            nextStatus = "done".equals(curr) ? "open" : "done";
                            t.put("status", nextStatus);
                        }
                        if (!"done".equals(t.optString("status", "open"))) {
                            openCount++;
                        }
                    }
                    payload.put("openCount", openCount);
                    sp.edit().putString(KEY_WIDGET_PAYLOAD, payload.toString()).apply();
                }

                JSONArray toggles = new JSONArray(sp.getString(KEY_PENDING_TOGGLES, "[]"));
                JSONObject entry = new JSONObject();
                entry.put("taskId", taskId);
                entry.put("status", nextStatus);
                toggles.put(entry);
                sp.edit().putString(KEY_PENDING_TOGGLES, toggles.toString()).apply();
            } catch (Exception ignored) {
            }
        }
    }

    public static String consumePendingWidgetToggles(Context ctx) {
        synchronized (LOCK) {
            SharedPreferences sp = prefs(ctx);
            String json = sp.getString(KEY_PENDING_TOGGLES, "[]");
            sp.edit().putString(KEY_PENDING_TOGGLES, "[]").apply();
            return json != null ? json : "[]";
        }
    }

    public static void saveLaunchAction(Context ctx, String actionJson) {
        synchronized (LOCK) {
            prefs(ctx).edit().putString(KEY_LAUNCH_ACTION, actionJson != null ? actionJson : "").apply();
        }
    }

    public static String consumeLaunchAction(Context ctx) {
        synchronized (LOCK) {
            SharedPreferences sp = prefs(ctx);
            String json = sp.getString(KEY_LAUNCH_ACTION, "");
            sp.edit().putString(KEY_LAUNCH_ACTION, "").apply();
            return json != null ? json : "";
        }
    }
}
`
);

fs.writeFileSync(
  path.join(javaPkgDir, 'FlowReplyReceiver.java'),
  `package com.eightstudio.flowworkspace;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import androidx.core.app.NotificationCompat;
import androidx.core.app.RemoteInput;

public class FlowReplyReceiver extends BroadcastReceiver {
    public static final String ACTION_DIRECT_REPLY = "com.eightstudio.flowworkspace.ACTION_DIRECT_REPLY";
    public static final String KEY_TEXT_REPLY = "key_flow_text_reply";
    public static final String EXTRA_CHAT_ID = "extra_chat_id";
    public static final String EXTRA_NOTIF_ID = "extra_notif_id";
    public static final String EXTRA_CHAT_TITLE = "extra_chat_title";
    public static final String CHANNEL_ID = "flow_workspace_alerts";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !ACTION_DIRECT_REPLY.equals(intent.getAction())) {
            return;
        }

        Bundle results = RemoteInput.getResultsFromIntent(intent);
        if (results == null) return;

        CharSequence replySeq = results.getCharSequence(KEY_TEXT_REPLY);
        String replyText = replySeq != null ? replySeq.toString().trim() : "";
        String chatId = intent.getStringExtra(EXTRA_CHAT_ID);
        String chatTitle = intent.getStringExtra(EXTRA_CHAT_TITLE);
        int notifId = intent.getIntExtra(EXTRA_NOTIF_ID, 0);

        if (replyText.isEmpty() || chatId == null || chatId.isEmpty()) {
            return;
        }

        FlowNativeStore.enqueueReply(context, chatId, replyText);

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && notifId != 0) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel ch = nm.getNotificationChannel(CHANNEL_ID);
                if (ch == null) {
                    NotificationChannel created = new NotificationChannel(
                        CHANNEL_ID,
                        "Flow Workspace Alerts",
                        NotificationManager.IMPORTANCE_HIGH
                    );
                    nm.createNotificationChannel(created);
                }
            }

            NotificationCompat.Builder repliedNotification = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_flow)
                .setColor(0xFF435DF9)
                .setContentTitle(chatTitle != null && !chatTitle.isEmpty() ? chatTitle : "Flow Workspace")
                .setContentText("You: " + replyText)
                .setAutoCancel(true)
                .setOnlyAlertOnce(true)
                .setTimeoutAfter(2200L);

            nm.notify(notifId, repliedNotification.build());
        }

        MainActivity.notifyWebViewNativeSync();
    }
}
`
);

fs.writeFileSync(
  path.join(javaPkgDir, 'FlowDailyTaskWidgetService.java'),
  `package com.eightstudio.flowworkspace;

import android.content.Context;
import android.content.Intent;
import android.graphics.Paint;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import org.json.JSONArray;
import org.json.JSONObject;

public class FlowDailyTaskWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new TaskRemoteViewsFactory(this.getApplicationContext());
    }

    private static class TaskRemoteViewsFactory implements RemoteViewsFactory {
        private final Context context;
        private JSONArray tasks = new JSONArray();

        TaskRemoteViewsFactory(Context context) {
            this.context = context;
        }

        @Override
        public void onCreate() {
            loadData();
        }

        @Override
        public void onDataSetChanged() {
            loadData();
        }

        private void loadData() {
            JSONObject payload = FlowNativeStore.readWidgetPayload(context);
            JSONArray arr = payload.optJSONArray("tasks");
            tasks = arr != null ? arr : new JSONArray();
        }

        @Override
        public void onDestroy() {
            tasks = new JSONArray();
        }

        @Override
        public int getCount() {
            return tasks.length();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position < 0 || position >= tasks.length()) {
                return null;
            }
            JSONObject task = tasks.optJSONObject(position);
            if (task == null) return null;

            String taskId = task.optString("id", "");
            String title = task.optString("title", "Untitled Task");
            String startTime = task.optString("startTime", "");
            String endTime = task.optString("endTime", "");
            String division = task.optString("division", "");
            String date = task.optString("date", "");
            String status = task.optString("status", "open");
            boolean isDone = "done".equals(status);

            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_task_item);
            views.setTextViewText(R.id.widget_item_title, title);

            StringBuilder meta = new StringBuilder();
            if (!startTime.isEmpty()) {
                meta.append(startTime);
                if (!endTime.isEmpty()) {
                    meta.append(" – ").append(endTime);
                }
            }
            if (!division.isEmpty()) {
                if (meta.length() > 0) meta.append(" · ");
                meta.append(division);
            }
            views.setTextViewText(R.id.widget_item_meta, meta.toString());

            views.setImageViewResource(
                R.id.widget_item_check_icon,
                isDone ? R.drawable.widget_check_done : R.drawable.widget_check_open
            );
            views.setTextColor(R.id.widget_item_title, isDone ? 0xFF94A3B8 : 0xFF111827);
            views.setTextColor(R.id.widget_item_meta, isDone ? 0xFF94A3B8 : 0xFF435DF9);
            views.setInt(
                R.id.widget_item_title,
                "setPaintFlags",
                isDone
                    ? (Paint.ANTI_ALIAS_FLAG | Paint.STRIKE_THRU_TEXT_FLAG)
                    : Paint.ANTI_ALIAS_FLAG
            );

            Intent toggleFillIn = new Intent();
            toggleFillIn.putExtra(FlowDailyTaskWidgetProvider.EXTRA_ITEM_ACTION, "toggle_task");
            toggleFillIn.putExtra(FlowDailyTaskWidgetProvider.EXTRA_TASK_ID, taskId);
            toggleFillIn.putExtra(FlowDailyTaskWidgetProvider.EXTRA_TASK_DATE, date);
            views.setOnClickFillInIntent(R.id.widget_item_check_wrap, toggleFillIn);

            Intent openFillIn = new Intent();
            openFillIn.putExtra(FlowDailyTaskWidgetProvider.EXTRA_ITEM_ACTION, "open_task");
            openFillIn.putExtra(FlowDailyTaskWidgetProvider.EXTRA_TASK_ID, taskId);
            openFillIn.putExtra(FlowDailyTaskWidgetProvider.EXTRA_TASK_DATE, date);
            views.setOnClickFillInIntent(R.id.widget_item_body, openFillIn);

            return views;
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public boolean hasStableIds() {
            return false;
        }
    }
}
`
);

fs.writeFileSync(
  path.join(javaPkgDir, 'FlowDailyTaskWidgetProvider.java'),
  `package com.eightstudio.flowworkspace;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.widget.RemoteViews;
import org.json.JSONObject;

public class FlowDailyTaskWidgetProvider extends AppWidgetProvider {
    public static final String ACTION_WIDGET_ITEM_CLICK = "com.eightstudio.flowworkspace.ACTION_WIDGET_ITEM_CLICK";
    public static final String EXTRA_ITEM_ACTION = "extra_item_action";
    public static final String EXTRA_TASK_ID = "extra_task_id";
    public static final String EXTRA_TASK_DATE = "extra_task_date";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateSingleWidget(context, appWidgetManager, appWidgetId);
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent == null) return;

        if (ACTION_WIDGET_ITEM_CLICK.equals(intent.getAction())) {
            String itemAction = intent.getStringExtra(EXTRA_ITEM_ACTION);
            String taskId = intent.getStringExtra(EXTRA_TASK_ID);
            String taskDate = intent.getStringExtra(EXTRA_TASK_DATE);

            if ("toggle_task".equals(itemAction) && taskId != null && !taskId.isEmpty()) {
                FlowNativeStore.toggleWidgetTaskOptimistic(context, taskId);
                refreshAllWidgets(context);
                MainActivity.notifyWebViewNativeSync();
            } else if ("open_task".equals(itemAction) && taskId != null && !taskId.isEmpty()) {
                try {
                    JSONObject launch = new JSONObject();
                    launch.put("action", "open_task");
                    launch.put("taskId", taskId);
                    if (taskDate != null) launch.put("taskDate", taskDate);
                    FlowNativeStore.saveLaunchAction(context, launch.toString());
                } catch (Exception ignored) {
                }

                Intent launchIntent = new Intent(context, MainActivity.class);
                launchIntent.setAction(MainActivity.ACTION_OPEN_TASK);
                launchIntent.putExtra(EXTRA_TASK_ID, taskId);
                launchIntent.putExtra(EXTRA_TASK_DATE, taskDate);
                launchIntent.addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK |
                    Intent.FLAG_ACTIVITY_CLEAR_TOP |
                    Intent.FLAG_ACTIVITY_SINGLE_TOP
                );
                context.startActivity(launchIntent);
            }
        }
    }

    public static void updateSingleWidget(
        Context context,
        AppWidgetManager appWidgetManager,
        int appWidgetId
    ) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_daily_tasks);

        JSONObject payload = FlowNativeStore.readWidgetPayload(context);
        String todayLabel = payload.optString("todayLabel", "Today");
        int openCount = payload.optInt("openCount", 0);
        String subtitle = todayLabel + " · " + openCount + (openCount == 1 ? " open task" : " open tasks");
        views.setTextViewText(R.id.widget_subtitle, subtitle);

        int immutableFlags = PendingIntent.FLAG_UPDATE_CURRENT |
            (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);

        Intent openTodayIntent = new Intent(context, MainActivity.class);
        openTodayIntent.setAction(MainActivity.ACTION_OPEN_TODAY);
        openTodayIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
            Intent.FLAG_ACTIVITY_CLEAR_TOP |
            Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        PendingIntent openTodayPi = PendingIntent.getActivity(context, 4101, openTodayIntent, immutableFlags);
        views.setOnClickPendingIntent(R.id.widget_header_open, openTodayPi);

        Intent addScheduleIntent = new Intent(context, MainActivity.class);
        addScheduleIntent.setAction(MainActivity.ACTION_NEW_SCHEDULE);
        addScheduleIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
            Intent.FLAG_ACTIVITY_CLEAR_TOP |
            Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        PendingIntent addSchedulePi = PendingIntent.getActivity(context, 4102, addScheduleIntent, immutableFlags);
        views.setOnClickPendingIntent(R.id.widget_btn_add_schedule, addSchedulePi);
        views.setOnClickPendingIntent(R.id.widget_empty_view, addSchedulePi);

        Intent serviceIntent = new Intent(context, FlowDailyTaskWidgetService.class);
        serviceIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        serviceIntent.setData(Uri.parse(serviceIntent.toUri(Intent.URI_INTENT_SCHEME)));
        views.setRemoteAdapter(R.id.widget_task_list, serviceIntent);
        views.setEmptyView(R.id.widget_task_list, R.id.widget_empty_view);

        Intent itemClickTemplate = new Intent(context, FlowDailyTaskWidgetProvider.class);
        itemClickTemplate.setAction(ACTION_WIDGET_ITEM_CLICK);
        itemClickTemplate.setPackage(context.getPackageName());
        int mutableTemplateFlags = PendingIntent.FLAG_UPDATE_CURRENT |
            (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
        PendingIntent itemClickPi = PendingIntent.getBroadcast(
            context,
            4103 + appWidgetId,
            itemClickTemplate,
            mutableTemplateFlags
        );
        views.setPendingIntentTemplate(R.id.widget_task_list, itemClickPi);

        appWidgetManager.updateAppWidget(appWidgetId, views);
    }

    public static void refreshAllWidgets(Context context) {
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            ComponentName cn = new ComponentName(context, FlowDailyTaskWidgetProvider.class);
            int[] ids = mgr.getAppWidgetIds(cn);
            if (ids != null && ids.length > 0) {
                mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_task_list);
                for (int id : ids) {
                    updateSingleWidget(context, mgr, id);
                }
            }
        } catch (Exception ignored) {
        }
    }
}
`
);

fs.writeFileSync(
  path.join(javaPkgDir, 'FlowNativeBridge.java'),
  `package com.eightstudio.flowworkspace;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import androidx.core.app.RemoteInput;
import androidx.core.content.FileProvider;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public class FlowNativeBridge {
    private final Context appContext;

    public FlowNativeBridge(Context context) {
        this.appContext = context.getApplicationContext();
    }

    private void ensureAlertChannel(NotificationManager nm) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm != null) {
            NotificationChannel existing = nm.getNotificationChannel(FlowReplyReceiver.CHANNEL_ID);
            if (existing == null) {
                NotificationChannel channel = new NotificationChannel(
                    FlowReplyReceiver.CHANNEL_ID,
                    "Flow Workspace Alerts",
                    NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("Schedules, task reminders, activity updates, and incoming messages");
                channel.enableVibration(true);
                channel.enableLights(true);
                channel.setLightColor(0xFF435DF9);
                nm.createNotificationChannel(channel);
            }
        }
    }

    @JavascriptInterface
    public boolean showChatNotificationWithReply(
        int notifId,
        String conversationTitle,
        String senderName,
        String messageText,
        String chatId,
        boolean isCommunity
    ) {
        if (chatId == null || chatId.isEmpty()) return false;
        try {
            NotificationManager nm = (NotificationManager) appContext.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return false;
            ensureAlertChannel(nm);

            String safeTitle = (conversationTitle != null && !conversationTitle.isEmpty())
                ? conversationTitle
                : "Flow Workspace";
            String safeSender = (senderName != null && !senderName.isEmpty())
                ? senderName
                : safeTitle;
            String safeMessage = (messageText != null && !messageText.isEmpty())
                ? messageText
                : "New message";

            int openFlags = PendingIntent.FLAG_UPDATE_CURRENT |
                (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            Intent openChatIntent = new Intent(appContext, MainActivity.class);
            openChatIntent.setAction(MainActivity.ACTION_OPEN_CHAT);
            openChatIntent.putExtra(FlowReplyReceiver.EXTRA_CHAT_ID, chatId);
            openChatIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK |
                Intent.FLAG_ACTIVITY_CLEAR_TOP |
                Intent.FLAG_ACTIVITY_SINGLE_TOP
            );
            PendingIntent openChatPi = PendingIntent.getActivity(
                appContext,
                Math.abs(chatId.hashCode()),
                openChatIntent,
                openFlags
            );

            RemoteInput remoteInput = new RemoteInput.Builder(FlowReplyReceiver.KEY_TEXT_REPLY)
                .setLabel("Reply message...")
                .build();

            Intent replyIntent = new Intent(appContext, FlowReplyReceiver.class);
            replyIntent.setAction(FlowReplyReceiver.ACTION_DIRECT_REPLY);
            replyIntent.setPackage(appContext.getPackageName());
            replyIntent.putExtra(FlowReplyReceiver.EXTRA_CHAT_ID, chatId);
            replyIntent.putExtra(FlowReplyReceiver.EXTRA_NOTIF_ID, notifId);
            replyIntent.putExtra(FlowReplyReceiver.EXTRA_CHAT_TITLE, safeTitle);

            int replyFlags = PendingIntent.FLAG_UPDATE_CURRENT |
                (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent replyPi = PendingIntent.getBroadcast(
                appContext,
                notifId,
                replyIntent,
                replyFlags
            );

            NotificationCompat.Action replyAction = new NotificationCompat.Action.Builder(
                R.drawable.ic_stat_flow,
                "Reply",
                replyPi
            )
                .addRemoteInput(remoteInput)
                .setAllowGeneratedReplies(true)
                .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY)
                .setShowsUserInterface(false)
                .build();

            Person mePerson = new Person.Builder().setName("You").build();
            Person senderPerson = new Person.Builder().setName(safeSender).build();
            NotificationCompat.MessagingStyle messagingStyle = new NotificationCompat.MessagingStyle(mePerson)
                .setGroupConversation(isCommunity);
            if (isCommunity) {
                messagingStyle.setConversationTitle(safeTitle);
            }
            messagingStyle.addMessage(safeMessage, System.currentTimeMillis(), senderPerson);

            NotificationCompat.Builder builder = new NotificationCompat.Builder(
                appContext,
                FlowReplyReceiver.CHANNEL_ID
            )
                .setSmallIcon(R.drawable.ic_stat_flow)
                .setColor(0xFF435DF9)
                .setContentTitle(safeTitle)
                .setContentText(isCommunity ? (safeSender + ": " + safeMessage) : safeMessage)
                .setStyle(messagingStyle)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setAutoCancel(true)
                .setContentIntent(openChatPi)
                .addAction(replyAction);

            nm.notify(notifId, builder.build());
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public void updateDailyTasksWidget(String payloadJson) {
        FlowNativeStore.saveWidgetPayload(appContext, payloadJson);
        FlowDailyTaskWidgetProvider.refreshAllWidgets(appContext);
    }

    @JavascriptInterface
    public boolean isPinWidgetSupported() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(appContext);
            return mgr != null && mgr.isRequestPinAppWidgetSupported();
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public boolean requestPinDailyTaskWidget() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(appContext);
            if (mgr == null || !mgr.isRequestPinAppWidgetSupported()) {
                return false;
            }
            ComponentName provider = new ComponentName(appContext, FlowDailyTaskWidgetProvider.class);
            return mgr.requestPinAppWidget(provider, null, null);
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public String consumePendingReplies() {
        return FlowNativeStore.consumePendingReplies(appContext);
    }

    @JavascriptInterface
    public String consumePendingWidgetToggles() {
        return FlowNativeStore.consumePendingWidgetToggles(appContext);
    }

    @JavascriptInterface
    public String consumeLaunchAction() {
        return FlowNativeStore.consumeLaunchAction(appContext);
    }

    @JavascriptInterface
    public boolean startGoogleSignIn() {
        return MainActivity.launchNativeGoogleSignIn();
    }

    @JavascriptInterface
    public boolean saveDownloadFile(String filename, String mimeType, String dataUrlOrBase64) {
        if (dataUrlOrBase64 == null || dataUrlOrBase64.isEmpty()) {
            return false;
        }
        try {
            String cleanName = (filename == null || filename.trim().isEmpty())
                ? "flow-attachment"
                : filename.replaceAll("[^a-zA-Z0-9._ -]", "_").trim();
            String resolvedMime = (mimeType == null || mimeType.trim().isEmpty())
                ? "application/octet-stream"
                : mimeType.trim();

            String payload = dataUrlOrBase64;
            int commaIdx = payload.indexOf(',');
            if (payload.startsWith("data:") && commaIdx > 0) {
                String header = payload.substring(5, commaIdx);
                int semiIdx = header.indexOf(';');
                if (semiIdx > 0) {
                    resolvedMime = header.substring(0, semiIdx);
                }
                payload = payload.substring(commaIdx + 1);
            }

            byte[] bytes = Base64.decode(payload, Base64.DEFAULT);
            if (bytes == null || bytes.length == 0) {
                return false;
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, cleanName);
                values.put(MediaStore.Downloads.MIME_TYPE, resolvedMime);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                ContentResolver resolver = appContext.getContentResolver();
                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) return false;
                try (OutputStream out = resolver.openOutputStream(uri)) {
                    if (out == null) return false;
                    out.write(bytes);
                    out.flush();
                }
            } else {
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (dir != null && !dir.exists()) {
                    dir.mkdirs();
                }
                File outFile = new File(dir, cleanName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                    fos.flush();
                }
            }

            new Handler(Looper.getMainLooper()).post(() ->
                Toast.makeText(appContext, "Saved to Downloads: " + cleanName, Toast.LENGTH_SHORT).show()
            );
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public boolean downloadAndInstallApk(String apkUrl) {
        if (apkUrl == null || !apkUrl.startsWith("https://")) {
            return false;
        }
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                MainActivity.dispatchUpdateProgress("downloading", 0, "Starting download...");
                String currentUrl = apkUrl;
                for (int hops = 0; hops < 6; hops++) {
                    URL url = new URL(currentUrl);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    int status = conn.getResponseCode();
                    if (status == HttpURLConnection.HTTP_MOVED_TEMP
                        || status == HttpURLConnection.HTTP_MOVED_PERM
                        || status == HttpURLConnection.HTTP_SEE_OTHER
                        || status == 307
                        || status == 308) {
                        String nextLoc = conn.getHeaderField("Location");
                        conn.disconnect();
                        if (nextLoc == null || nextLoc.isEmpty()) break;
                        currentUrl = nextLoc;
                        continue;
                    }
                    break;
                }
                if (conn == null || conn.getResponseCode() >= 400) {
                    MainActivity.dispatchUpdateProgress("error", 0, "Failed to download update.");
                    return;
                }

                long total = conn.getContentLengthLong();
                File cacheRoot = appContext.getExternalCacheDir() != null
                    ? appContext.getExternalCacheDir()
                    : appContext.getCacheDir();
                File outFile = new File(cacheRoot, "FlowWorkspace-update.apk");
                if (outFile.exists()) outFile.delete();

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(outFile)) {
                    byte[] buf = new byte[16384];
                    long downloaded = 0;
                    int lastPct = -1;
                    int len;
                    while ((len = in.read(buf)) != -1) {
                        out.write(buf, 0, len);
                        downloaded += len;
                        int pct = total > 0 ? (int) Math.min(99, (downloaded * 100L) / total) : 50;
                        if (pct != lastPct && (pct % 5 == 0 || pct == 99)) {
                            lastPct = pct;
                            MainActivity.dispatchUpdateProgress("downloading", pct, "Downloading update...");
                        }
                    }
                    out.flush();
                }

                MainActivity.dispatchUpdateProgress("installing", 100, "Opening Android installer...");

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    && !appContext.getPackageManager().canRequestPackageInstalls()) {
                    MainActivity.dispatchUpdateProgress(
                        "permission",
                        100,
                        "Allow 'Install unknown apps' for Flow Workspace, then tap Update again."
                    );
                    Intent permIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + appContext.getPackageName())
                    );
                    permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    appContext.startActivity(permIntent);
                    return;
                }

                Uri apkUri = FileProvider.getUriForFile(
                    appContext,
                    appContext.getPackageName() + ".fileprovider",
                    outFile
                );
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                appContext.startActivity(installIntent);
            } catch (Exception e) {
                MainActivity.dispatchUpdateProgress("error", 0, "Download failed. Check your connection.");
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
        return true;
    }
}
`
);

fs.writeFileSync(
  path.join(javaPkgDir, 'MainActivity.java'),
  `package com.eightstudio.flowworkspace;

import android.app.Dialog;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.google.android.gms.auth.api.signin.GoogleSignIn;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.auth.api.signin.GoogleSignInClient;
import com.google.android.gms.auth.api.signin.GoogleSignInOptions;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.tasks.Task;
import java.lang.ref.WeakReference;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    public static final String ACTION_NEW_SCHEDULE = "com.eightstudio.flowworkspace.ACTION_NEW_SCHEDULE";
    public static final String ACTION_OPEN_TODAY = "com.eightstudio.flowworkspace.ACTION_OPEN_TODAY";
    public static final String ACTION_OPEN_TASK = "com.eightstudio.flowworkspace.ACTION_OPEN_TASK";
    public static final String ACTION_OPEN_CHAT = "com.eightstudio.flowworkspace.ACTION_OPEN_CHAT";
    private static final String FIREBASE_WEB_CLIENT_ID = "523303812163-e5c5uhsfkpmek2igtlsrmh5tgkimm4fk.apps.googleusercontent.com";

    private static WeakReference<MainActivity> activeInstance = new WeakReference<>(null);
    private GoogleSignInClient googleSignInClient;
    private ActivityResultLauncher<Intent> googleSignInLauncher;

    public static boolean launchNativeGoogleSignIn() {
        MainActivity act = activeInstance.get();
        if (act == null || act.googleSignInClient == null || act.googleSignInLauncher == null) {
            return false;
        }
        act.runOnUiThread(() -> {
            act.googleSignInClient.signOut().addOnCompleteListener(act, task -> {
                Intent signInIntent = act.googleSignInClient.getSignInIntent();
                act.googleSignInLauncher.launch(signInIntent);
            });
        });
        return true;
    }

    private void dispatchGoogleAuthResult(String idToken, int errorCode, String errorMessage) {
        if (this.bridge == null || this.bridge.getWebView() == null) return;
        try {
            JSONObject detail = new JSONObject();
            if (idToken != null && !idToken.isEmpty()) {
                detail.put("idToken", idToken);
            } else {
                detail.put("code", errorCode);
                detail.put("error", errorMessage != null ? errorMessage : "Google Sign-In failed");
            }
            final String js = "window.dispatchEvent(new CustomEvent('flow:native-google-auth', { detail: "
                + detail.toString() + " }));";
            final WebView wv = this.bridge.getWebView();
            wv.post(() -> wv.evaluateJavascript(js, null));
        } catch (Exception ignored) {
        }
    }

    public static void notifyWebViewNativeSync() {
        MainActivity act = activeInstance.get();
        if (act == null || act.bridge == null || act.bridge.getWebView() == null) {
            return;
        }
        final WebView wv = act.bridge.getWebView();
        wv.post(() -> wv.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent('flow:native-sync'));",
            null
        ));
    }

    public static void dispatchUpdateProgress(String status, int progress, String message) {
        MainActivity act = activeInstance.get();
        if (act == null || act.bridge == null || act.bridge.getWebView() == null) {
            return;
        }
        try {
            JSONObject detail = new JSONObject();
            detail.put("status", status);
            detail.put("progress", progress);
            detail.put("message", message != null ? message : "");
            final String js = "window.dispatchEvent(new CustomEvent('flow:apk-update-progress', { detail: "
                + detail.toString() + " }));";
            final WebView wv = act.bridge.getWebView();
            wv.post(() -> wv.evaluateJavascript(js, null));
        } catch (Exception ignored) {
        }
    }

    private static String buildCleanChromeUserAgent(String rawUa) {
        if (rawUa == null || rawUa.isEmpty()) {
            return "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
        }
        return rawUa
            .replace("; wv)", ")")
            .replace(" wv ", " ")
            .replaceAll("Version/\\\\d+\\\\.\\\\d+\\\\s*", "");
    }

    private static boolean isOAuthPopupHost(String url) {
        if (url == null || url.isEmpty()) return true;
        String lower = url.toLowerCase();
        if ("about:blank".equals(lower)) return true;
        return lower.contains("accounts.google.")
            || lower.contains(".firebaseapp.com")
            || lower.contains("googleapis.com")
            || lower.contains("accounts.youtube.com")
            || lower.contains("gstatic.com")
            || lower.contains("googleusercontent.com")
            || lower.contains("myflowspace.pages.dev");
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeInstance = new WeakReference<>(this);
        captureIntentAction(getIntent());

        // Prevent Android 15 edge-to-edge overlap under status bar, display cutout, or nav bar
        WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
        getWindow().setStatusBarColor(Color.WHITE);
        getWindow().setNavigationBarColor(Color.parseColor("#F5F6FA"));
        WindowInsetsControllerCompat insetsController =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (insetsController != null) {
            insetsController.setAppearanceLightStatusBars(true);
            insetsController.setAppearanceLightNavigationBars(true);
        }
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(Color.WHITE);
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                        | WindowInsetsCompat.Type.displayCutout()
                        | WindowInsetsCompat.Type.ime()
                );
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }

        GoogleSignInOptions gso = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
            .requestIdToken(FIREBASE_WEB_CLIENT_ID)
            .requestEmail()
            .build();
        googleSignInClient = GoogleSignIn.getClient(this, gso);
        googleSignInLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                try {
                    Task<GoogleSignInAccount> task = GoogleSignIn.getSignedInAccountFromIntent(result.getData());
                    GoogleSignInAccount account = task.getResult(ApiException.class);
                    String idToken = account != null ? account.getIdToken() : null;
                    if (idToken != null && !idToken.isEmpty()) {
                        dispatchGoogleAuthResult(idToken, 0, null);
                    } else {
                        dispatchGoogleAuthResult(null, -1, "No Google ID token returned");
                    }
                } catch (ApiException e) {
                    dispatchGoogleAuthResult(null, e.getStatusCode(), e.getMessage());
                } catch (Exception e) {
                    dispatchGoogleAuthResult(null, -1, e.getMessage());
                }
            }
        );

        if (this.bridge != null && this.bridge.getWebView() != null) {
            final WebView webView = this.bridge.getWebView();
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setJavaScriptCanOpenWindowsAutomatically(true);
            settings.setSupportMultipleWindows(true);
            final String cleanUa = buildCleanChromeUserAgent(settings.getUserAgentString());
            settings.setUserAgentString(cleanUa);

            CookieManager cookieManager = CookieManager.getInstance();
            cookieManager.setAcceptCookie(true);
            cookieManager.setAcceptThirdPartyCookies(webView, true);

            webView.addJavascriptInterface(new FlowNativeBridge(this), "FlowNative");

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                final WebChromeClient delegate = webView.getWebChromeClient();
                webView.setWebChromeClient(new WebChromeClient() {
                    @Override
                    public boolean onCreateWindow(
                        WebView view,
                        boolean isDialog,
                        boolean isUserGesture,
                        Message resultMsg
                    ) {
                        if (resultMsg == null || !(resultMsg.obj instanceof WebView.WebViewTransport)) {
                            return false;
                        }

                        final Dialog oauthDialog = new Dialog(
                            MainActivity.this,
                            android.R.style.Theme_DeviceDefault_Light_NoActionBar
                        );
                        oauthDialog.requestWindowFeature(Window.FEATURE_NO_TITLE);

                        LinearLayout root = new LinearLayout(MainActivity.this);
                        root.setOrientation(LinearLayout.VERTICAL);
                        root.setBackgroundColor(Color.WHITE);
                        root.setLayoutParams(new ViewGroup.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT
                        ));

                        LinearLayout header = new LinearLayout(MainActivity.this);
                        header.setOrientation(LinearLayout.HORIZONTAL);
                        header.setGravity(Gravity.CENTER_VERTICAL);
                        header.setBackgroundColor(0xFFF8FAFC);
                        int padH = (int) (16 * getResources().getDisplayMetrics().density);
                        int padV = (int) (12 * getResources().getDisplayMetrics().density);
                        header.setPadding(padH, padV, padH, padV);

                        TextView titleView = new TextView(MainActivity.this);
                        titleView.setText("Google Sign-In · Flow Workspace");
                        titleView.setTextColor(0xFF0F172A);
                        titleView.setTextSize(14f);
                        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
                            0,
                            ViewGroup.LayoutParams.WRAP_CONTENT,
                            1f
                        );
                        header.addView(titleView, titleLp);

                        final WebView popupWebView = new WebView(MainActivity.this);

                        TextView closeBtn = new TextView(MainActivity.this);
                        closeBtn.setText("Close");
                        closeBtn.setTextColor(0xFF435DF9);
                        closeBtn.setTextSize(14f);
                        closeBtn.setPadding(padH / 2, 4, 4, 4);
                        closeBtn.setOnClickListener(v -> {
                            try {
                                oauthDialog.dismiss();
                            } catch (Exception ignored) {
                            }
                        });
                        header.addView(closeBtn);

                        WebSettings popupSettings = popupWebView.getSettings();
                        popupSettings.setJavaScriptEnabled(true);
                        popupSettings.setDomStorageEnabled(true);
                        popupSettings.setDatabaseEnabled(true);
                        popupSettings.setJavaScriptCanOpenWindowsAutomatically(true);
                        popupSettings.setSupportMultipleWindows(true);
                        popupSettings.setUserAgentString(cleanUa);

                        CookieManager cm = CookieManager.getInstance();
                        cm.setAcceptCookie(true);
                        cm.setAcceptThirdPartyCookies(popupWebView, true);

                        popupWebView.setWebViewClient(new WebViewClient() {
                            @Override
                            public boolean shouldOverrideUrlLoading(WebView wv, WebResourceRequest req) {
                                String targetUrl = req != null && req.getUrl() != null
                                    ? req.getUrl().toString()
                                    : "";
                                if (!isOAuthPopupHost(targetUrl)) {
                                    try {
                                        Intent browserIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(targetUrl));
                                        startActivity(browserIntent);
                                    } catch (Exception ignored) {
                                    }
                                    try {
                                        oauthDialog.dismiss();
                                    } catch (Exception ignored) {
                                    }
                                    return true;
                                }
                                return false;
                            }
                        });

                        popupWebView.setWebChromeClient(new WebChromeClient() {
                            @Override
                            public void onCloseWindow(WebView window) {
                                try {
                                    CookieManager.getInstance().flush();
                                    oauthDialog.dismiss();
                                } catch (Exception ignored) {
                                }
                            }
                        });

                        root.addView(header);
                        root.addView(popupWebView, new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            0,
                            1f
                        ));

                        oauthDialog.setContentView(root);
                        oauthDialog.setOnDismissListener(d -> {
                            try {
                                CookieManager.getInstance().flush();
                                popupWebView.stopLoading();
                                popupWebView.destroy();
                            } catch (Exception ignored) {
                            }
                        });

                        if (!isFinishing()) {
                            oauthDialog.show();
                        }

                        WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                        transport.setWebView(popupWebView);
                        resultMsg.sendToTarget();
                        return true;
                    }

                    @Override
                    public void onCloseWindow(WebView window) {
                        if (delegate != null) delegate.onCloseWindow(window);
                    }

                    @Override
                    public boolean onShowFileChooser(
                        WebView wv,
                        ValueCallback<Uri[]> filePathCallback,
                        FileChooserParams fileChooserParams
                    ) {
                        return delegate != null && delegate.onShowFileChooser(wv, filePathCallback, fileChooserParams);
                    }

                    @Override
                    public void onPermissionRequest(PermissionRequest request) {
                        if (delegate != null) {
                            delegate.onPermissionRequest(request);
                        } else {
                            super.onPermissionRequest(request);
                        }
                    }

                    @Override
                    public void onPermissionRequestCanceled(PermissionRequest request) {
                        if (delegate != null) delegate.onPermissionRequestCanceled(request);
                    }

                    @Override
                    public boolean onConsoleMessage(ConsoleMessage consoleMessage) {
                        return delegate != null
                            ? delegate.onConsoleMessage(consoleMessage)
                            : super.onConsoleMessage(consoleMessage);
                    }

                    @Override
                    public void onProgressChanged(WebView view, int newProgress) {
                        if (delegate != null) delegate.onProgressChanged(view, newProgress);
                    }

                    @Override
                    public void onGeolocationPermissionsShowPrompt(
                        String origin,
                        GeolocationPermissions.Callback callback
                    ) {
                        if (delegate != null) delegate.onGeolocationPermissionsShowPrompt(origin, callback);
                    }

                    @Override
                    public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                        return delegate != null
                            ? delegate.onJsAlert(view, url, message, result)
                            : super.onJsAlert(view, url, message, result);
                    }

                    @Override
                    public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                        return delegate != null
                            ? delegate.onJsConfirm(view, url, message, result)
                            : super.onJsConfirm(view, url, message, result);
                    }

                    @Override
                    public boolean onJsPrompt(
                        WebView view,
                        String url,
                        String message,
                        String defaultValue,
                        JsPromptResult result
                    ) {
                        return delegate != null
                            ? delegate.onJsPrompt(view, url, message, defaultValue, result)
                            : super.onJsPrompt(view, url, message, defaultValue, result);
                    }

                    @Override
                    public void onShowCustomView(View view, CustomViewCallback callback) {
                        if (delegate != null) delegate.onShowCustomView(view, callback);
                    }

                    @Override
                    public void onHideCustomView() {
                        if (delegate != null) delegate.onHideCustomView();
                    }
                });
            }
        }

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (bridge != null && bridge.getWebView() != null && bridge.getWebView().canGoBack()) {
                    bridge.getWebView().goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                }
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureIntentAction(intent);
        notifyWebViewNativeSync();
    }

    @Override
    public void onPause() {
        super.onPause();
        try {
            CookieManager.getInstance().flush();
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        if (activeInstance.get() == this) {
            activeInstance.clear();
        }
    }

    private void captureIntentAction(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (action == null) return;

        try {
            if (ACTION_NEW_SCHEDULE.equals(action)) {
                JSONObject obj = new JSONObject();
                obj.put("action", "new_schedule");
                FlowNativeStore.saveLaunchAction(this, obj.toString());
            } else if (ACTION_OPEN_TODAY.equals(action)) {
                JSONObject obj = new JSONObject();
                obj.put("action", "open_today");
                FlowNativeStore.saveLaunchAction(this, obj.toString());
            } else if (ACTION_OPEN_TASK.equals(action)) {
                String taskId = intent.getStringExtra(FlowDailyTaskWidgetProvider.EXTRA_TASK_ID);
                String taskDate = intent.getStringExtra(FlowDailyTaskWidgetProvider.EXTRA_TASK_DATE);
                if (taskId != null && !taskId.isEmpty()) {
                    JSONObject obj = new JSONObject();
                    obj.put("action", "open_task");
                    obj.put("taskId", taskId);
                    if (taskDate != null) obj.put("taskDate", taskDate);
                    FlowNativeStore.saveLaunchAction(this, obj.toString());
                }
            } else if (ACTION_OPEN_CHAT.equals(action)) {
                String chatId = intent.getStringExtra(FlowReplyReceiver.EXTRA_CHAT_ID);
                if (chatId != null && !chatId.isEmpty()) {
                    JSONObject obj = new JSONObject();
                    obj.put("action", "open_chat");
                    obj.put("chatId", chatId);
                    FlowNativeStore.saveLaunchAction(this, obj.toString());
                }
            }
        } catch (Exception ignored) {
        }
    }
}
`
);

// 6. Harden AndroidManifest.xml & register Notification Reply Receiver, Home Screen Widget, and App Shortcuts
const manifestPath = path.join(appMainDir, 'AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');

  const requiredPermissions = [
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
    '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
    '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
    '<uses-permission android:name="android.permission.VIBRATE" />',
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
    '<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />',
    '<uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />',
    '<uses-permission android:name="android.permission.WAKE_LOCK" />',
    '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />',
  ];

  for (const perm of requiredPermissions) {
    const nameMatch = perm.match(/android:name="([^"]+)"/);
    if (nameMatch && !manifest.includes(nameMatch[1])) {
      manifest = manifest.replace('</manifest>', `    ${perm}\n</manifest>`);
    }
  }

  if (!manifest.includes('android.hardware.microphone')) {
    manifest = manifest.replace(
      '</manifest>',
      `    <uses-feature android:name="android.hardware.microphone" android:required="false" />\n</manifest>`
    );
  }

  manifest = manifest
    .replace(/android:allowBackup="true"/g, 'android:allowBackup="false"')
    .replace(/android:usesCleartextTraffic="true"/g, 'android:usesCleartextTraffic="false"');

  if (!manifest.includes('android:allowBackup=')) {
    manifest = manifest.replace('<application', '<application\n        android:allowBackup="false"');
  }
  if (!manifest.includes('android:usesCleartextTraffic=')) {
    manifest = manifest.replace(
      '<application',
      '<application\n        android:usesCleartextTraffic="false"'
    );
  }

  // Attach Android launcher static shortcuts (+ Add Schedule, Daily Tasks) to MainActivity
  if (!manifest.includes('android.app.shortcuts')) {
    manifest = manifest.replace(
      '</activity>',
      `            <meta-data android:name="android.app.shortcuts" android:resource="@xml/shortcuts" />\n        </activity>`
    );
  }

  // Register Direct Reply Receiver, Daily Tasks Widget, & FCM Default Notification Metadata
  const nativeComponentsXml = `
        <meta-data
            android:name="com.google.firebase.messaging.default_notification_icon"
            android:resource="@drawable/ic_stat_flow" />
        <meta-data
            android:name="com.google.firebase.messaging.default_notification_color"
            android:resource="@color/ic_launcher_background" />
        <meta-data
            android:name="com.google.firebase.messaging.default_notification_channel_id"
            android:value="flow_workspace_alerts" />

        <receiver
            android:name=".FlowReplyReceiver"
            android:exported="false">
            <intent-filter>
                <action android:name="com.eightstudio.flowworkspace.ACTION_DIRECT_REPLY" />
            </intent-filter>
        </receiver>

        <receiver
            android:name=".FlowDailyTaskWidgetProvider"
            android:label="Daily Tasks"
            android:exported="true">
            <intent-filter>
                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
                <action android:name="com.eightstudio.flowworkspace.ACTION_WIDGET_ITEM_CLICK" />
            </intent-filter>
            <meta-data
                android:name="android.appwidget.provider"
                android:resource="@xml/daily_tasks_widget_info" />
        </receiver>

        <service
            android:name=".FlowDailyTaskWidgetService"
            android:permission="android.permission.BIND_REMOTEVIEWS"
            android:exported="false" />
    </application>`;

  if (!manifest.includes('FlowDailyTaskWidgetProvider')) {
    manifest = manifest.replace('</application>', nativeComponentsXml);
  }

  fs.writeFileSync(manifestPath, manifest);
}

// 7. Add Google Play Services Auth dependency & optional google-services.json for FCM Push
const appBuildGradlePath = path.join(androidDir, 'app', 'build.gradle');
if (fs.existsSync(appBuildGradlePath)) {
  let gradle = fs.readFileSync(appBuildGradlePath, 'utf8');
  if (!gradle.includes('play-services-auth')) {
    gradle = gradle.replace(
      /dependencies\s*\{/,
      `dependencies {\n    implementation 'com.google.android.gms:play-services-auth:21.2.0'`
    );
  }

  const googleServicesSrc = path.join(rootDir, 'google-services.json');
  const googleServicesDst = path.join(androidDir, 'app', 'google-services.json');
  if (fs.existsSync(googleServicesSrc)) {
    fs.copyFileSync(googleServicesSrc, googleServicesDst);
    if (!gradle.includes('com.google.gms.google-services')) {
      gradle = gradle.replace(
        /apply plugin:\s*'com\.android\.application'/,
        `apply plugin: 'com.android.application'\napply plugin: 'com.google.gms.google-services'`
      );
    }
    const rootGradlePath = path.join(androidDir, 'build.gradle');
    if (fs.existsSync(rootGradlePath)) {
      let rootGradle = fs.readFileSync(rootGradlePath, 'utf8');
      if (!rootGradle.includes('com.google.gms:google-services')) {
        rootGradle = rootGradle.replace(
          /dependencies\s*\{/,
          `dependencies {\n        classpath 'com.google.gms:google-services:4.4.2'`
        );
        fs.writeFileSync(rootGradlePath, rootGradle);
      }
    }
    console.log('Bundled google-services.json into Android APK for background FCM Push.');
  }

  fs.writeFileSync(appBuildGradlePath, gradle);
}

console.log(
  'Android APK configured: brand icons, OAuth WebView, inline notification reply, and Daily Tasks Home Screen Widget applied.'
);
