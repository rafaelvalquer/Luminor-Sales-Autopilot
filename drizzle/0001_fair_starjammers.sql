CREATE TABLE `campaign_activity` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`campaign_lead_id` text,
	`lead_id` text,
	`type` text NOT NULL,
	`from_stage` text,
	`to_stage` text,
	`detail_json` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `campaign_activity_campaign_idx` ON `campaign_activity` (`campaign_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `campaign_activity_lead_idx` ON `campaign_activity` (`lead_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `campaign_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`source` text NOT NULL,
	`city` text,
	`segment` text,
	`requested_limit` integer DEFAULT 0 NOT NULL,
	`found` integer DEFAULT 0 NOT NULL,
	`qualified` integer DEFAULT 0 NOT NULL,
	`duplicates` integer DEFAULT 0 NOT NULL,
	`skipped` integer DEFAULT 0 NOT NULL,
	`registered` integer DEFAULT 0 NOT NULL,
	`added_to_campaign` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'completed' NOT NULL,
	`error` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `campaign_batches_campaign_idx` ON `campaign_batches` (`campaign_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `whatsapp_checks` (
	`id` text PRIMARY KEY NOT NULL,
	`lead_id` text,
	`phone_e164` text NOT NULL,
	`state` text NOT NULL,
	`source` text DEFAULT 'channel' NOT NULL,
	`evidence_json` text DEFAULT '{}' NOT NULL,
	`checked_at` integer NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `whatsapp_checks_lead_idx` ON `whatsapp_checks` (`lead_id`,`checked_at`);--> statement-breakpoint
CREATE INDEX `whatsapp_checks_phone_idx` ON `whatsapp_checks` (`phone_e164`,`checked_at`);--> statement-breakpoint
ALTER TABLE `campaign_leads` ADD `established_at` integer;--> statement-breakpoint
ALTER TABLE `campaign_leads` ADD `first_response_at` integer;--> statement-breakpoint
ALTER TABLE `campaign_leads` ADD `last_contact_at` integer;--> statement-breakpoint
ALTER TABLE `campaign_leads` ADD `attempt_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `goal_kind` text DEFAULT 'conversations' NOT NULL;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `goal_conversations` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `limits_json` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `progress_json` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `outcome` text;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `outcome_reason` text;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `last_checkpoint_at` integer;--> statement-breakpoint
ALTER TABLE `leads` ADD `whatsapp_status` text DEFAULT 'unknown' NOT NULL;--> statement-breakpoint
ALTER TABLE `leads` ADD `whatsapp_checked_at` integer;--> statement-breakpoint
ALTER TABLE `leads` ADD `last_contact_at` integer;--> statement-breakpoint
ALTER TABLE `messages` ADD `response_kind` text;--> statement-breakpoint
ALTER TABLE `messages` ADD `response_meta_json` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `messages` ADD `delivery_status` text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE `messages` ADD `delivery_updated_at` integer;
--> statement-breakpoint
UPDATE `campaign_leads` SET `established_at` = `updated_at` WHERE `established_at` IS NULL AND `stage` IN ('negotiating','pix_sent','payment_reported','handoff','closed_won');--> statement-breakpoint
UPDATE `campaign_leads` SET `stage` = CASE `stage` WHEN 'registered' THEN 'company_found' WHEN 'brand_profiled' THEN 'visual_identity_analyzed' WHEN 'brand_validated' THEN 'visual_identity_analyzed' WHEN 'site_created' THEN 'demo_site_created' WHEN 'site_built' THEN 'demo_site_validated' WHEN 'demo_published' THEN 'demo_site_published' WHEN 'outreach_prepared' THEN 'contact_authorized' WHEN 'outreach_sent' THEN 'outreach_sent' WHEN 'negotiating' THEN 'negotiating' WHEN 'pix_sent' THEN 'pix_sent' WHEN 'payment_reported' THEN 'payment_reported' WHEN 'handoff' THEN 'handoff_to_rafael' WHEN 'closed_won' THEN 'sale_confirmed' WHEN 'closed_lost' THEN 'discarded' ELSE `stage` END WHERE `stage` IN ('registered','brand_profiled','brand_validated','site_created','site_built','demo_published','outreach_prepared','outreach_sent','negotiating','pix_sent','payment_reported','handoff','closed_won','closed_lost');--> statement-breakpoint
UPDATE `campaigns` SET `goal_conversations` = `goal_leads` WHERE `goal_conversations` = 0 AND `goal_leads` > 0;
