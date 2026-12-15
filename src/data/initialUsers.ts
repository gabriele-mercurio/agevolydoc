import { AppUser } from '../types';

/**
 * Generates a secure random temporary password (e.g. "Fa#7kM9p!")
 */
export function generateSecurePassword(length: number = 10): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz';
  const numbers = '23456789';
  const specials = '!#%*&@?';
  
  let pwd = '';
  // Ensure at least 1 uppercase, 1 lowercase, 1 number, 1 special
  pwd += 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)];
  pwd += 'abcdefghijkmnpqrstuvwxyz'[Math.floor(Math.random() * 24)];
  pwd += numbers[Math.floor(Math.random() * numbers.length)];
  pwd += specials[Math.floor(Math.random() * specials.length)];
  
  const allChars = letters + numbers + specials;
  for (let i = pwd.length; i < length; i++) {
    pwd += allChars[Math.floor(Math.random() * allChars.length)];
  }
  
  // Shuffle characters
  return pwd.split('').sort(() => 0.5 - Math.random()).join('');
}

export const INITIAL_USERS: AppUser[] = [
  {
    id: 'user_admin_gabriele',
    email: 'c.gabriele@gmail.com',
    name: 'Gabriele Chiocchetti',
    role: 'admin',
    password: 'Admin2025!',
    initialPassword: 'Agev!UNb@k!Y9Qq',
    mustChangePassword: false,
    createdAt: '2025-01-01T08:00:00.000Z',
    lastLoginAt: '2025-02-20T10:30:00.000Z',
  }
];
