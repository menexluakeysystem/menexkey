MENEX KEY - Cloudflare Workers migration package

IMPORTANT:
- Lua endpoint is https://benomproje.workers.dev/connect
- Panel endpoint is same-origin /api
- Static UI is served from ./public
- Firebase authentication preserves the PHP version's Google service-account OAuth flow.
  Store the complete service-account JSON in the encrypted Worker secret FIREBASE_SERVICE_ACCOUNT_JSON.
- Existing PHP password_hash hashes (bcrypt) are compatible with bcryptjs.
- Existing sessions are not portable; log in again after deployment.
- The existing Firebase root remains /menex.

Cloudflare secrets (Workers > Settings > Variables and Secrets > Add > Secret):
FIREBASE_DATABASE_URL = https://plane-gr-default-rtdb.firebaseio.com
FIREBASE_SERVICE_ACCOUNT_JSON = [complete Firebase service-account JSON]
SESSION_SECRET = [random long secret, at least 32 chars]
MENEX_OWNER_USERNAME = owner
MENEX_OWNER_PASSWORD = [new strong owner password]
Optional:
MENEX_AI_ENDPOINT = https://integrate.api.nvidia.com/v1/chat/completions
MENEX_AI_KEY = [NVIDIA API key]
MENEX_AI_MODEL = nvidia/nemotron-3-super-120b-a12b

Deploy:
1) Install Node.js on a computer.
2) In this folder run: npm install
3) Run: npx wrangler login
4) Run: npx wrangler deploy
5) In Cloudflare Worker Settings add all secrets above, then redeploy.
   (Or add them before deploy from dashboard.)
6) Open https://benomproje.workers.dev/
7) Lua should POST to https://benomproje.workers.dev/connect
   with JSON or form fields: action=check_license, user_key=..., hwid=...

Lua response:
{"status":"success"}
or {"status":"error","message":"INVALID|BANNED|FROZEN|EXPIRED|INACTIVE|DEVICE_LIMIT_REACHED|KILLED"}

NOTE / TEST STATUS:
This is a migration build, not live-tested against your Firebase project or game loader.
The /connect endpoint and core panel actions are implemented. Confirm Firebase Database Secret access and run test keys before production.
