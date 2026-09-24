import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import type { GoogleConfig } from '../config.js';
import type { GoogleProfile } from '../store/store.js';

// Estratégia real do Google. O callback volta pela origem pública (Vercel), que repassa /auth ao back-end.
export function createGoogleStrategy(google: GoogleConfig, publicBaseUrl: string) {
  return new GoogleStrategy(
    { clientID: google.clientId, clientSecret: google.clientSecret, callbackURL: `${publicBaseUrl}/auth/google/callback` },
    (_accessToken, _refreshToken, profile, done) => {
      const email = profile.emails?.[0]?.value;
      if (!email) return done(null, false);
      const googleProfile: GoogleProfile = {
        sub: profile.id,
        email,
        name: profile.displayName || null,
        avatarUrl: profile.photos?.[0]?.value ?? null,
      };
      done(null, googleProfile);
    },
  );
}
