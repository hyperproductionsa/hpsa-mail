# Firebase Cloud Messaging setup

The Android client keeps using HPSA Mail bearer-token authentication. Firebase is used only to deliver push alerts. The Worker sends FCM HTTP v1 data messages after an inbound message is committed to D1; Android displays the alert and opens that message's thread. If Firebase is not configured, Android continues to use its existing periodic sync notification fallback.

## Firebase project

1. Create or choose a Firebase project in the Firebase console.
2. Add an Android app with package name `za.co.hyperproduction.hpsamail`.
3. Download that app's `google-services.json`. Do not commit it.
4. Enable Firebase Cloud Messaging for the project.
5. Create or choose a service account with permission to send Firebase Cloud Messaging messages (the Firebase Cloud Messaging API Admin role is sufficient). Keep its private key private.

The Android Gradle build applies Google's Services plugin only when `android/app/google-services.json` exists. To build with local Firebase configuration, put the downloaded file at that path. For the GitHub Actions release build, add a repository Actions secret named `GOOGLE_SERVICES_JSON_BASE64` containing the base64 encoding of the entire JSON file. The workflow writes it into the build workspace and does not upload it as an artifact. Without the secret, the workflow still builds and push delivery stays disabled in that APK.

## Cloudflare Worker

Set the project ID as a Worker variable and the service-account values as secrets from `backend/worker`:

```sh
npx wrangler secret put FIREBASE_CLIENT_EMAIL
npx wrangler secret put FIREBASE_PRIVATE_KEY
npx wrangler secret put FIREBASE_PROJECT_ID
```

Wrangler prompts for each value. Paste the service-account `client_email`, the complete PEM `private_key`, and the Firebase project ID respectively. `FIREBASE_PROJECT_ID` may instead be set as a non-secret Worker variable in the Cloudflare dashboard. Deploy the Worker after setting these values.

The Worker obtains short-lived OAuth 2.0 access tokens and calls the FCM HTTP v1 API. It does not use a long-lived server key. The existing D1 `device_tokens` table is used; `POST /api/device-tokens` registers an authenticated Android installation and `DELETE /api/device-tokens` removes it at sign-out. FCM `UNREGISTERED` responses remove stale tokens automatically.

## Delivery behavior

- Pushes are sent only for inbound mail committed to D1 and filed outside Spam.
- Payloads contain the thread and mailbox IDs plus the subject and snippet for the notification. The body itself is never included.
- Android 13 and newer still require notification permission.
- After successful token registration, periodic sync continues to refresh mail data but no longer duplicates FCM alerts with local poll alerts. If Firebase config or registration is unavailable, polling notifications remain enabled.
- FCM delivery requires a device with Google Play services and network access. Other devices retain sync fallback behavior.
