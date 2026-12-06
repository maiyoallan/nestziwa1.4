import { createHash } from 'node:crypto';
import rateLimit from 'express-rate-limit';

const genericAccountLinkMessage = 'Too many account-link requests. Please try again later.';

export const passwordResetAccountLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 3,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: req => `password-reset:${createHash('sha256').update(String(req.body?.email || '').trim().toLowerCase()).digest('hex')}`,
  handler: (_req, res) => res.status(429).json({ message: 'If the account exists, password reset instructions have been prepared.' })
});

export const adminAccountLinkIpLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ message: genericAccountLinkMessage })
});

export const activationTargetLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 3,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: req => `activation:${req.params.id}`,
  handler: (_req, res) => res.status(429).json({ message: genericAccountLinkMessage })
});

export const passwordResetTargetLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 3,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: req => `password-reset:${req.params.id}`,
  handler: (_req, res) => res.status(429).json({ message: genericAccountLinkMessage })
});

export const mfaResetTargetLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 3,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: req => `mfa-reset:${req.params.id}`,
  handler: (_req, res) => res.status(429).json({ message: 'Too many MFA recovery requests. Try again later.' })
});
