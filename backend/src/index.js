// Cloudflare Worker entry for the class session API.
// Bindings (wrangler.toml): DB (D1), ALLOWED_ORIGINS (comma-separated origins, or *), OPENAI_MODEL (optional).
// Secret TEACHER_CODES (optional, comma-separated): the teacher role and new class sessions then need one of them.
// Secret (wrangler secret put OPENAI_API_KEY --env <staging|production>): switches the teacher assistant on.
import { handle, purgeExpired } from './handlers.js';
import { D1Store } from './store.js';

export default {
  fetch(request, env) {
    return handle(request, {
      store: new D1Store(env.DB),
      allowedOrigins: env.ALLOWED_ORIGINS,
      teacherCodes: env.TEACHER_CODES,
      build: env.BUILD, // the commit, set by the deploy (`--var BUILD:<sha>`); the smoke test waits for it
      agent: { apiKey: env.OPENAI_API_KEY, model: env.OPENAI_MODEL }
    });
  },

  // Daily cron: delete lessons of expired sessions, and sessions and reports older than 180 days.
  async scheduled(_event, env) {
    await purgeExpired(new D1Store(env.DB));
  }
};
