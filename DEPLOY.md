# Deploy QueueLess

1. Push these files to your GitHub repository (do not commit real .env files).
2. In MongoDB Atlas create a database user, allow Render outbound IPs, and copy the connection URI with database name queueless.
3. In Render create a Web Service from the repository: root directory server, build npm ci, start npm start, health check /api/health, Node 22.16.0 or compatible newer version. Set NODE_ENV=production, MONGO_URI, JWT_SECRET (generate with node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"), FRONTEND_URL, CLIENT_URL and CORS_ORIGINS to the exact Vercel origin. Configure SMTP for email/OTP; Render free blocks ports 25, 465, 587, so use a supported alternate SMTP port such as 2525 or a paid service. Never put secrets in VITE variables.
4. Open https://YOUR-BACKEND.onrender.com/api/health and verify database Connected.
5. In Vercel use Vite preset, root repository, npm run build, dist output, Node 22.x. Set VITE_API_URL=https://YOUR-BACKEND.onrender.com/api and optionally VITE_SOCKET_URL=https://YOUR-BACKEND.onrender.com. Redeploy production. Replace placeholders with actual service URLs.
6. Test registration, OTP if enabled, login, and queue updates. In browser Network inspect POST /api/auth/login and /api/auth/register on the Render host, not Vercel.

Validation: JavaScript syntax checks passed; dependency install/build and live deployment were not verified in the editing environment.
