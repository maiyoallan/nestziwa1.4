import { createHash, randomBytes } from 'node:crypto';
import nodemailer from 'nodemailer';

export const ACCOUNT_TOKEN_PURPOSE = Object.freeze({
  ACTIVATION: 'ACTIVATION',
  PASSWORD_RESET: 'PASSWORD_RESET'
});

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MAX_ACCOUNT_LINK_LIFETIME_MS = 24 * 60 * 60 * 1000;

function invalidInput(code) {
  return Object.assign(new TypeError('Invalid account-link input.'), { code });
}

export function createAccountToken(expiresInMs) {
  if (!Number.isSafeInteger(expiresInMs) || expiresInMs <= 0 || expiresInMs > MAX_ACCOUNT_LINK_LIFETIME_MS) {
    throw invalidInput('INVALID_ACCOUNT_TOKEN_LIFETIME');
  }
  const token = randomBytes(32).toString('base64url');
  return {
    token,
    tokenHash: hashAccountToken(token),
    expiresAt: new Date(Date.now() + expiresInMs)
  };
}

export function hashAccountToken(token) {
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) throw invalidInput('INVALID_ACCOUNT_TOKEN');
  return createHash('sha256').update(token).digest('hex');
}

function clientOrigin() {
  const configured = String(process.env.CLIENT_ORIGIN || '').split(',').map(value => value.trim()).filter(Boolean);
  for (const value of configured) {
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' || (process.env.NODE_ENV !== 'production' && ['localhost','127.0.0.1'].includes(url.hostname))) {
        return url.origin;
      }
    } catch {}
  }
  throw Object.assign(new Error('The account-link origin is not configured.'), { code: 'CLIENT_ORIGIN_MISSING' });
}

export function accountEmailConfigured() {
  if (!process.env.SMTP_URL || !process.env.MAIL_FROM) return false;
  try {
    clientOrigin();
    return true;
  } catch {
    return false;
  }
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
}

export async function sendAccountLink({ to, name, token, purpose, expiresAt }) {
  if (![ACCOUNT_TOKEN_PURPOSE.ACTIVATION, ACCOUNT_TOKEN_PURPOSE.PASSWORD_RESET].includes(purpose)) {
    throw invalidInput('UNSUPPORTED_ACCOUNT_TOKEN_PURPOSE');
  }
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) throw invalidInput('INVALID_ACCOUNT_TOKEN');
  const recipient = typeof to === 'string' ? to.trim() : '';
  if (!recipient || recipient.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    throw invalidInput('INVALID_ACCOUNT_RECIPIENT');
  }
  if (typeof name !== 'string' || !name.trim() || name.length > 120 || /[\u0000-\u001f\u007f]/.test(name)) {
    throw invalidInput('INVALID_ACCOUNT_RECIPIENT_NAME');
  }
  const expiryTime = expiresAt instanceof Date ? expiresAt.getTime() : Number.NaN;
  const now = Date.now();
  if (!Number.isFinite(expiryTime) || expiryTime <= now || expiryTime > now + MAX_ACCOUNT_LINK_LIFETIME_MS) {
    throw invalidInput('INVALID_ACCOUNT_TOKEN_EXPIRY');
  }
  if (!process.env.SMTP_URL || !process.env.MAIL_FROM) {
    throw Object.assign(new Error('The account email service is not configured.'), { code: 'SMTP_NOT_CONFIGURED' });
  }
  const origin = clientOrigin();
  const activation = purpose === ACCOUNT_TOKEN_PURPOSE.ACTIVATION;
  const action = activation ? 'activate your account' : 'reset your password';
  const url = new URL('/', origin);
  url.searchParams.set(activation ? 'activate' : 'reset', token);
  const expiryMinutes = Math.max(1, Math.ceil((expiryTime - Date.now()) / 60000));
  let transporter;
  try {
    transporter = nodemailer.createTransport(process.env.SMTP_URL);
    await transporter.verify();
    const result = await transporter.sendMail({
      from: process.env.MAIL_FROM,
      to: recipient,
      subject: activation ? 'Activate your Nest Ziwa account' : 'Reset your Nest Ziwa password',
      text: `Hello ${name},\n\nUse this secure link to ${action}:\n${url.toString()}\n\nThe link expires in ${expiryMinutes} minutes and can be used once. If you did not request this, ignore this email.`,
      html: `<p>Hello ${escapeHtml(name)},</p><p>Use this secure link to ${escapeHtml(action)}:</p><p><a href="${escapeHtml(url.toString())}">${escapeHtml(action)}</a></p><p>The link expires in ${expiryMinutes} minutes and can be used once. If you did not request this, ignore this email.</p>`
    });
    if (!result.accepted?.some(address => String(address).toLowerCase() === recipient.toLowerCase()) || result.rejected?.length) {
      throw Object.assign(new Error('The email provider did not accept the recipient.'), { code: 'SMTP_RECIPIENT_REJECTED' });
    }
    return { accepted: true };
  } catch (error) {
    const code = /^[A-Z0-9_]{1,40}$/i.test(String(error?.code || '')) ? String(error.code) : 'SMTP_DELIVERY_FAILED';
    throw Object.assign(new Error('The account email could not be accepted by the configured mail service.'), { code });
  } finally {
    transporter?.close();
  }
}
