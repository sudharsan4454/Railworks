CREATE TABLE `whatsapp_contacts` (
  `phone` text PRIMARY KEY NOT NULL,
  `work_id` text NOT NULL,
  `name` text NOT NULL,
  `active` text DEFAULT 'yes' NOT NULL,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `whatsapp_messages` (
  `id` text PRIMARY KEY NOT NULL,
  `work_id` text NOT NULL,
  `phone` text NOT NULL,
  `sender_name` text NOT NULL,
  `kind` text NOT NULL,
  `body` text DEFAULT '' NOT NULL,
  `sent_at` text NOT NULL,
  `received_at` text NOT NULL,
  `media_id` text,
  `media_mime` text,
  `media_state` text DEFAULT 'none' NOT NULL,
  `media_error` text,
  `file_id` text,
  `file_name` text,
  `state` text DEFAULT 'pending' NOT NULL,
  `entry_id` text
);
