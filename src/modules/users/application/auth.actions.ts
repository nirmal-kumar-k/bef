'use server'

import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import bcrypt from 'bcryptjs'
import { eq } from 'drizzle-orm'
import { db } from '@/infrastructure/database/client'
import { users } from '@/infrastructure/database/schema'
import { issueSession } from '@/shared/lib/auth'
import { lockedForMinutes, recordFailure, recordSuccess } from './login-throttle'

// nginx sets X-Real-IP to the connecting address, overwriting anything the
// client sent, and port 3000 is firewalled so requests can only arrive through
// nginx. Without it (local dev) every request counts as one address.
async function clientIp() {
  return (await headers()).get('x-real-ip') || 'local'
}

export async function loginUser(formData: FormData) {
  const username = formData.get('username') as string
  const password = formData.get('password') as string

  if (!username || !password) {
    return { error: 'Username and password are required' }
  }

  // There is deliberately no default account: an empty users table used to
  // create admin/admin123 and sign it straight in, which on a public IP is a
  // takeover. The first admin is created with scripts/create-admin.mjs.
  const ip = await clientIp()
  const minutes = lockedForMinutes(username, ip)
  if (minutes > 0) {
    return { error: `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.` }
  }

  try {
    const [user] = await db.select().from(users).where(eq(users.username, username))

    if (!user) {
      recordFailure(username, ip)
      return { error: 'Invalid credentials' }
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash)
    if (!isPasswordValid) {
      recordFailure(username, ip)
      return { error: 'Invalid credentials' }
    }

    // Right password, disabled account: say so, instead of "Invalid
    // credentials" (2026-12-10: staff kept retrying a disabled admin account
    // and locked themselves out). Only revealed to someone who already has
    // the password, and not counted as a failed attempt.
    if (!user.isActive) {
      return { error: 'This account is disabled - ask an admin to re-enable it.' }
    }

    recordSuccess(username, ip)
    await issueSession(user)
    return { success: true }
  } catch (error) {
    console.error('Login error:', error)
    return { error: 'An unexpected error occurred' }
  }
}

export async function logoutUser() {
  const cookieStore = await cookies()
  cookieStore.delete('auth_token')
  redirect('/login')
}
