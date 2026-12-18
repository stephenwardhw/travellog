import crypto from 'crypto';
import { and, asc, eq, ne } from 'drizzle-orm';
import { db } from './index.ts';
import { users } from './schema.ts';

export interface SafeUserRow {
  id: number;
  uid: string;
  email: string;
  name: string;
  role: string;
  createdAt: Date;
}

export async function hasConfiguredAdmin(): Promise<boolean> {
  try {
    const admins = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'admin'), ne(users.passwordHash, '')))
      .limit(1);
    return admins.length > 0;
  } catch (error) {
    console.error('Database admin check failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findUserByEmail(email: string) {
  try {
    const normalized = email.trim().toLowerCase();
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.email, normalized))
      .limit(1);
    return rows[0] || null;
  } catch (error) {
    console.error('Database user lookup failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findUserById(id: number): Promise<SafeUserRow | null> {
  try {
    const rows = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        name: users.name,
        role: users.role,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return rows[0] || null;
  } catch (error) {
    console.error('Database user lookup by id failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listUsers(): Promise<SafeUserRow[]> {
  try {
    return await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        name: users.name,
        role: users.role,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(asc(users.createdAt));
  } catch (error) {
    console.error('Database list users failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function countLocalAdmins(): Promise<number> {
  try {
    const rows = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'admin'), ne(users.passwordHash, '')));
    return rows.length;
  } catch (error) {
    console.error('Database count admins failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createLocalUser(input: {
  email: string;
  name: string;
  passwordHash: string;
  role: 'admin' | 'user';
}): Promise<SafeUserRow> {
  try {
    const normalizedEmail = input.email.trim().toLowerCase();
    const uid = `local-${crypto.randomUUID()}`;

    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        name: input.name.trim(),
        passwordHash: input.passwordHash,
        role: input.role,
      })
      .returning({
        id: users.id,
        uid: users.uid,
        email: users.email,
        name: users.name,
        role: users.role,
        createdAt: users.createdAt,
      });

    return created;
  } catch (error) {
    console.error('Database create user failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateLocalUser(
  id: number,
  updates: {
    name?: string;
    role?: 'admin' | 'user';
    passwordHash?: string;
  }
): Promise<SafeUserRow | null> {
  try {
    const setValues: Partial<typeof users.$inferInsert> = {};
    if (updates.name !== undefined) setValues.name = updates.name.trim();
    if (updates.role !== undefined) setValues.role = updates.role;
    if (updates.passwordHash !== undefined) setValues.passwordHash = updates.passwordHash;

    const [updated] = await db
      .update(users)
      .set(setValues)
      .where(eq(users.id, id))
      .returning({
        id: users.id,
        uid: users.uid,
        email: users.email,
        name: users.name,
        role: users.role,
        createdAt: users.createdAt,
      });

    return updated || null;
  } catch (error) {
    console.error('Database update user failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteLocalUser(id: number): Promise<SafeUserRow | null> {
  try {
    const [deleted] = await db
      .delete(users)
      .where(eq(users.id, id))
      .returning({
        id: users.id,
        uid: users.uid,
        email: users.email,
        name: users.name,
        role: users.role,
        createdAt: users.createdAt,
      });
    return deleted || null;
  } catch (error) {
    console.error('Database delete user failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export interface UserIcalSettingsRow {
  userId: number;
  name: string;
  icalToken: string;
  includeArchived: boolean;
  selectedTripIds: string[] | null;
}

function generateSecureIcalToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

function parseSelectedTripIds(raw: string | null | undefined): string[] | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) return null;
    const seen = new Set<string>();
    const clean: string[] = [];
    for (const item of parsed) {
      if (typeof item === 'string') {
        const id = item.trim();
        if (id && !seen.has(id)) {
          seen.add(id);
          clean.push(id);
        }
      }
    }
    return clean;
  } catch {
    return null;
  }
}

export async function getUserIcalSettings(userId: number): Promise<UserIcalSettingsRow | null> {
  try {
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        icalToken: users.icalToken,
        icalIncludeArchived: users.icalIncludeArchived,
        icalTripIds: users.icalTripIds,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    let token = row.icalToken?.trim() || '';
    if (!token) {
      token = generateSecureIcalToken();
      await db.update(users).set({ icalToken: token }).where(eq(users.id, userId));
    }

    return {
      userId: row.id,
      name: row.name,
      icalToken: token,
      includeArchived: Boolean(row.icalIncludeArchived),
      selectedTripIds: parseSelectedTripIds(row.icalTripIds),
    };
  } catch (error) {
    console.error('Database get user iCal settings failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateUserIcalPreferences(
  userId: number,
  updates: {
    includeArchived?: boolean;
    selectedTripIds?: string[] | null;
  }
): Promise<UserIcalSettingsRow | null> {
  try {
    const current = await getUserIcalSettings(userId);
    if (!current) return null;

    const nextIncludeArchived =
      updates.includeArchived !== undefined
        ? Boolean(updates.includeArchived)
        : current.includeArchived;
    const nextSelectedTripIds =
      updates.selectedTripIds !== undefined
        ? updates.selectedTripIds
        : current.selectedTripIds;

    await db
      .update(users)
      .set({
        icalIncludeArchived: nextIncludeArchived,
        icalTripIds:
          nextSelectedTripIds === null ? null : JSON.stringify(nextSelectedTripIds),
      })
      .where(eq(users.id, userId));

    return {
      ...current,
      includeArchived: nextIncludeArchived,
      selectedTripIds: nextSelectedTripIds,
    };
  } catch (error) {
    console.error('Database update iCal preferences failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateUserIcalIncludeArchived(
  userId: number,
  includeArchived: boolean
): Promise<UserIcalSettingsRow | null> {
  return updateUserIcalPreferences(userId, {
    includeArchived: Boolean(includeArchived),
    selectedTripIds: null,
  });
}

export async function regenerateUserIcalToken(userId: number): Promise<UserIcalSettingsRow | null> {
  try {
    const current = await getUserIcalSettings(userId);
    if (!current) return null;

    const nextToken = generateSecureIcalToken();
    await db.update(users).set({ icalToken: nextToken }).where(eq(users.id, userId));

    return {
      ...current,
      icalToken: nextToken,
    };
  } catch (error) {
    console.error('Database regenerate iCal token failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findUserByIcalToken(token: string): Promise<UserIcalSettingsRow | null> {
  try {
    const trimmed = (token || '').trim();
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(trimmed)) {
      return null;
    }

    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        icalToken: users.icalToken,
        icalIncludeArchived: users.icalIncludeArchived,
        icalTripIds: users.icalTripIds,
      })
      .from(users)
      .where(eq(users.icalToken, trimmed))
      .limit(1);

    const row = rows[0];
    if (!row || !row.icalToken) return null;

    return {
      userId: row.id,
      name: row.name,
      icalToken: row.icalToken,
      includeArchived: Boolean(row.icalIncludeArchived),
      selectedTripIds: parseSelectedTripIds(row.icalTripIds),
    };
  } catch (error) {
    console.error('Database find user by iCal token failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

