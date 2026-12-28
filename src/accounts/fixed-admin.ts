import type { AccountUser } from './server';

export function isFixedAdmin(user: AccountUser | null) {
  return user?.role === 'admin' && user.username.toLowerCase() === 'admin';
}
