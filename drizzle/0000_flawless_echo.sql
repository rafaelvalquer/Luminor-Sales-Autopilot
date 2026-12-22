CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`entity_type` text,
	`entity_id` text,
	`detail_json` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_entity_idx` ON `audit_log` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `audit_created_idx` ON `audit_log` (`created_at`);--> statement-breakpoint
CREATE TABLE `brand_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`lead_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`profile_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `brand_profiles_lead_uq` ON `brand_profiles` (`lead_id`);--> statement-breakpoint
CREATE TABLE `campaign_leads` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`lead_id` text NOT NULL,
	`stage` text DEFAULT 'registered' NOT NULL,
	`checkpoint_json` text DEFAULT '{}' NOT NULL,
	`last_error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_leads_uq` ON `campaign_leads` (`campaign_id`,`lead_id`);--> statement-breakpoint
CREATE INDEX `campaign_leads_stage_idx` ON `campaign_leads` (`campaign_id`,`stage`);--> statement-breakpoint
CREATE TABLE `campaigns` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`target_city` text,
	`target_state` text,
	`target_segment` text,
	`goal_leads` integer DEFAULT 0 NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `campaigns_status_idx` ON `campaigns` (`status`);--> statement-breakpoint
CREATE TABLE `conversations` (
	`id` text PRIMARY KEY NOT NULL,
	`lead_id` text NOT NULL,
	`channel` text DEFAULT 'whatsapp' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`pause_reason` text,
	`summary` text,
	`last_message_at` integer,
	`unread_count` integer DEFAULT 0 NOT NULL,
	`assigned_to` text DEFAULT 'codex' NOT NULL,
	`external_chat_id` text,
	`handoff_at` integer,
	`handoff_reason` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `conversations_lead_channel_uq` ON `conversations` (`lead_id`,`channel`);--> statement-breakpoint
CREATE INDEX `conversations_status_idx` ON `conversations` (`status`);--> statement-breakpoint
CREATE TABLE `deals` (
	`id` text PRIMARY KEY NOT NULL,
	`lead_id` text NOT NULL,
	`campaign_id` text,
	`stage` text DEFAULT 'draft' NOT NULL,
	`modality` text,
	`total_cents` integer DEFAULT 29700 NOT NULL,
	`paid_cents` integer DEFAULT 0 NOT NULL,
	`client_approved_at` integer,
	`status` text DEFAULT 'open' NOT NULL,
	`lost_reason` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `deals_lead_idx` ON `deals` (`lead_id`);--> statement-breakpoint
CREATE INDEX `deals_stage_idx` ON `deals` (`stage`);--> statement-breakpoint
CREATE TABLE `domains` (
	`id` text PRIMARY KEY NOT NULL,
	`lead_id` text NOT NULL,
	`fqdn` text NOT NULL,
	`registrar` text DEFAULT 'manual' NOT NULL,
	`status` text DEFAULT 'planned' NOT NULL,
	`netlify_linked` integer DEFAULT false NOT NULL,
	`https_valid` integer DEFAULT false NOT NULL,
	`registered_at` integer,
	`expires_at` integer,
	`auto_renew` integer DEFAULT false NOT NULL,
	`dns_json` text DEFAULT '{}' NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `domains_fqdn_uq` ON `domains` (`fqdn`);--> statement-breakpoint
CREATE INDEX `domains_lead_idx` ON `domains` (`lead_id`);--> statement-breakpoint
CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`entity_type` text,
	`entity_id` text,
	`payload_json` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `events_type_idx` ON `events` (`type`);--> statement-breakpoint
CREATE INDEX `events_created_idx` ON `events` (`created_at`);--> statement-breakpoint
CREATE TABLE `handoffs` (
	`id` text PRIMARY KEY NOT NULL,
	`conversation_id` text NOT NULL,
	`deal_id` text,
	`lead_id` text NOT NULL,
	`kind` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`reason` text,
	`summary_json` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	`accepted_at` integer,
	`resolved_at` integer,
	`resolved_by` text,
	FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`deal_id`) REFERENCES `deals`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `handoffs_status_idx` ON `handoffs` (`status`);--> statement-breakpoint
CREATE INDEX `handoffs_conversation_idx` ON `handoffs` (`conversation_id`);--> statement-breakpoint
CREATE TABLE `idempotency_keys` (
	`key` text PRIMARY KEY NOT NULL,
	`operation` text NOT NULL,
	`result_json` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `leads` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text,
	`company_name` text NOT NULL,
	`contact_name` text,
	`phone_e164` text,
	`whatsapp_id` text,
	`email` text,
	`city` text,
	`state` text,
	`segment` text,
	`website_url` text,
	`has_website` integer DEFAULT false NOT NULL,
	`instagram_url` text,
	`google_business_url` text,
	`source` text NOT NULL,
	`source_url` text,
	`evidence_json` text DEFAULT '{}' NOT NULL,
	`lead_score` integer DEFAULT 0 NOT NULL,
	`score_breakdown_json` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`contact_authorized` integer DEFAULT false NOT NULL,
	`consent_source` text,
	`consent_at` integer,
	`do_not_contact` integer DEFAULT false NOT NULL,
	`do_not_contact_reason` text,
	`classification` text DEFAULT 'business' NOT NULL,
	`codex_access_blocked` integer DEFAULT false NOT NULL,
	`codex_access_blocked_reason` text,
	`dedupe_key` text NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `leads_dedupe_key_uq` ON `leads` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `leads_status_idx` ON `leads` (`status`);--> statement-breakpoint
CREATE INDEX `leads_campaign_idx` ON `leads` (`campaign_id`);--> statement-breakpoint
CREATE INDEX `leads_score_idx` ON `leads` (`lead_score`);--> statement-breakpoint
CREATE TABLE `messages` (
	`id` text PRIMARY KEY NOT NULL,
	`conversation_id` text NOT NULL,
	`lead_id` text NOT NULL,
	`direction` text NOT NULL,
	`channel` text DEFAULT 'whatsapp' NOT NULL,
	`external_id` text,
	`body` text NOT NULL,
	`media_type` text,
	`media_path` text,
	`status` text DEFAULT 'received' NOT NULL,
	`is_untrusted` integer DEFAULT true NOT NULL,
	`risk_flags_json` text DEFAULT '[]' NOT NULL,
	`sent_by` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `messages_channel_external_uq` ON `messages` (`channel`,`external_id`);--> statement-breakpoint
CREATE INDEX `messages_conversation_idx` ON `messages` (`conversation_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `messages_lead_idx` ON `messages` (`lead_id`);--> statement-breakpoint
CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`deal_id` text,
	`lead_id` text,
	`kind` text NOT NULL,
	`method` text DEFAULT 'pix' NOT NULL,
	`amount_cents` integer NOT NULL,
	`reported_amount_cents` integer,
	`confirmed_amount_cents` integer,
	`status` text DEFAULT 'pending' NOT NULL,
	`due_date` text,
	`reported_at` integer,
	`reported_note` text,
	`proof_path` text,
	`confirmed_at` integer,
	`confirmed_by` text,
	`rejected_at` integer,
	`rejected_by` text,
	`rejection_reason` text,
	`idempotency_key` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`deal_id`) REFERENCES `deals`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payments_idempotency_uq` ON `payments` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `payments_deal_idx` ON `payments` (`deal_id`);--> statement-breakpoint
CREATE INDEX `payments_status_idx` ON `payments` (`status`);--> statement-breakpoint
CREATE TABLE `renewals` (
	`id` text PRIMARY KEY NOT NULL,
	`domain_id` text NOT NULL,
	`amount_cents` integer DEFAULT 9900 NOT NULL,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`due_at` integer NOT NULL,
	`payment_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `renewals_due_idx` ON `renewals` (`status`,`due_at`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `site_builds` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`environment` text NOT NULL,
	`version` integer NOT NULL,
	`content_hash` text NOT NULL,
	`brand_hash` text NOT NULL,
	`status` text DEFAULT 'building' NOT NULL,
	`output_path` text,
	`manifest_json` text DEFAULT '{}' NOT NULL,
	`quality_json` text DEFAULT '{}' NOT NULL,
	`error` text,
	`created_at` integer NOT NULL,
	`finished_at` integer,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `site_builds_site_idx` ON `site_builds` (`site_id`,`environment`,`created_at`);--> statement-breakpoint
CREATE TABLE `sites` (
	`id` text PRIMARY KEY NOT NULL,
	`lead_id` text NOT NULL,
	`deal_id` text,
	`name` text NOT NULL,
	`template_family` text,
	`brand_profile_json` text DEFAULT '{}' NOT NULL,
	`content_json` text DEFAULT '{}' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`output_path` text,
	`build_status` text DEFAULT 'pending' NOT NULL,
	`last_build_at` integer,
	`last_build_error` text,
	`deploy_status` text DEFAULT 'none' NOT NULL,
	`netlify_site_id` text,
	`preview_url` text,
	`staging_url` text,
	`production_url` text,
	`indexable` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`deal_id`) REFERENCES `deals`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `sites_lead_idx` ON `sites` (`lead_id`);--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`payload_json` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`priority` integer DEFAULT 50 NOT NULL,
	`due_at` integer,
	`attempts` integer DEFAULT 0 NOT NULL,
	`max_attempts` integer DEFAULT 3 NOT NULL,
	`last_error` text,
	`locked_by` text,
	`lease_token` text,
	`lease_expires_at` integer,
	`heartbeat_at` integer,
	`dedupe_key` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tasks_dedupe_uq` ON `tasks` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `tasks_status_idx` ON `tasks` (`status`,`priority`,`due_at`);