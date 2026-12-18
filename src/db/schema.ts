import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  name: text('name').notNull().default(''),
  passwordHash: text('password_hash').notNull().default(''),
  role: text('role').notNull().default('user'),
  icalToken: text('ical_token'),
  icalIncludeArchived: boolean('ical_include_archived').notNull().default(false),
  icalTripIds: text('ical_trip_ids'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const trips = pgTable('trips', {
  id: serial('id').primaryKey(),
  clientId: text('client_id').notNull().unique(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  destination: text('destination').notNull().default(''),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  description: text('description').notNull().default(''),
  startLocationName: text('start_location_name').notNull().default(''),
  startLatitude: doublePrecision('start_latitude'),
  startLongitude: doublePrecision('start_longitude'),
  endLocationName: text('end_location_name').notNull().default(''),
  endLatitude: doublePrecision('end_latitude'),
  endLongitude: doublePrecision('end_longitude'),
  targetBudget: doublePrecision('target_budget'),
  budgetCurrency: text('budget_currency').notNull().default('USD'),
  archivedAt: timestamp('archived_at'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  deletedAt: timestamp('deleted_at'),
});

export const events = pgTable('events', {
  id: serial('id').primaryKey(),
  clientId: text('client_id').notNull().unique(),
  tripClientId: text('trip_client_id').notNull(),
  tripId: integer('trip_id')
    .references(() => trips.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  eventDate: text('event_date').notNull(),
  eventTime: text('event_time').notNull().default(''),
  durationMinutes: integer('duration_minutes'),
  location: text('location').notNull(),
  address: text('address').notNull().default(''),
  latitude: doublePrecision('latitude'),
  longitude: doublePrecision('longitude'),
  details: text('details').notNull().default(''),
  journalEntry: text('journal_entry').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  deletedAt: timestamp('deleted_at'),
});

export const photos = pgTable('photos', {
  id: serial('id').primaryKey(),
  clientId: text('client_id').notNull().unique(),
  eventClientId: text('event_client_id').notNull().default(''),
  eventId: integer('event_id').references(() => events.id, { onDelete: 'cascade' }),
  bookingClientId: text('booking_client_id').notNull().default(''),
  bookingId: integer('booking_id').references(() => bookings.id, { onDelete: 'cascade' }),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  filename: text('filename').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  diskPath: text('disk_path').notNull(),
  thumbDiskPath: text('thumb_disk_path').notNull().default(''),
  caption: text('caption').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  deletedAt: timestamp('deleted_at'),
});

export const bookings = pgTable('bookings', {
  id: serial('id').primaryKey(),
  clientId: text('client_id').notNull().unique(),
  tripClientId: text('trip_client_id').notNull(),
  tripId: integer('trip_id')
    .references(() => trips.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  checkInDate: text('check_in_date').notNull(),
  checkOutDate: text('check_out_date').notNull(),
  status: text('status').notNull().default('unconfirmed'),
  confirmationCode: text('confirmation_code').notNull().default(''),
  address: text('address').notNull().default(''),
  latitude: doublePrecision('latitude'),
  longitude: doublePrecision('longitude'),
  notes: text('notes').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  deletedAt: timestamp('deleted_at'),
});

export const pdfs = pgTable('pdfs', {
  id: serial('id').primaryKey(),
  clientId: text('client_id').notNull().unique(),
  eventClientId: text('event_client_id').notNull().default(''),
  eventId: integer('event_id').references(() => events.id, { onDelete: 'cascade' }),
  bookingClientId: text('booking_client_id').notNull().default(''),
  bookingId: integer('booking_id').references(() => bookings.id, { onDelete: 'cascade' }),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  filename: text('filename').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  diskPath: text('disk_path').notNull(),
  extractedText: text('extracted_text').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  deletedAt: timestamp('deleted_at'),
});

export const tripShares = pgTable('trip_shares', {
  id: serial('id').primaryKey(),
  tripId: integer('trip_id')
    .references(() => trips.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  permission: text('permission').notNull().default('view'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const packingItems = pgTable('packing_items', {
  id: serial('id').primaryKey(),
  clientId: text('client_id').notNull().unique(),
  tripClientId: text('trip_client_id').notNull(),
  tripId: integer('trip_id')
    .references(() => trips.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  category: text('category').notNull().default('Other'),
  quantity: integer('quantity').notNull().default(1),
  packed: boolean('packed').notNull().default(false),
  isAutoSuggested: boolean('is_auto_suggested').notNull().default(false),
  reason: text('reason').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  deletedAt: timestamp('deleted_at'),
});

export const expenses = pgTable('expenses', {
  id: serial('id').primaryKey(),
  clientId: text('client_id').notNull().unique(),
  tripClientId: text('trip_client_id').notNull(),
  tripId: integer('trip_id')
    .references(() => trips.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  amount: doublePrecision('amount').notNull(),
  currency: text('currency').notNull().default('USD'),
  expenseDate: text('expense_date').notNull(),
  category: text('category').notNull().default('Other'),
  paymentMethod: text('payment_method').notNull().default('Credit Card'),
  notes: text('notes').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  deletedAt: timestamp('deleted_at'),
});

export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  trips: many(trips),
  tripShares: many(tripShares),
  events: many(events),
  bookings: many(bookings),
  packingItems: many(packingItems),
  expenses: many(expenses),
  photos: many(photos),
  pdfs: many(pdfs),
}));

export const tripsRelations = relations(trips, ({ one, many }) => ({
  user: one(users, {
    fields: [trips.userId],
    references: [users.id],
  }),
  shares: many(tripShares),
  events: many(events),
  bookings: many(bookings),
  packingItems: many(packingItems),
  expenses: many(expenses),
}));

export const packingItemsRelations = relations(packingItems, ({ one }) => ({
  trip: one(trips, {
    fields: [packingItems.tripId],
    references: [trips.id],
  }),
  user: one(users, {
    fields: [packingItems.userId],
    references: [users.id],
  }),
}));

export const expensesRelations = relations(expenses, ({ one }) => ({
  trip: one(trips, {
    fields: [expenses.tripId],
    references: [trips.id],
  }),
  user: one(users, {
    fields: [expenses.userId],
    references: [users.id],
  }),
}));

export const tripSharesRelations = relations(tripShares, ({ one }) => ({
  trip: one(trips, {
    fields: [tripShares.tripId],
    references: [trips.id],
  }),
  user: one(users, {
    fields: [tripShares.userId],
    references: [users.id],
  }),
}));

export const eventsRelations = relations(events, ({ one, many }) => ({
  trip: one(trips, {
    fields: [events.tripId],
    references: [trips.id],
  }),
  user: one(users, {
    fields: [events.userId],
    references: [users.id],
  }),
  photos: many(photos),
  pdfs: many(pdfs),
}));

export const bookingsRelations = relations(bookings, ({ one, many }) => ({
  trip: one(trips, {
    fields: [bookings.tripId],
    references: [trips.id],
  }),
  user: one(users, {
    fields: [bookings.userId],
    references: [users.id],
  }),
  photos: many(photos),
  pdfs: many(pdfs),
}));

export const photosRelations = relations(photos, ({ one }) => ({
  event: one(events, {
    fields: [photos.eventId],
    references: [events.id],
  }),
  booking: one(bookings, {
    fields: [photos.bookingId],
    references: [bookings.id],
  }),
  user: one(users, {
    fields: [photos.userId],
    references: [users.id],
  }),
}));

export const pdfsRelations = relations(pdfs, ({ one }) => ({
  event: one(events, {
    fields: [pdfs.eventId],
    references: [events.id],
  }),
  booking: one(bookings, {
    fields: [pdfs.bookingId],
    references: [bookings.id],
  }),
  user: one(users, {
    fields: [pdfs.userId],
    references: [users.id],
  }),
}));
